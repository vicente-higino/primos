import type { RestaurantOrder } from "./domain.ts"
import { canAssign } from "./delivery.ts"
import { inKitchen } from "./kitchen.ts"
import { elapsedMinutes, timeUntil } from "./ticketLabels.ts"

/** Orders in the kitchen past their deadline. Ready ones wait for handoff instead, and scheduled ones are not there yet. */
export function isLate(order: RestaurantOrder, clock: number) {
  return inKitchen(order) && timeUntil(order.promisedAt, clock) < 0
}

/** In a kitchen that works on paper, an order it already has: Pronto, the handoff or the departure may finish it. */
export function cookingOnPaper(order: RestaurantOrder, paper?: boolean) {
  return !!paper && inKitchen(order)
}

/** Orders whose next step happens in Pedidos or the Caixa, not in Entregas: ready ones and, on paper, any the kitchen has. */
export function awaitsCounterHandoff(order: RestaurantOrder, paper?: boolean) {
  return !order.canceled && !order.delivery && (order.status === "ready" || cookingOnPaper(order, paper))
}

/** The server keeps a delivery ready through the trip and settlement. Only food still
 * here (including a return or an undone departure) is waiting for handoff. */
export function readyHere(order: RestaurantOrder) {
  return !order.canceled && order.status === "ready" && (!order.delivery || canAssign(order.delivery.state))
}

function rank(order: RestaurantOrder, clock: number) {
  if (readyHere(order)) return 0
  if (isLate(order, clock)) return 1
  if (order.delivery?.state === "failed") return 2
  if (order.delivery?.state === "delivered") return 4
  if (order.delivery?.state === "dispatched") return 5
  return 3
}

/** Minutes since preparation finished, only while waiting here. */
export function readyMinutes(order: RestaurantOrder, clock: number) {
  if (!readyHere(order) || !order.readyAt) return undefined
  return elapsedMinutes(order.readyAt, clock)
}

/** From this many minutes waiting, a ready order is flagged: the food is getting cold. */
export const readyWaitAlert = 10
/** Sooner for a delivery nobody was chosen for, since the courier still has to come. */
export const noCourierAlert = 5

/**
 * Pedidos: food waiting here, late work, failed trips, other work, settlement and finally trips in progress.
 * Ties go to the earliest deadline, then the oldest order.
 */
export function byUrgency(orders: RestaurantOrder[], clock: number) {
  const readySince = (order: RestaurantOrder) => order.status === "ready" && order.readyAt ? Date.parse(order.readyAt) : Infinity
  return [...orders].sort((a, b) => rank(a, clock) - rank(b, clock)
    || (rank(a, clock) === 0 ? readySince(a) - readySince(b) || 0 : 0)
    || Date.parse(a.promisedAt) - Date.parse(b.promisedAt)
    || Date.parse(a.createdAt) - Date.parse(b.createdAt))
}

/** History: most recent first. */
export function newestFirst(orders: RestaurantOrder[]) {
  return [...orders].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
}

/** Hour, in America/Sao_Paulo, when one service day ends and the next begins, so a late service stays on its own day. */
export const serviceDayHour = 5

const localDate = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" })

/** The service day (YYYY-MM-DD) containing `clock`, or `daysBack` days before it. */
export function serviceDate(clock: number, daysBack = 0) {
  return localDate.format(new Date(clock - serviceDayHour * 3_600_000 - daysBack * 86_400_000))
}

/** Closed orders per page of an earlier day in Histórico. */
export const historyPage = 100
/** Closed orders per page of a search across every day. */
export const searchPage = 50
