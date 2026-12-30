import { stageOf, type Delivery } from "./delivery.ts"
import type { RestaurantOrder, Station } from "./domain.ts"
import { dependencies, inKitchen, kitchenLines, lastStation } from "./kitchen.ts"
import { noCourierAlert, readyMinutes, readyWaitAlert } from "./orderQueue.ts"
import { packingStation } from "./stations.ts"
import { deadlineText, duration, elapsedMinutes, timeUntil, urgencyLevel, warningMinutes, type Urgency } from "./ticketLabels.ts"

// What needs attention now, worked out from the live list and the shared clock. Everything here is what was observed:
// states, deadlines and recorded times. Nothing is estimated, so it works without a history of preparation times.

type Names = (station: Station) => string

const lists = new Intl.ListFormat("pt-BR")

/**
 * "a Chapa", "as Bebidas", "o Forno": the restaurant names its stations, so the ending of the first word decides.
 * A name whose ending does not tell gets no article and "pronto".
 */
function grammar(name: string) {
  const [word] = name.toLowerCase().split(/[\s-]/)
  const [article, ready] = /(a|gem|ção)$/.test(word) ? ["a ", "pronta"] : /(as|gens|ções)$/.test(word) ? ["as ", "prontas"]
    : /os$/.test(word) ? ["os ", "prontos"] : /o$/.test(word) ? ["o ", "pronto"] : ["", "pronto"]
  return { named: article + name, ready: name + " " + ready }
}

/** Food of an unfinished order already waiting for the other stations: the longest wait on record, or nothing. */
export function foodWaiting({ stationTasks }: RestaurantOrder, clock: number) {
  const prep = stationTasks.filter(task => task.station !== packingStation)
  if (prep.every(task => task.status === "ready")) return
  const [first] = prep.flatMap(({ station, status, readyAt }) => status === "ready" && readyAt ? [{ station, minutes: elapsedMinutes(readyAt, clock) }] : [])
    .sort((a, b) => b.minutes - a.minutes)
  return first
}

/** "Chapa pronta há 8 min". Nothing in the first minute. */
export function foodWaitingText(order: RestaurantOrder, clock: number, name: Names) {
  const food = foodWaiting(order, clock)
  return food && food.minutes > 0 ? `${grammar(name(food.station)).ready} há ${duration(food.minutes)}` : ""
}

/** Why an order in the kitchen is not finished yet, in one line. Empty when it is not there. */
export function holdUp(order: RestaurantOrder, clock: number, name: Names) {
  if (!inKitchen(order)) return ""
  const prep = order.stationTasks.filter(task => task.station !== packingStation)
  const open = prep.filter(task => task.status !== "ready"), packing = order.stationTasks.find(task => task.station === packingStation)
  if (!open.length) return !packing || packing.status === "ready" ? ""
    : packing.status === "preparing" ? name(packingStation) + " em andamento"
    : prep.length > 1 ? "Todas as estações prontas · Falta embalar" : "Falta embalar"
  const last = lastStation(order)
  if (!last && open.length === 1) return open[0].status === "preparing" ? name(open[0].station) + " em preparo" : "Aguardando " + name(open[0].station)
  const waiting = last ? "Aguardando apenas " + grammar(name(last)).named : "Aguardando " + lists.format(open.map(task => name(task.station)))
  return [foodWaitingText(order, clock, name), waiting].filter(Boolean).join(" · ")
}

/** An order whose hold-up says more than the list of its stations: food waiting, one station left or only the packing. */
export function notable(order: RestaurantOrder) {
  const prep = order.stationTasks.filter(task => task.station !== packingStation)
  return inKitchen(order) && prep.length > 1 && prep.some(task => task.status === "ready")
}

export type StationLoad = {
  station: Station
  /** Tickets that can start now, and those already started. */
  waiting: number; preparing: number
  /** Embalagem only: tickets that wait for other stations. They are nobody's work here, so nothing else counts them. */
  blocked: number
  /** Deadlines of the tickets that can be worked on. Late includes critical. */
  late: number; critical: number; soon: number
  /** Longest delay among them, in minutes. */
  delay: number
  /** Orders that wait only for this station while the others are finished. */
  only: number
  /** Units still to make, over every ticket that can be worked on. */
  items: number
  /** Longest wait of a ticket not started. Only where the moment it reached the station is on record. */
  oldest?: number
}

/** A scheduled order, or one that waited for its Pix, reached the kitchen after it was created, and that moment is not in the list. */
const maybeHeld = new Set<RestaurantOrder["source"]>(["iFood", "Online", "WhatsApp"])

/** When a ticket could be started: Embalagem once the last station finished, the others when the order came in. */
function sinceWhen(order: RestaurantOrder, station: Station) {
  const before = station === packingStation ? order.stationTasks.filter(task => task.station !== station) : []
  if (!before.length) return maybeHeld.has(order.source) || order.revision ? undefined : order.createdAt
  const times = before.map(task => task.readyAt ? Date.parse(task.readyAt) : NaN), last = Math.max(...times)
  return Number.isNaN(last) ? undefined : new Date(last).toISOString()
}

/** The work of each station, in the order given. A station without tickets keeps its zeros. */
export function stationLoads(orders: RestaurantOrder[], stations: Station[], clock: number): StationLoad[] {
  const loads = new Map(stations.map((station): [Station, StationLoad] =>
    [station, { station, waiting: 0, preparing: 0, blocked: 0, late: 0, critical: 0, soon: 0, delay: 0, only: 0, items: 0 }]))
  for (const order of orders) {
    if (!inKitchen(order)) continue
    const remaining = timeUntil(order.promisedAt, clock), level = urgencyLevel(remaining), last = lastStation(order)
    for (const { station, status } of order.stationTasks) {
      const load = loads.get(station)
      if (!load || status === "ready") continue
      if (dependencies(order, station).length) { load.blocked++; continue }
      if (status === "preparing") load.preparing++
      else {
        load.waiting++
        const since = sinceWhen(order, station)
        if (since) load.oldest = Math.max(load.oldest ?? 0, elapsedMinutes(since, clock))
      }
      if (level === "late" || level === "critical") { load.late++; load.delay = Math.max(load.delay, -remaining) }
      if (level === "critical") load.critical++
      if (level === "due" || level === "warning") load.soon++
      if (last === station) load.only++
      load.items += kitchenLines(order.lines, station).reduce((sum, line) => sum + line.quantity, 0)
    }
  }
  return [...loads.values()]
}

/**
 * The station to help first, or nothing while no deadline is near. The number of tickets does not decide, since a long
 * queue with time to spare is not a problem: late tickets, then whole orders held by it, then close deadlines, then the longest delay.
 */
export function needsHelp(loads: StationLoad[]) {
  return loads.filter(load => load.late || load.soon)
    .sort((a, b) => b.late - a.late || b.only - a.only || b.soon - a.soon || b.delay - a.delay)[0]?.station
}

/** The whole kitchen, each order once however many stations it has. */
export function kitchenTotals(orders: RestaurantOrder[], clock: number) {
  const totals = { active: 0, preparing: 0, late: 0, soon: 0, single: 0, packable: 0 }
  for (const order of orders) {
    if (!inKitchen(order)) continue
    const level = urgencyLevel(timeUntil(order.promisedAt, clock))
    totals.active++
    if (order.status === "preparing") totals.preparing++
    if (level === "late" || level === "critical") totals.late++
    else if (level) totals.soon++
    if (lastStation(order)) totals.single++
    if (order.stationTasks.some(task => task.station === packingStation && task.status === "pending") && !dependencies(order, packingStation).length) totals.packable++
  }
  return totals
}

type ReadyWait = {
  /** What it waits for. An order eaten here is with its customer already. */
  step: "courier" | "leave" | "payment" | "pickup"
  /** Whole minutes since it was ready. Missing without a record of that moment: the order's age never replaces it. */
  minutes?: number
  /** Minutes to the arrival promised to the customer. */
  left?: number
  /** Of that arrival, counting the trip still ahead: the order has to leave before the arrival itself is near. */
  delivery: Urgency | null
  /** The wait itself is too long. */
  cold: boolean
}

/** A finished order still in the restaurant. Nothing for the ones on the road, eaten here, closed or not ready. */
export function readyWait(order: RestaurantOrder, clock: number): ReadyWait | undefined {
  if (order.canceled || order.status !== "ready") return
  const minutes = readyMinutes(order, clock), job = order.delivery
  if (!job) return order.orderType === "Pickup" ? { step: "pickup", minutes, delivery: null, cold: (minutes ?? 0) >= readyWaitAlert } : undefined
  const step = ({ assign: "courier", leave: "leave", payment: "payment" } as const)[stageOf({ ...order, delivery: job }) as string]
  if (!step) return
  return { step, minutes, ...arrival(job, clock), cold: (minutes ?? 0) >= (step === "courier" ? noCourierAlert : readyWaitAlert) }
}

function arrival(job: Delivery, clock: number) {
  const left = timeUntil(job.arrival, clock)
  return { left, delivery: urgencyLevel(left) ?? (left <= (job.estimatedMinutes ?? 0) + warningMinutes ? "warning" as const : null) }
}

export function readySince(minutes?: number) {
  return minutes ? "Pronto há " + duration(minutes) : minutes === 0 ? "Pronto agora" : "Pronto"
}

const steps = { courier: "Sem entregador", leave: "Aguardando saída", payment: "Aguardando pagamento" }

/** "Pronto há 7 min · Sem entregador", "Retirada · Pronto há 15 min". */
export function readyText({ step, minutes }: ReadyWait) {
  return step === "pickup" ? "Retirada · " + readySince(minutes) : readySince(minutes) + " · " + steps[step]
}

/** The arrival promised to the customer, never mixed with the kitchen's deadline. */
export function arrivalText(left: number) {
  return left < 0 ? "Entrega com " + duration(-left) + " de atraso" : left ? "Entrega prevista em " + duration(left) : "Entrega prevista para agora"
}

export type Attention = { order: RestaurantOrder; tone: "danger" | "warning"; title: string; detail: string; place: "orders" | "delivery" }

/** Orders somebody should look at, worst first, each only once. On paper no station is named, since nobody records them. */
export function attention(orders: RestaurantOrder[], clock: number, name: Names, paper = false): Attention[] {
  const found: (Attention & { rank: number; minutes: number })[] = []
  for (const order of orders) {
    const wait = readyWait(order, clock)
    if (wait) {
      const late = wait.left !== undefined && wait.left < 0
      if (!late && !wait.cold && !wait.delivery) continue
      found.push({ order, tone: late ? "danger" : "warning", title: readyText(wait),
        detail: wait.delivery && wait.left !== undefined ? arrivalText(wait.left) : "", place: wait.step === "pickup" ? "orders" : "delivery",
        rank: wait.delivery === "critical" ? 0 : late ? 1 : wait.cold ? 2 : 3, minutes: late ? -wait.left! : wait.minutes ?? 0 })
      continue
    }
    if (!inKitchen(order)) continue
    const remaining = timeUntil(order.promisedAt, clock), level = urgencyLevel(remaining)
    if (!level) continue
    const late = level === "late" || level === "critical"
    found.push({ order, tone: late ? "danger" : "warning", title: deadlineText(remaining), detail: paper ? "" : holdUp(order, clock, name), place: "orders",
      rank: level === "critical" ? 0 : late ? 1 : 3, minutes: -remaining })
  }
  return found.sort((a, b) => a.rank - b.rank || b.minutes - a.minutes || Date.parse(a.order.promisedAt) - Date.parse(b.order.promisedAt))
    .map(({ rank: _rank, minutes: _minutes, ...item }) => item)
}

/**
 * Keeps tickets where they are while somebody uses the list: `held` is the order on the screen when they touched it.
 * New tickets go to the end, finished ones leave. Without `held` the queue shows as it is.
 */
export function steady<T>(queue: T[], held: string[] | undefined, key: (item: T) => string): T[] {
  if (!held) return queue
  const places = new Map(held.map((id, place) => [id, place]))
  return queue.map((item, place) => ({ item, place: places.get(key(item)) ?? held.length + place }))
    .sort((a, b) => a.place - b.place).map(({ item }) => item)
}
