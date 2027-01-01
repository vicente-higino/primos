import { Prisma, type WaChat } from "../../../generated/prisma/client.ts"
import { phoneKey } from "../../../src/customers.ts"
import { whenText } from "../../../src/store/hours.ts"
import { db } from "../../db.ts"
import type { Tx } from "../../stock.ts"
import { detailsOf } from "../../store/orders.ts"
import type { Deps } from "./agent.ts"
import type { LiveConfig } from "./config.ts"
import { lockChat, say, windowMs } from "./inbox.ts"
import { taps, words } from "./words.ts"

/*
 * Tells the customer that an order made here is ready to pick up or has left (owner request, 2026-12-27). It reads where the
 * order is now instead of following each button, so the kitchen's screens, a kitchen on paper and departures in a batch
 * all count. Each is said once, even if the order goes back and forth.
 *
 * An order that started in the chat and was finished in the store also tells that it arrived, and that it was accepted,
 * refused or never answered (owner decision, 2026-12-31). These six go on while a person has the chat. Nothing else is ever
 * announced: not a payment, not a refund.
 */
const minute = 60_000
/** Long enough to undo a tap made by mistake. */
export const graceMs = 20_000
/** Long enough for the automatic rule to answer first. Then only its answer is told. */
const answerMs = 6_000
/** Older than this it is no longer news: the computer was off, or the agent was. */
const freshMs = 15 * minute, lastingMs = 2 * 60 * minute
type Stage = "ready" | "departed"
type Answer = "received" | "accepted" | "refused" | "expired"
const keyOf = (stage: Stage | Answer, id: string) => `notice:${stage}:${id}`
/** What a message tells of an order, also when somebody of the team sent it again. */
export const noticeOf = (key: string) => /^primos:(?:again:\d+:)?(notice:\w+:[\w-]+)$/.exec(key)?.[1] ?? null

const shape = { id: true, number: true, orderType: true, status: true, canceledAt: true, contactPhone: true, delivery: { select: { state: true, phone: true } }, waQuote: { select: { chatId: true, chat: { select: { phone: true } } } },
  online: { select: { storeSession: { select: { chatId: true, chat: { select: { phone: true } } } } } } } satisfies Prisma.OrderSelect
type Known = Prisma.OrderGetPayload<{ select: typeof shape }>
/** The chat it came from. Never one found by the number alone. */
const chatOf = (order: Known) => order.waQuote ?? order.online?.storeSession ?? null
/** What is worth interrupting someone for. A delivery that is ready says nothing yet. */
function stageOf(order: Known): Stage | null {
  const from = chatOf(order)
  // Staff may have changed the number in the order. Then the chat belongs to somebody else.
  if (!from || order.canceledAt || phoneKey(order.delivery?.phone ?? order.contactPhone ?? "") !== phoneKey(from.chat.phone)) return null
  if (order.delivery) return order.delivery.state === "dispatched" ? "departed" : null
  return order.orderType === "Pickup" && order.status === "ready" ? "ready" : null
}

const answered = { storeSession: { select: { chatId: true, chat: { select: { phone: true } } } }, charges: { where: { state: "confirmed" as const }, select: { confirmedAt: true } },
  order: { select: { number: true, canceledAt: true, awaitingPix: true, promisedAt: true, contactPhone: true, delivery: { select: { arrival: true, phone: true } } } } } satisfies Prisma.OnlineOrderInclude
type Sent = Prisma.OnlineOrderGetPayload<{ include: typeof answered }>
/** What the restaurant answered. Nothing while it is being paid, and nothing of one the customer gave up. */
function answerOf(row: Sent): Answer | null {
  const { order } = row
  if (!row.startedInWhatsApp || !row.storeSession || phoneKey(order ? order.delivery?.phone ?? order.contactPhone ?? "" : detailsOf(row).phone) !== phoneKey(row.storeSession.chat.phone)) return null
  if (row.state === "submitted") return "received"
  if (row.state === "accepted") return order && !order.canceledAt ? "accepted" : null
  return row.state === "rejected" ? "refused" : row.state === "expired" ? "expired" : null
}
function saidOf(row: Sent, answer: Answer, now: number) {
  const { method, tenderedCents } = detailsOf(row), { order } = row
  if (answer === "received") return words.received
  if (answer === "refused") return words.refusedStore(row.message ?? "")
  if (answer === "expired") return words.expiredStore
  if (order!.awaitingPix) return words.acceptedPix(order!.number)
  const where = order!.delivery ? "entrega" : "retirada", pay = !method ? "" : method.first && row.totalCents > 0 ? (method.card ? "Pago com cartão" : "Pago com Pix") : `Pagamento na ${where}: ${method.name}${tenderedCents ? ", troco para " + words.reais(tenderedCents) : ""}`
  return words.accepted(order!.number, row.totalCents, whenText(+(order!.delivery?.arrival ?? row.slot ?? order!.promisedAt), now), !!order!.delivery, pay)
}

/** Whether a notice is still true, asked again at the moment it leaves. */
export async function stillTrue(tx: Tx, key: string) {
  const [, stage, id] = noticeOf(key)!.split(":")
  if (stage !== "ready" && stage !== "departed") { const row = await tx.onlineOrder.findUnique({ where: { id }, include: answered }); return !!row && answerOf(row) === stage }
  const order = await tx.order.findUnique({ where: { id }, select: shape })
  return !!order && stageOf(order) === stage
}

/** Chats that may still be told something. */
const reachable = (config: LiveConfig, now: number) => ({ account: config.account, withdrawnAt: null, mutedAt: null, inboundAt: { gt: new Date(now - windowMs) } }) satisfies Prisma.WaChatWhereInput
/** Writes one, asked again with the chat held, so two processes never write it twice. */
const write = (config: LiveConfig, chatId: number, key: string, now: number, said: (tx: Tx, chat: WaChat) => Promise<{ kind: "notice" | "order"; body: string } | null>) => db.$transaction(async tx => {
  const chat = await lockChat(tx, chatId)
  if (!chat || chat.withdrawnAt || chat.mutedAt || await tx.waOutbound.count({ where: { key: "primos:" + key } })) return false
  const what = await said(tx, chat)
  if (!what) return false
  await say(tx, config, chat, { ...what, key, choices: [taps.human] }, now)
  return true
})

/** Writes the notices that are due. The outbox sends them, with the same limits and refusals as everything else. */
export async function tellOrders(deps: Deps) {
  const config = await deps.read(), now = deps.now()
  if (!config || (await db.waState.findUniqueOrThrow({ where: { id: 1 } })).stopped) return false
  const when = { gt: new Date(now - freshMs), lte: new Date(now - graceMs) }, chat = reachable(config, now)
  const orders = await db.order.findMany({ take: 50, orderBy: { createdAt: "asc" }, select: shape, where: { canceledAt: null, AND: [{ OR: [{ waQuote: { chat } }, { online: { storeSession: { chat } } }] },
    { OR: [{ orderType: "Pickup", status: "ready", events: { some: { toStatus: "ready", changedAt: when } } }, { delivery: { state: "dispatched", events: { some: { state: "dispatched", createdAt: when } } } }] }] } })
  let changed = false
  for (const order of orders) {
    const stage = stageOf(order), key = stage && keyOf(stage, order.id)
    if (!stage || !key || await db.waOutbound.count({ where: { key: "primos:" + key } })) continue
    changed = await write(config, chatOf(order)!.chatId, key, now, async () => ({ kind: "notice", body: words[stage](order.number) })) || changed
  }
  const since = new Date(now - lastingMs)
  const sent = await db.onlineOrder.findMany({ take: 50, orderBy: { createdAt: "asc" }, include: answered, where: { startedInWhatsApp: true, storeSession: { chat }, OR: [{ state: "submitted" }, { state: { in: ["accepted", "rejected", "expired"] }, decidedAt: { gt: since } }] } })
  for (const row of sent) {
    const answer = answerOf(row), key = answer && keyOf(answer, row.id)
    if (!answer || !key || (answer === "received" && Math.max(+row.createdAt, ...row.charges.map(c => +(c.confirmedAt ?? 0))) > now - answerMs) || await db.waOutbound.count({ where: { key: "primos:" + key } })) continue
    changed = await write(config, row.storeSession!.chatId, key, now, async tx => {
      // Read again here: it may have been answered while the chat was being waited for.
      const fresh = await tx.onlineOrder.findUnique({ where: { id: row.id }, include: answered })
      return fresh && answerOf(fresh) === answer ? { kind: answer === "accepted" ? "order" : "notice", body: saidOf(fresh, answer, now) } : null
    }) || changed
  }
  return changed
}
