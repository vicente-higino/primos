import type { Delivery } from "../src/delivery.ts"
import type { OrderLine, RestaurantOrder, StationTaskStatus } from "../src/domain.ts"
import { ticketStations } from "../src/kitchen.ts"
import { defaultStations, type StationInfo } from "../src/stations.ts"

const minute = 60_000

/** The seeded stations and one the restaurant made itself, before Embalagem. */
export const busyStations: StationInfo[] = [...defaultStations.slice(0, -1), { id: "st-doces", name: "Doces", archived: false }, defaultStations.at(-1)!]

const products: [name: string, station: string, ingredient: string][] = [
  ["X-tudo", "Grill", "Hambúrguer"], ["Batata grande", "Fryer", "Batata"], ["Pizza Média 30cm", "Pizza", "Disco médio"],
  ["Guaraná lata", "Drinks", "Guaraná lata"], ["Dog tradicional", "HotDog", "Salsicha"], ["Pudim", "st-doces", "Pudim"],
]
/** Products of each order, by position above, with more work at Chapa and Pizza. */
const mixes = [[0, 1], [0], [2, 3], [0, 1, 3], [2], [4, 3], [0, 2], [5, 0], [2, 1, 3], [0]]
const customers = ["Ana Fictícia", "Bruno Fictício", "Mesa 4", "Caio Fictício", "Dora Fictícia"]

export const busyCouriers = [{ id: 1, name: "Ivo Teste", active: true }, { id: 2, name: "Lia Teste", active: true }]

/**
 * A fictional restaurant at its busiest: `count` open orders over several stations at the instant `clock`.
 * Always the same for the same input. One in five is ready and waits for a courier, a departure or its customer.
 */
export function busyKitchen(count: number, clock: number): RestaurantOrder[] {
  const at = (minutes: number) => new Date(clock + minutes * minute).toISOString()
  return Array.from({ length: count }, (_, i): RestaurantOrder => {
    const id = "busy-" + i, done = i % 5 === 4
    // From 14 minutes late to 45 minutes ahead, not in the order they arrived.
    const promised = ((i * 17) % 60) - 14
    const lines: OrderLine[] = mixes[i % mixes.length].map((product, position) => {
      const [name, station, ingredient] = products[product], extra = (i + position) % 4 === 0
      return { id: `${id}-${position}`, name, quantity: 1 + (i + position) % 3, stations: [station, "Packing"],
        ...((i + position) % 7 === 0 ? { notes: "Cortar ao meio" } : {}),
        parts: [{ name: ingredient, station, unit: "un", amount: 1 },
          ...(extra ? [{ name: "Cebola", station, unit: "un" as const, amount: 0, change: "remove" as const }] : [])] }
    })
    const stations = ticketStations(lines), prep = stations.filter(s => s !== "Packing")
    // How far the preparation went: nothing, one started, all but one finished, or everything.
    // Without Embalagem the last station already makes the order ready.
    const stage = done ? 3 : stations.includes("Packing") ? i % 4 : i % 2
    const status = (position: number): StationTaskStatus => stage === 3 ? "ready" : stage === 2 && position ? "ready" : stage && !position ? "preparing" : "pending"
    const orderType = done ? i % 3 === 0 ? "Pickup" : "Delivery" : i % 3 === 0 ? "Dine in" : i % 3 === 1 ? "Pickup" : "Delivery"
    const waited = 2 + (i * 7) % 19
    const courierId = i % 2 ? 1 + i % busyCouriers.length : null
    const delivery: Delivery | undefined = orderType === "Delivery" ? { phone: "(21) 90000-" + String(1000 + i), address: `Rua Fictícia, ${10 + i}`, reference: "", collection: "pix",
      fee: 5, arrival: at(promised + 20), estimatedMinutes: 20, state: courierId ? "assigned" : "waiting", version: 1, courierId, tendered: null, events: [] } : undefined
    return { id, number: String(1200 + i), source: orderType === "Delivery" ? "Phone" : "Counter", customer: customers[i % customers.length], orderType, lines,
      status: done ? "ready" : stage ? "preparing" : "new", createdAt: at(promised - 25), promisedAt: at(promised), total: 20 + i % 40,
      ...(i % 9 === 0 ? { notes: "Tudo sem sal" } : {}), ...(done ? { readyAt: at(-waited) } : stage ? { preparingAt: at(-waited - 4) } : {}), delivery,
      stationTasks: stations.map(station => {
        const state = station === "Packing" ? done ? "ready" : "pending" : status(prep.indexOf(station))
        return { station, status: state, ...(state === "ready" ? { readyAt: at(-waited) } : {}) }
      }) }
  })
}
