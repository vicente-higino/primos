import test from "node:test"
import assert from "node:assert/strict"
import { busyKitchen, busyStations } from "./busy-kitchen.ts"
import type { Delivery } from "../src/delivery.ts"
import type { RestaurantOrder, StationTask, StationTaskStatus } from "../src/domain.ts"
import { inKitchen, kitchenQueue, lastStation } from "../src/kitchen.ts"
import { arrivalText, attention, foodWaiting, holdUp, kitchenTotals, needsHelp, notable, readyText, readyWait, stationLoads, steady } from "../src/kitchenFlow.ts"
import { deadlineCounts, deadlineText, timeUntil, urgencyLevel } from "../src/ticketLabels.ts"

const clock = Date.parse("2026-12-29T22:00:00Z"), minute = 60_000
const at = (minutes: number) => new Date(clock + minutes * minute).toISOString()
const names = new Map(busyStations.map(s => [s.id, s.name]))
const name = (id: string) => names.get(id) ?? id
const stations = busyStations.map(s => s.id)
/** "Grill:ready@-8" finished 8 minutes ago. */
const tasks = (...list: string[]): StationTask[] => list.map(text => {
  const [, station, status, ready] = /^([\w-]+):(\w+)(?:@(-?\d+))?$/.exec(text)!
  return { station, status: status as StationTaskStatus, ...(ready ? { readyAt: at(Number(ready)) } : {}) }
})
let count = 0
const order = (stationTasks: StationTask[], fields: Partial<RestaurantOrder> = {}): RestaurantOrder => ({ id: "o" + ++count, number: String(count), customer: "", source: "Counter",
  orderType: "Pickup", total: 10, status: "preparing", createdAt: at(-20), promisedAt: at(30), stationTasks,
  lines: stationTasks.filter(t => t.station !== "Packing").map(t => ({ id: t.station, name: t.station, quantity: 2, stations: [t.station, "Packing"] })), ...fields })
const load = (orders: RestaurantOrder[], station: string) => stationLoads(orders, stations, clock).find(l => l.station === station)!
const why = (o: RestaurantOrder) => holdUp(o, clock, name)
const delivery = (fields: Partial<Delivery> = {}): Delivery => ({ phone: "", address: "", reference: "", collection: "pix", fee: 5, arrival: at(60), estimatedMinutes: 20, state: "waiting", version: 1, courierId: null, tendered: null, events: [], ...fields })
const ready = (fields: Partial<RestaurantOrder> = {}) => order(tasks("Grill:ready"), { status: "ready", ...fields })

test("deadline levels change exactly at their minutes", () => {
  const level = (ms: number) => { const left = timeUntil(at(0), clock + ms); return [urgencyLevel(left), urgencyLevel(left) && deadlineText(left)] }
  assert.deepEqual(level(-5 * minute - 1), [null, null])
  assert.deepEqual(level(-5 * minute), ["warning", "Prazo em 5 min"])
  assert.deepEqual(level(-1), ["warning", "Prazo em 1 min"])
  assert.deepEqual(level(0), ["due", "Prazo agora"])
  assert.deepEqual(level(minute - 1), ["due", "Prazo agora"])
  assert.deepEqual(level(minute), ["late", "1 min de atraso"])
  assert.deepEqual(level(10 * minute - 1), ["late", "9 min de atraso"])
  assert.deepEqual(level(10 * minute), ["critical", "10 min de atraso"])
  assert.deepEqual(level(100 * minute), ["critical", "1 h 40 de atraso"])
  assert.deepEqual(deadlineCounts([-12, -1, 0, 5, 6].map(m => ({ promisedAt: at(m) })), clock), { late: 2, atRisk: 2 })
})

test("the hold-up names what is missing and never blames Embalagem for others", () => {
  assert.equal(why(order(tasks("Grill:pending"), { status: "new" })), "Aguardando Chapa")
  assert.equal(why(order(tasks("Grill:preparing"))), "Chapa em preparo")
  assert.equal(why(order(tasks("Pizza:pending", "Drinks:pending", "Packing:pending"))), "Aguardando Pizza e Bebidas")
  assert.equal(why(order(tasks("Grill:pending", "Pizza:ready", "Packing:pending"))), "Aguardando apenas a Chapa")
  assert.equal(why(order(tasks("Pizza:pending", "Grill:ready@-8", "Packing:pending"))), "Chapa pronta há 8 min · Aguardando apenas a Pizza")
  assert.equal(why(order(tasks("Grill:ready@-3", "Pizza:ready@-1", "Packing:pending"))), "Todas as estações prontas · Falta embalar")
  assert.equal(why(order(tasks("Grill:ready@-3", "Pizza:ready@-1", "Packing:preparing"))), "Embalagem em andamento")
  assert.equal(why(order(tasks("Packing:pending"), { status: "new" })), "Falta embalar")
  // Names the restaurant chose. Without a telling ending there is no article.
  const custom = new Map([["st-forno", "Forno a lenha"], ["st-bar", "Bar"], ["st-sal", "Saladas"]]), called = (id: string) => custom.get(id) ?? id
  const last = (id: string) => holdUp(order(tasks(id + ":pending", "Grill:ready")), clock, called)
  assert.deepEqual(["st-forno", "st-bar", "st-sal"].map(last), ["Aguardando apenas o Forno a lenha", "Aguardando apenas Bar", "Aguardando apenas as Saladas"])
  // Nothing to say about orders that are not in the kitchen.
  for (const fields of [{ status: "ready" }, { status: "completed" }, { canceled: true }, { heldUntil: at(60) }, { heldUntil: at(60), pix: { code: "A", payBy: at(9) } }] as Partial<RestaurantOrder>[])
    assert.equal(why(order(tasks("Grill:pending"), fields)), "")
})

test("food waits only from a recorded moment", () => {
  assert.equal(foodWaiting(order(tasks("Grill:ready", "Pizza:pending")), clock), undefined)
  assert.deepEqual(foodWaiting(order(tasks("Grill:ready@-4", "Fryer:ready@-9", "Drinks:ready", "Pizza:pending")), clock), { station: "Fryer", minutes: 9 })
  assert.equal(foodWaiting(order(tasks("Grill:ready@-4", "Pizza:ready@-1", "Packing:pending")), clock), undefined)
  assert.equal(why(order(tasks("Grill:ready@0", "Pizza:pending"))), "Aguardando apenas a Pizza", "less than a minute")
})

test("a station holds an order only when the others finished", () => {
  assert.equal(lastStation(order(tasks("Grill:pending"))), undefined, "alone")
  assert.equal(lastStation(order(tasks("Grill:pending", "Packing:pending"))), undefined)
  assert.equal(lastStation(order(tasks("Grill:pending", "Pizza:preparing", "Packing:pending"))), undefined)
  assert.equal(lastStation(order(tasks("Grill:preparing", "Pizza:ready", "Packing:pending"))), "Grill")
  assert.equal(lastStation(order(tasks("Grill:ready", "Pizza:ready", "Packing:pending"))), undefined, "never Embalagem")
  // A kitchen screen receives only its own tasks, so what the server says wins over what they suggest.
  assert.equal(lastStation(order(tasks("Grill:ready", "Fryer:pending"), { lastStation: null })), undefined)
  assert.equal(lastStation(order(tasks("Fryer:pending"), { lastStation: "Fryer" })), "Fryer")
  // Another station added by a correction.
  const reopened = order(tasks("Grill:ready@-15", "Drinks:pending", "Packing:pending"), { revision: 1 })
  assert.ok(notable(reopened) && inKitchen(reopened))
  assert.equal(why(reopened), "Chapa pronta há 15 min · Aguardando apenas as Bebidas")
})

test("station figures keep blocked work apart and count what can be done", () => {
  const orders = [order(tasks("Grill:pending", "Pizza:ready", "Packing:pending"), { promisedAt: at(-12) }), order(tasks("Grill:preparing"), { promisedAt: at(3) }),
    order(tasks("Grill:pending"), { createdAt: at(-33) }), order(tasks("Grill:ready@-6", "Fryer:ready@-2", "Packing:pending"), { promisedAt: at(-2) }),
    order(tasks("st-doces:pending"), { promisedAt: at(0) }), order(tasks("Grill:pending"), { heldUntil: at(90) }), order(tasks("Grill:pending"), { canceled: true })]
  assert.deepEqual(load(orders, "Grill"), { station: "Grill", waiting: 2, preparing: 1, blocked: 0, late: 1, critical: 1, soon: 1, delay: 12, only: 1, items: 6, oldest: 33 })
  const packing = load(orders, "Packing")
  assert.deepEqual([packing.waiting, packing.blocked, packing.late, packing.critical, packing.delay, packing.oldest], [1, 1, 1, 0, 2, 2], "the order 12 min late waits for Chapa, not for Embalagem")
  assert.deepEqual([load(orders, "st-doces").soon, load(orders, "Pizza").waiting], [1, 0], "a station the restaurant made, and one without work")
  assert.deepEqual(kitchenTotals(orders, clock), { active: 5, preparing: 5, late: 2, soon: 2, single: 1, packable: 1 })
  // Archived or unknown stations are left out, never a failure.
  assert.deepEqual(stationLoads(orders, ["Pizza"], clock).map(l => l.station), ["Pizza"])
})

test("no wait is made up when the moment is not known", () => {
  assert.equal(load([order(tasks("Grill:pending"), { source: "iFood", createdAt: at(-300) })], "Grill").oldest, undefined, "may have been scheduled")
  assert.equal(load([order(tasks("Grill:pending"), { revision: 1 })], "Grill").oldest, undefined, "may have been added later")
  assert.equal(load([order(tasks("Grill:ready@-3", "Pizza:ready", "Packing:pending"))], "Packing").oldest, undefined)
  assert.equal(load([order(tasks("Packing:pending"), { createdAt: at(-7) })], "Packing").oldest, 7)
})

test("the station to help is chosen by deadlines, not by the length of its queue", () => {
  const long = Array.from({ length: 12 }, () => order(tasks("Grill:pending")))
  assert.equal(needsHelp(stationLoads(long, stations, clock)), undefined)
  assert.equal(needsHelp(stationLoads([...long, order(tasks("Pizza:pending"), { promisedAt: at(4) })], stations, clock)), "Pizza")
  const blocked = order(tasks("Fryer:pending", "Drinks:ready", "Packing:pending"), { promisedAt: at(-3) })
  assert.equal(needsHelp(stationLoads([...long, blocked], stations, clock)), "Fryer")
})

test("the queue puts possible work first, then the deadline, then what frees an order", () => {
  const late = order(tasks("Grill:pending"), { promisedAt: at(-3) }), held = order(tasks("Grill:pending", "Pizza:ready", "Packing:pending"), { promisedAt: at(10) })
  const same = order(tasks("Grill:pending"), { promisedAt: at(10), createdAt: at(-40) }), packable = order(tasks("Pizza:ready", "Drinks:ready", "Packing:pending"), { promisedAt: at(20) })
  const queue = (now: RestaurantOrder[]) => kitchenQueue(now).map(t => [t.order.id, t.station, t.blocked, t.last])
  assert.deepEqual(queue([same, packable, held, late]), [[late.id, "Grill", false, false], [held.id, "Grill", false, true], [same.id, "Grill", false, false],
    [packable.id, "Packing", false, false], [held.id, "Packing", true, false]])
  // The last dependency finishes: Embalagem can start.
  const freed = { ...held, stationTasks: tasks("Grill:ready@0", "Pizza:ready", "Packing:pending") }
  assert.deepEqual(queue([freed]), [[freed.id, "Packing", false, false]])
})

test("tickets keep their places while somebody uses the list", () => {
  const key = (id: string) => id
  assert.deepEqual(steady(["b", "a", "c"], undefined, key), ["b", "a", "c"])
  assert.deepEqual(steady(["new", "c", "a", "b", "other"], ["a", "gone", "b", "c"], key), ["a", "b", "c", "new", "other"])
})

test("ready orders say what they wait for and since when", () => {
  const said = (fields: Partial<RestaurantOrder>) => { const wait = readyWait(ready(fields), clock); return wait && [readyText(wait), wait.cold, wait.delivery] }
  assert.deepEqual(said({ orderType: "Delivery", readyAt: at(-7), delivery: delivery() }), ["Pronto há 7 min · Sem entregador", true, null])
  assert.deepEqual(said({ orderType: "Delivery", readyAt: at(-7), delivery: delivery({ state: "assigned", courierId: 1 }) }), ["Pronto há 7 min · Aguardando saída", false, null])
  assert.deepEqual(said({ orderType: "Delivery", readyAt: at(-12), delivery: delivery({ state: "assigned", courierId: 1 }) }), ["Pronto há 12 min · Aguardando saída", true, null])
  assert.deepEqual(said({ orderType: "Delivery", readyAt: at(-1), delivery: delivery({ state: "assigned", courierId: 1, collection: "prepaid" }) }), ["Pronto há 1 min · Aguardando pagamento", false, null])
  assert.deepEqual(said({ readyAt: at(-15) }), ["Retirada · Pronto há 15 min", true, null])
  // Old, but nobody recorded when it was ready.
  assert.deepEqual(said({ createdAt: at(-90) }), ["Retirada · Pronto", false, null])
  // The trip of 20 minutes counts before the arrival itself is near.
  assert.deepEqual(said({ orderType: "Delivery", readyAt: at(0), delivery: delivery({ arrival: at(25) }) }), ["Pronto agora · Sem entregador", false, "warning"])
  assert.deepEqual(said({ orderType: "Delivery", readyAt: at(0), delivery: delivery({ arrival: at(26) }) }), ["Pronto agora · Sem entregador", false, null])
  for (const fields of [{ orderType: "Dine in" }, { canceled: true }, { status: "completed" }, { orderType: "Delivery", delivery: delivery({ state: "dispatched" }) }, { orderType: "Delivery", delivery: delivery({ state: "delivered" }) }] as Partial<RestaurantOrder>[])
    assert.equal(said({ readyAt: at(-30), ...fields }), undefined)
  assert.deepEqual([8, 0, -5].map(arrivalText), ["Entrega prevista em 8 min", "Entrega prevista para agora", "Entrega com 5 min de atraso"])
})

test("attention lists each order once, worst first, and nothing once it is solved", () => {
  const critical = order(tasks("Grill:pending", "Pizza:ready", "Packing:pending"), { promisedAt: at(-12) }), packable = order(tasks("Grill:ready@-9", "Pizza:ready@-8", "Packing:pending"), { promisedAt: at(-7) })
  const soon = order(tasks("Pizza:preparing"), { promisedAt: at(4) }), cold = ready({ orderType: "Delivery", readyAt: at(-15), delivery: delivery() })
  const gone = ready({ orderType: "Delivery", readyAt: at(0), delivery: delivery({ arrival: at(-2) }) })
  const calm = [order(tasks("Grill:pending")), ready({ readyAt: at(-1) }), order(tasks("Grill:pending"), { heldUntil: at(9), promisedAt: at(-1) })]
  const list = (paper = false, orders = [soon, ...calm, cold, gone, packable, critical]) => attention(orders, clock, name, paper).map(a => [a.order.id, a.title, a.detail, a.tone, a.place])
  assert.deepEqual(list(), [
    [critical.id, "12 min de atraso", "Aguardando apenas a Chapa", "danger", "orders"], [packable.id, "7 min de atraso", "Todas as estações prontas · Falta embalar", "danger", "orders"],
    [gone.id, "Pronto agora · Sem entregador", "Entrega com 2 min de atraso", "danger", "delivery"], [cold.id, "Pronto há 15 min · Sem entregador", "", "warning", "delivery"],
    [soon.id, "Prazo em 4 min", "Pizza em preparo", "warning", "orders"]])
  assert.deepEqual(list(true).map(row => row[2]), ["", "", "Entrega com 2 min de atraso", "", ""], "no station on paper")
  assert.deepEqual(list(false, [{ ...critical, status: "ready", readyAt: at(0) }]), [], "finished")
})

test("a hundred orders at once are counted right and quickly", () => {
  const orders = busyKitchen(100, clock), loads = stationLoads(orders, stations, clock), totals = kitchenTotals(orders, clock), queue = kitchenQueue(orders)
  const active = orders.filter(o => o.status !== "ready"), late = active.filter(o => Date.parse(o.promisedAt) <= clock - minute)
  assert.equal(orders.length, 100)
  assert.deepEqual([totals.active, totals.late], [active.length, late.length])
  assert.equal(queue.length, active.flatMap(o => o.stationTasks).filter(t => t.status !== "ready").length)
  assert.equal(loads.reduce((sum, l) => sum + l.waiting + l.preparing + l.blocked, 0), queue.length)
  assert.equal(loads.reduce((sum, l) => sum + l.blocked, 0), queue.filter(t => t.blocked).length)
  assert.ok(loads.reduce((sum, l) => sum + l.late, 0) >= totals.late, "a station counts its tickets, the kitchen its orders")
  assert.equal(new Set(attention(orders, clock, name).map(a => a.order.id)).size, attention(orders, clock, name).length)
  const began = performance.now()
  for (let i = 0; i < 20; i++) { stationLoads(orders, stations, clock); kitchenTotals(orders, clock); kitchenQueue(orders); attention(orders, clock, name) }
  assert.ok((performance.now() - began) / 20 < 50, "far below one frame of a slow tablet, with room for a busy computer")
})
