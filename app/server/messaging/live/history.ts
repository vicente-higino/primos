import type { WaChat } from "../../../generated/prisma/client.ts"
import { db } from "../../db.ts"
import { cartOf } from "./cart.ts"
import { left } from "./inbox.ts"
import { words } from "./words.ts"

/** One message of the conversation, as the model sees it. */
export type Turn = { from: "customer" | "restaurant"; text: string }
/** Enough for "esse" and "me vê dois". Older things only confuse, and each one costs on every call. */
const longest = 400
/** What may stand between two messages of the same subject. Anything else in the record, such as a pause or an order, starts another. */
const inside = ["Aprovou a resposta", "Conferiu no celular", "Enviou de novo", "Pediu o pagamento", "Autorizou o uso de IA", "Escolheu os itens na loja"]

/** Prices and addresses of pages stay here: the model never needs them. */
export const withoutPrices = (body: string) => body.replace(/( · )?(a partir de )?R\$\s?[\d.]+(,\d\d)?/g, "").replace(/https?:\/\/\S+/g, "[link]")

/**
 * What was said before the messages being read now, oldest first. Only this subject: nothing from before a person of the
 * team came in, an order was made or everything was given up, or from before the customer agreed. The team's own words,
 * payment codes and summaries are never in it.
 */
export async function recentTurns(chat: Pick<WaChat, "id" | "consentAt" | "cart">, firstId: number | null, now: number, /** For the reading of the whole conversation, with the messages being read now. */ most = 8, minutes = 30): Promise<Turn[]> {
  const cut = await db.waAudit.findFirst({ where: { chatId: chat.id, NOT: inside.map(action => ({ action: { startsWith: action } })) }, orderBy: { id: "desc" }, select: { createdAt: true } })
  const gone = await db.waOutbound.findFirst({ where: { chatId: chat.id, OR: [{ body: words.discarded }, { kind: { in: ["order", "handoff", "staff"] } }] }, orderBy: { id: "desc" }, select: { createdAt: true } })
  const phone = await db.waMessage.findFirst({ where: { chatId: chat.id, origin: "phone" }, orderBy: { id: "desc" }, select: { createdAt: true } })
  // What came back from the store took the place of everything ordered before it. The cart already has it, so only the reading
  // of the whole conversation, which gets no cart, is told what it was.
  const ended = Math.max(0, ...[cut, gone, phone].map(row => row ? +row.createdAt + 1 : 0)), { chosen } = cartOf(chat), back = chosen && chosen.at >= ended ? chosen : undefined
  const since = new Date(Math.max(now - minutes * 60_000, ended, back?.at ?? 0, +(chat.consentAt ?? 0))), createdAt = { gte: since }
  const theirs = await db.waMessage.findMany({ where: { chatId: chat.id, origin: "customer", kind: { in: ["text", "location"] }, ...(firstId === null ? {} : { id: { lt: firstId }, handledAt: { not: null } }), createdAt }, orderBy: { id: "desc" }, take: most, select: { body: true, kind: true, createdAt: true } })
  const ours = await db.waOutbound.findMany({ where: { chatId: chat.id, kind: "agent", state: left, createdAt }, orderBy: { id: "desc" }, take: most, select: { body: true, key: true, createdAt: true } })
  const spoken = [
    ...theirs.map(m => ({ at: +m.createdAt, from: "customer" as const, text: m.kind === "location" ? "[localização]" : m.body })),
    // The cart already says all that a summary does. Seen twice, it would be ordered twice.
    ...ours.map(m => ({ at: +m.createdAt, from: "restaurant" as const, text: m.key.startsWith("primos:quote:") ? "[resumo do pedido, para confirmar]" : withoutPrices(m.body) })),
  ].sort((a, b) => a.at - b.at).slice(-most).map(({ from, text }) => ({ from, text: text.slice(0, longest) }))
  return back && firstId === null ? [{ from: "customer", text: back.text }, ...spoken] : spoken
}
