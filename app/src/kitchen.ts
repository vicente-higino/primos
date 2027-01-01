import type { OrderLine, RestaurantOrder, Station } from "./domain.ts"
import { isAddOn, isFlavor } from "./recipes.ts"
import { packingStation } from "./stations.ts"

type Routed = Pick<OrderLine, "stations" | "parts">

// Sweets, ingredients and instructions that no other station handles. Combos repeat each item's name at Embalagem.
export function packingWork({ stations, parts = [] }: Routed) {
  return stations.every(s => s === "Packing") || parts.some(p => p.station === "Packing" && !p.packaging && (p.amount > 0
    || !!p.instruction && !parts.some(other => other.station !== "Packing"
      && other.instruction === p.instruction && other.component === p.component)))
}

/**
 * Stations that get a ticket for these lines. Every line may pass through Embalagem, but a station working
 * alone packs its own items. Embalagem joins only to gather two or more stations or for its own items.
 */
export function ticketStations(lines: Routed[]): Station[] {
  const routed = new Set(lines.flatMap(line => line.stations))
  const prep = [...routed].filter(s => s !== "Packing")
  return routed.has("Packing") && (prep.length !== 1 || lines.some(packingWork)) ? [...prep, "Packing"] : prep
}

/** Keep the sale intact. Kitchen projections exclude units finished before the last edit. */
export function kitchenLines(lines: OrderLine[], station?: Station): OrderLine[] {
  return lines.flatMap(line => {
    if (station && !line.stations.includes(station)) return []
    if (!line.prepared) return [line]
    const done = station ? line.prepared[station] ?? 0
      : Math.min(...line.stations.map(s => line.prepared?.[s] ?? 0))
    if (done >= line.quantity) return []
    const prepared = station ? undefined : Object.fromEntries(line.stations.map(s => [s, (line.prepared?.[s] ?? 0) - done]))
    return [{ ...line, quantity: line.quantity - done, prepared }]
  })
}

const changeLabels = { remove: "Sem", extra: "Extra de", add: "Com" }

/**
 * What a station reads under an order line: one block per combo item, holding only its own changes. Changes of the
 * line itself, such as a combo's own options, form a block without a name.
 */
export function itemBlocks(line: OrderLine, station?: Station) {
  const blocks = new Map<string | undefined, { name?: string; changes: Set<string> }>()
  for (const part of line.parts ?? []) {
    if (station && station !== "Packing" && part.station !== station) continue
    const text = part.instruction ?? (part.change && changeLabels[part.change] + " " + part.name.toLowerCase())
    if (!text) continue
    const block = blocks.get(part.component) ?? { changes: new Set<string>() }
    blocks.set(part.component, block)
    // A combo item opens with its count and name, such as "1× X-duplo", repeated for each of its stations.
    if (part.component && !part.amount && text.endsWith("× " + part.name)) block.name = text
    else block.changes.add(text)
  }
  return [...blocks].map(([component, { name, changes }]) => ({ component, name, changes: [...changes] }))
}

/**
 * What a station hands over whole to go with a pizza, such as its soft drink: "1× Guaraná · Com Pizza Gigante".
 * It reads only the accepted line, whose first station is the pizza's own, so station names and IDs never matter.
 * Flavours, add-ons, measured ingredients and combo items keep the full ticket.
 */
export function pizzaSide(line: OrderLine, station?: Station) {
  const { parts = [], stations } = line
  if (!station || station === packingStation || station === stations[0]) return
  if (!parts.some(isFlavor) || parts.some(p => p.component)) return
  const own = parts.filter(p => p.station === station && !p.packaging)
  const [item, ...others] = own.filter(p => p.amount > 0)
  if (!item || others.length || item.unit !== "un" || !Number.isInteger(item.amount) || own.some(p => isFlavor(p) || isAddOn(p))) return
  // The choice itself repeats the item's name. Anything else, such as "Sem gelo", still has to be read.
  const changes = itemBlocks(line, station).flatMap(block => block.changes).filter(text => !text.endsWith(item.name))
  return { name: item.name, amount: item.amount, changes }
}

export function dependencies(order: RestaurantOrder, station: Station) {
  return station === "Packing"
    ? order.stationTasks.filter(task => task.station !== station && task.status !== "ready").map(task => task.station)
    : []
}

/** The kitchen has it and has not finished it. Scheduled orders and those waiting for a Pix are not there yet. */
export function inKitchen(order: RestaurantOrder) {
  return !order.canceled && !order.heldUntil && !order.pix && (order.status === "new" || order.status === "preparing")
}

/**
 * The station holding a whole order: every other preparation is ready and only this one is not. Orders with a single
 * preparation station have none, since nothing else is waiting for it. Embalagem never holds the others.
 */
export function lastStation(order: Pick<RestaurantOrder, "stationTasks" | "lastStation">): Station | undefined {
  if (order.lastStation !== undefined) return order.lastStation ?? undefined
  const prep = order.stationTasks.filter(task => task.station !== packingStation)
  const open = prep.filter(task => task.status !== "ready")
  return open.length === 1 && prep.length > 1 ? open[0].station : undefined
}

const dueMinute = (order: RestaurantOrder) => Math.floor(Date.parse(order.promisedAt) / 60_000)

/**
 * Tickets in the order to work on them: what can be done now before what waits for other stations, then the earliest
 * deadline, which puts the latest first. Within the same minute, the ticket that frees a whole order, then the oldest.
 * Nothing here depends on the time, so tickets never change places only because minutes pass.
 */
export function kitchenQueue(orders: RestaurantOrder[]) {
  return orders.flatMap(order => !inKitchen(order) ? [] :
    order.stationTasks.filter(task => task.status !== "ready").map(task => ({
      order, ...task, blocked: dependencies(order, task.station).length > 0, last: lastStation(order) === task.station,
    })))
    .sort((a, b) => Number(a.blocked) - Number(b.blocked)
      || dueMinute(a.order) - dueMinute(b.order) || Number(b.last) - Number(a.last)
      || Date.parse(a.order.promisedAt) - Date.parse(b.order.promisedAt)
      || Date.parse(a.order.createdAt) - Date.parse(b.order.createdAt))
}
