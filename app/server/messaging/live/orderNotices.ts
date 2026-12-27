import type { Prisma } from "../../../generated/prisma/client.ts"
import { phoneKey } from "../../../src/customers.ts"
import { db } from "../../db.ts"
import type { Tx } from "../../stock.ts"
import type { Deps } from "./agent.ts"
import { lockChat, say, windowMs } from "./inbox.ts"
import { taps, words } from "./words.ts"

/*
 * Tells the customer that an order made here is ready to pick up or has left (owner request, 2026-12-27). It reads where the
 * order is now instead of following each button, so the kitchen's screens, a kitchen on paper and departures in a batch
 * all count. Each is said once, even if the order goes back and forth, and nothing else is ever announced.
 */
const minute = 60_000
/** Long enough to undo a tap made by mistake. */
export const graceMs = 20_000
/** Older than this it is no longer news: the computer was off, or the agent was. */
const freshMs = 15 * minute
type Stage = "ready" | "departed"
const keyOf = (stage: Stage, orderId: string) => `notice:${stage}:${orderId}`

const shape = { id: true, number: true, orderType: true, status: true, canceledAt: true, contactPhone: true, delivery: { select: { state: true, phone: true } }, waQuote: { select: { chatId: true, chat: { select: { phone: true } } } } } satisfies Prisma.OrderSelect
/** What is worth interrupting someone for. A delivery that is ready says nothing yet. */
function stageOf(order: Prisma.OrderGetPayload<{ select: typeof shape }>): Stage | null {
  // Staff may have changed the number in the order. Then the chat belongs to somebody else.
  if (!order.waQuote || order.canceledAt || phoneKey(order.delivery?.phone ?? order.contactPhone ?? "") !== phoneKey(order.waQuote.chat.phone)) return null
  if (order.delivery) return order.delivery.state === "dispatched" ? "departed" : null
  return order.orderType === "Pickup" && order.status === "ready" ? "ready" : null
}

/** Whether a notice is still true, asked again at the moment it leaves. */
export async function stillTrue(tx: Tx, key: string) {
  const [, , stage, orderId] = key.split(":"), order = await tx.order.findUnique({ where: { id: orderId }, select: shape })
  return !!order && stageOf(order) === stage
}

/** Writes the notices that are due. The outbox sends them, with the same limits and refusals as everything else. */
export async function tellOrders(deps: Deps) {
  const config = await deps.read(), now = deps.now()
  if (!config || (await db.waState.findUniqueOrThrow({ where: { id: 1 } })).stopped) return false
  const when = { gt: new Date(now - freshMs), lte: new Date(now - graceMs) }
  const orders = await db.order.findMany({ take: 50, orderBy: { createdAt: "asc" }, select: shape, where: { canceledAt: null, waQuote: { chat: { account: config.account, withdrawnAt: null, inboundAt: { gt: new Date(now - windowMs) } } },
    OR: [{ orderType: "Pickup", status: "ready", events: { some: { toStatus: "ready", changedAt: when } } }, { delivery: { state: "dispatched", events: { some: { state: "dispatched", createdAt: when } } } }] } })
  let changed = false
  for (const order of orders) {
    const stage = stageOf(order)
    if (!stage || await db.waOutbound.count({ where: { key: "primos:" + keyOf(stage, order.id) } })) continue
    changed = await db.$transaction(async tx => {
      const chat = await lockChat(tx, order.waQuote!.chatId)
      // Asked again with the chat held, so two processes never write it twice.
      if (!chat || chat.withdrawnAt || await tx.waOutbound.count({ where: { key: "primos:" + keyOf(stage, order.id) } })) return false
      await say(tx, config, chat, { kind: "notice", key: keyOf(stage, order.id), body: words[stage](order.number), choices: [taps.human] }, now)
      return true
    }) || changed
  }
  return changed
}
