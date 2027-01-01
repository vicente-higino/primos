import { seriousReasons, type ChatAlert } from "../../../src/whatsapp/model.ts"
import { db } from "../../db.ts"
import { handoffReason, isComplaintOfMeal, reasons } from "./inbox.ts"
import { ordersOf } from "./storeSession.ts"

const day = 24 * 3_600_000
/** The latest messages kept of each warning. */
const quoted = 3

/**
 * What the customer wrote that whoever serves them or makes their order has to know, in their own words. Found by the same
 * fixed words that call the team. When only the model saw why, it is the message that made it call them. It ends with what it was about: an order of this chat, or the agent
 * starting a new conversation. Giving the chat back to the agent settles everything but an allergy, which still counts for
 * the order being put together.
 */
export async function chatAlerts(chatId: number, reason: string, now = Date.now()): Promise<ChatAlert[]> {
  const latest = (actions: string[]) => db.waAudit.findFirst({ where: { chatId, OR: actions.map(action => ({ action: { startsWith: action } })) }, orderBy: { id: "desc" }, select: { createdAt: true } })
  const [order, alone, given] = await Promise.all([
    db.order.findFirst({ where: ordersOf(chatId), orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
    latest(["Voltou sozinho"]), latest(["Devolveu ao atendente virtual", "Corrigiu o pedido e devolveu"]),
  ])
  const start = Math.max(now - day, +(order?.createdAt ?? 0), +(alone?.createdAt ?? 0)), settled = Math.max(start, +(given?.createdAt ?? 0))
  const said = await db.waMessage.findMany({ where: { chatId, origin: "customer", kind: "text", choice: null, createdAt: { gt: new Date(start) } }, orderBy: { id: "desc" }, take: 200, select: { body: true, createdAt: true } })
  const found = new Map<string, ChatAlert>()
  for (const { body, createdAt } of said) {
    const kind = handoffReason(body)?.reason ?? ""
    if (!seriousReasons.includes(kind) || (kind !== reasons.allergy && +createdAt <= settled)) continue
    // "Tá errado" of an order still being put together is a correction, as when it arrived.
    if (kind === reasons.complaint && reason !== kind && !isComplaintOfMeal(body) && +(order?.createdAt ?? 0) < now - day) continue
    const alert = found.get(kind) ?? { reason: kind, messages: [] }
    if (alert.messages.length < quoted && !alert.messages.some(m => m.text === body)) alert.messages.unshift({ text: body.slice(0, 300), at: createdAt.toISOString() })
    found.set(kind, alert)
  }
  for (const kind of seriousReasons) {
    if (found.has(kind)) continue
    const paused = await db.waAudit.findFirst({ where: { chatId, action: "Pausado · " + kind, createdAt: { gt: kind === reasons.allergy ? new Date(start) : new Date(settled) } }, orderBy: { id: "desc" }, select: { createdAt: true } }), message = paused && said.find(m => m.createdAt <= paused.createdAt)
    if (message) found.set(kind, { reason: kind, messages: [{ text: message.body.slice(0, 300), at: message.createdAt.toISOString() }] })
  }
  return seriousReasons.flatMap(kind => found.get(kind) ?? [])
}
