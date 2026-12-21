import { suggestItems } from "../../../src/messageSuggestions.ts"
import type { Guide } from "../../../src/guide.ts"
import { db } from "../../db.ts"
import { InputError } from "../../http/context.ts"
import { settingValues } from "../../settings.ts"
import { stockMenu } from "../../stock.ts"
import { planCart } from "./cart.ts"
import { analyze } from "./openai.ts"
import { recordEstimate, simulationLimit } from "./provider.ts"

type Request = {
  conversationId: string; messageId: number; version: number; menuVersion: number; stockVersion: number; consent: true; apply?: true
}

export async function simulateAssistance(input: Request, actor: string) {
  const limit = simulationLimit(await settingValues())
  const { conversationId: id, messageId, version, menuVersion, stockVersion } = input
  if (id === "action-test") throw new InputError("Use uma conversa fictícia.")
  const menu = await stockMenu()
  if (menu.version !== menuVersion || menu.stockVersion !== stockVersion)
    throw new InputError("O cardápio ou o estoque mudou. Confira novamente.", 409)
  return db.$transaction(async tx => {
    if (input.apply) {
      const [state] = await tx.$queryRaw<{ stockVersion: number }[]>`SELECT "stockVersion" FROM "ServiceState" WHERE id = 1 FOR UPDATE`
      const revision = await tx.menuRevision.findFirstOrThrow({ orderBy: { version: "desc" }, select: { version: true } })
      if (state.stockVersion !== stockVersion || revision.version !== menuVersion)
        throw new InputError("O cardápio ou o estoque mudou. Confira novamente.", 409)
    }
    await tx.$queryRaw`SELECT id FROM "Conversation" WHERE id = ${id} FOR UPDATE`
    const chat = await tx.conversation.findUnique({ where: { id }, select: {
      version: true, disconnected: true, assignee: true, guide: true,
      messages: { take: 3, orderBy: { id: "desc" }, select: {
        id: true, origin: true, body: true, kind: true, deferred: true, order: { select: { id: true } },
      } },
    } })
    const [latest, last, earlier] = chat?.messages ?? []
    if (!chat || chat.version !== version || chat.disconnected || (chat.assignee && chat.assignee !== actor) ||
        (chat.guide && (chat.guide as Guide).stage !== "draft") || latest?.id !== messageId ||
        latest.origin !== "customer" || latest.order || latest.deferred || !["text", "voice"].includes(latest.kind))
      throw new InputError("Confira a conversa e use a última mensagem do cliente.", 409)
    const guide = chat.guide as Guide | null
    if (guide?.appliedMessageId === messageId) throw new InputError("Mensagem já aplicada ao rascunho.", 409)
    // Only the exact locally prepared clarification may bridge a staff message.
    const prior = last?.origin === "staff" && last.kind === "text" && !last.deferred &&
      earlier?.origin === "customer" && earlier.kind === "text" && !earlier.deferred && !earlier.order &&
      last.body.startsWith("Qual opção você prefere?") &&
      last.body === suggestItems(earlier.body, menu.items).question ? earlier : last
    const previous = prior?.origin === "customer" && prior.kind === "text" && !prior.order && !prior.deferred
      ? prior.body : undefined
    const result = analyze(latest.body, latest.kind === "voice", previous, menu.items)
    const plan = await planCart(tx, result, menu, guide?.cart)
    const key = [messageId, version, menuVersion, stockVersion].join(":")
    if (input.apply) {
      if (!plan || !await tx.simulatedAiUsage.findUnique({ where: { key } }))
        throw new InputError("Confira a alteração antes de aplicar.", 409)
      await tx.conversation.update({ where: { id }, data: {
        guide: { stage: "draft", cart: plan.cart, appliedMessageId: messageId },
        mode: chat.assignee ? "human" : "manual", replyAt: null, version: { increment: 1 },
        audit: { create: { actor, action: "Alteração simulada revisada · " + messageId } },
      } })
      return { ok: true }
    }
    const { usage, ...analysis } = result
    const budget = await recordEstimate(tx, key, usage, limit)
    return { ...analysis, preview: plan?.preview, audioSeconds: usage.audioSeconds, budget }
  })
}
