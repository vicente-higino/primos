import { db } from "../../db.ts"
import { InputError } from "../../http/context.ts"
import { settingValues } from "../../settings.ts"
import type { Tx } from "../../stock.ts"
import { localMonth, simulationLimit } from "./provider.ts"

const cutoff = () => new Date(Date.now() - 30 * 86400000)

// Retain only event metadata. The existing inbox remains the sole transcript store.
export async function reviewEvent(tx: Tx, analysisKey: string, messageId: number, actor: string,
  outcome: string, microUsd: number, reason?: string, summary?: string) {
  await tx.simulatedAiReview.deleteMany({ where: { createdAt: { lt: cutoff() } } })
  await tx.simulatedAiReview.createMany({ skipDuplicates: true, data: [
    { analysisKey, messageId, actor, outcome, microUsd, reason, summary },
  ] })
}

export async function usageReport() {
  const settings = await settingValues()
  const month = localMonth(new Date())
  let limit = 0
  try { limit = simulationLimit({ PRIMOS_AI_BUDGET_USD: settings.PRIMOS_AI_BUDGET_USD }) }
  catch (error) { if (!(error instanceof InputError)) throw error }
  const enabled = limit > 0 && (settings.PRIMOS_AI_MODE ?? "simulated") === "simulated"
  const { _count, _sum } = await db.simulatedAiUsage.aggregate({ where: { month },
    _count: true, _sum: { microUsd: true, audioSeconds: true, inputTokens: true, outputTokens: true } })
  return { month, enabled, limit, analyses: _count, microUsd: _sum.microUsd ?? 0,
    audioSeconds: _sum.audioSeconds ?? 0, inputTokens: _sum.inputTokens ?? 0, outputTokens: _sum.outputTokens ?? 0 }
}

export async function reviewPage(before?: number) {
  const rows = await db.simulatedAiReview.findMany({
    where: { createdAt: { gte: cutoff() }, ...(before && { id: { lt: before } }) },
    orderBy: { id: "desc" }, take: 11,
    select: { id: true, createdAt: true, outcome: true, actor: true, appliedBy: true, editedBy: true,
      messageId: true, summary: true, reason: true, microUsd: true },
  })
  const messages = await db.chatMessage.findMany({ where: {
    id: { in: rows.map(r => r.messageId) }, conversationId: { not: "action-test" }, deferred: false, origin: "customer",
  }, select: { id: true, body: true, kind: true, conversation: { select: { name: true, aiPause: true } } } })
  const events = rows.slice(0, 10).map(({ messageId, ...event }) => {
    const message = messages.find(m => m.id === messageId)
    return { ...event, customer: message?.conversation.name, paused: message?.conversation.aiPause,
      voice: message?.kind === "voice", text: message?.body }
  })
  return { events, more: rows.length > 10 }
}

export async function removeReview(id: number, by: { actor: string; deviceId: string }) {
  await db.$transaction(async tx => {
    const removed = await tx.simulatedAiReview.deleteMany({ where: { id } })
    if (!removed.count) throw new InputError("Revisão indisponível. Atualize o painel.", 409)
    await tx.managementEvent.create({ data: { ...by, action: "Revisão de IA removida", target: "Simulação #" + id, detail: "" } })
  })
}
