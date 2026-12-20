import type { RestaurantOrder } from "./domain.ts"
import { timeUntil } from "./ticketLabels.ts"

/** Open orders past their deadline that the kitchen has not finished. Ready orders wait for handoff instead. */
export function isLate(order: RestaurantOrder, clock: number) {
  return !order.canceled && order.status !== "completed" && order.status !== "ready" && timeUntil(order.promisedAt, clock) < 0
}

/** Ready orders whose next step happens in Pedidos or the Caixa, not in Entregas. */
export function awaitsCounterHandoff(order: RestaurantOrder) {
  return !order.canceled && order.status === "ready" && !order.delivery
}

function rank(order: RestaurantOrder, clock: number) {
  if (isLate(order, clock)) return 0
  if (order.status === "ready") return 1
  return 2
}

/** Queue order for Pedidos: late first, then ready for handoff, then by deadline. Ties go to the earliest deadline, then the oldest order. */
export function byUrgency(orders: RestaurantOrder[], clock: number) {
  return [...orders].sort((a, b) => rank(a, clock) - rank(b, clock)
    || Date.parse(a.promisedAt) - Date.parse(b.promisedAt)
    || Date.parse(a.createdAt) - Date.parse(b.createdAt))
}

/** History: most recent first. */
export function newestFirst(orders: RestaurantOrder[]) {
  return [...orders].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
}
