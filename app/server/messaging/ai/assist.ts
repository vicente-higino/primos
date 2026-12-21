import { suggestItems } from "../../../src/messageSuggestions.ts"
import type { Guide } from "../../../src/guide.ts"
import { db } from "../../db.ts"
import { InputError } from "../../http/context.ts"
import { settingValues } from "../../settings.ts"
import { stockMenu } from "../../stock.ts"
import { planCart } from "./cart.ts"
import { analyze } from "./openai.ts"
import { reviewEvent } from "./review.ts"
import { pause } from "./recovery.ts"
import { BudgetExceeded, recordEstimate, simulationLimit } from "./provider.ts"

type Request = {
  failure?: "timeout" | "limited"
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
      aiPause: true, aiAfter: true, mode: true, version: true, disconnected: true, assignee: true, guide: true,
      messages: { take: 3, orderBy: { id: "desc" }, select: {
        id: true, origin: true, body: true, kind: true, deferred: true, order: { select: { id: true } },
      } },
    } })
    const [latest, last, earlier] = chat?.messages ?? []
    if (!chat || chat.version !== version || chat.disconnected || (chat.assignee && chat.assignee !== actor) ||
        (chat.guide && (chat.guide as Guide).stage !== "draft") || latest?.id !== messageId ||
        latest.origin !== "customer" || latest.order || latest.deferred || !["text", "voice"].includes(latest.kind))
      throw new InputError("Confira a conversa e use a última mensagem do cliente.", 409)
    if (chat.aiPause || latest.id <= chat.aiAfter)
      throw new InputError("Assistência pausada ou mensagem fora do período autorizado.", 409)
    const key = [messageId, version, menuVersion, stockVersion].join(":")
    const stop = async (reason: string, cost = 0) => {
      await reviewEvent(tx, "pause:" + key, messageId, actor, "paused", cost, reason)
      return pause(tx, id, actor, reason, chat.assignee)
    }
    if (input.failure) return stop(input.failure === "timeout" ? "Tempo de resposta esgotado" : "Limite de solicitações atingido")
    const guide = chat.guide as Guide | null
    if (guide?.appliedMessageId === messageId) throw new InputError("Mensagem já aplicada ao rascunho.", 409)
    // Only the exact locally prepared clarification may bridge a staff message.
    const prior = last?.origin === "staff" && last.kind === "text" && !last.deferred &&
      earlier?.origin === "customer" && earlier.id > chat.aiAfter && earlier.kind === "text" && !earlier.deferred && !earlier.order &&
      last.body.startsWith("Qual opção você prefere?") &&
      last.body === suggestItems(earlier.body, menu.items).question ? earlier : last
    const previous = prior?.origin === "customer" && prior.id > chat.aiAfter && prior.kind === "text" && !prior.order && !prior.deferred
      ? prior.body : undefined
    let result
    try { result = analyze(latest.body, latest.kind === "voice", previous, menu.items) }
    catch (error) {
      if (error instanceof InputError) return stop("Falha na análise. Confira a mensagem com o cliente")
      throw error
    }
    const plan = await planCart(tx, result, menu, guide?.cart)
    if (input.apply) {
      if (!plan || !await tx.simulatedAiUsage.findUnique({ where: { key } }))
        throw new InputError("Confira a alteração antes de aplicar.", 409)
      await tx.simulatedAiReview.updateMany({ where: { analysisKey: key }, data: { appliedBy: actor } })
      await tx.conversation.update({ where: { id }, data: {
        guide: { stage: "draft", cart: plan.cart, appliedMessageId: messageId },
        mode: chat.assignee ? "human" : "manual", replyAt: null, version: { increment: 1 },
        audit: { create: { actor, action: "Alteração simulada revisada · " + messageId } },
      } })
      return { ok: true }
    }
    const { usage, ...analysis } = result
    let budget
    try { budget = await recordEstimate(tx, key, usage, limit) }
    catch (error) {
      if (error instanceof BudgetExceeded) return stop(error.message)
      throw error
    }
    if (analysis.action === "handoff") return stop("Mensagem requer atendimento humano", budget.microUsd)
    if (analysis.action === "clarify" && (chat.mode === "automatic" || !analysis.proposal.rows.length))
      return stop(analysis.proposal.warnings[0] ?? "Confirme a intenção do cliente", budget.microUsd)
    if (!budget.repeated) {
      const summary = plan?.preview.changes.map(line => line.name + " · " + line.before + " → " + line.after).join("\n")
        ?? (analysis.action === "clarify" ? analysis.proposal.question : undefined)
      await reviewEvent(tx, key, messageId, actor, analysis.action, budget.microUsd, undefined, summary)
    }
    return { ...analysis, preview: plan?.preview, audioSeconds: usage.audioSeconds, budget }
  })
}
