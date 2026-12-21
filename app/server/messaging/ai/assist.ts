import type { Guide } from "../../../src/guide.ts"
import { db } from "../../db.ts"
import { InputError } from "../../http/context.ts"
import { settingValues } from "../../settings.ts"
import { stockMenu } from "../../stock.ts"
import { analyze } from "./openai.ts"
import { recordEstimate, simulationLimit } from "./provider.ts"

type Request = {
  conversationId: string; messageId: number; version: number; menuVersion: number; stockVersion: number; consent: true
}

export async function simulateAssistance(input: Request, actor: string) {
  const limit = simulationLimit(await settingValues())
  const { conversationId: id, messageId, version, menuVersion, stockVersion } = input
  if (id === "action-test") throw new InputError("Use uma conversa fictícia.")
  const menu = await stockMenu()
  if (menu.version !== menuVersion || menu.stockVersion !== stockVersion)
    throw new InputError("O cardápio ou o estoque mudou. Confira novamente.", 409)
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "Conversation" WHERE id = ${id} FOR UPDATE`
    const chat = await tx.conversation.findUnique({ where: { id }, select: {
      version: true, disconnected: true, assignee: true, guide: true,
      messages: { take: 2, orderBy: { id: "desc" }, select: {
        id: true, origin: true, body: true, kind: true, deferred: true, order: { select: { id: true } },
      } },
    } })
    const [latest, prior] = chat?.messages ?? []
    if (!chat || chat.version !== version || chat.disconnected || (chat.assignee && chat.assignee !== actor) ||
        (chat.guide && (chat.guide as Guide).stage !== "draft") || latest?.id !== messageId ||
        latest.origin !== "customer" || latest.order || latest.deferred || !["text", "voice"].includes(latest.kind))
      throw new InputError("Confira a conversa e use a última mensagem do cliente.", 409)
    const previous = prior?.origin === "customer" && prior.kind === "text" && !prior.order && !prior.deferred
      ? prior.body : undefined
    const { usage, ...result } = analyze(latest.body, latest.kind === "voice", previous, menu.items)
    const key = [messageId, version, menuVersion, stockVersion].join(":")
    const budget = await recordEstimate(tx, key, usage, limit)
    return { ...result, audioSeconds: usage.audioSeconds, budget }
  })
}
