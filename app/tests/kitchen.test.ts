import test from "node:test"
import assert from "node:assert/strict"
import { itemBlocks, kitchenQueue, pizzaSide, ticketStations } from "../src/kitchen.ts"
import { menuItems, type MenuItem, type Option } from "../src/catalog.ts"
import { moveStation } from "../src/menuChanges.ts"
import { demand, prepare } from "../src/recipes.ts"
import { timeUntil, urgencyLevel } from "../src/ticketLabels.ts"
import type { OrderLine, RestaurantOrder } from "../src/domain.ts"

const order: RestaurantOrder = {
  id: "one", number: "1", customer: "", source: "Counter", orderType: "Pickup", total: 20,
  status: "new", createdAt: "2026-01-01T12:00Z", promisedAt: "2026-01-01T12:20Z",
  lines: [{ id: "1", name: "Duplo", quantity: 2, stations: ["Grill", "Packing"],
    parts: [{ name: "Hambúrguer", station: "Grill", unit: "un", amount: 2 }] }],
  stationTasks: [{ station: "Packing", status: "pending" }, { station: "Grill", status: "pending" }],
}

test("earliest deadline first, blocked packing last, ready orders leave production", () => {
  const urgent = { ...order, id: "two", promisedAt: "2026-01-01T12:10Z" }
  const queue = kitchenQueue([order, urgent, { ...order, status: "ready" }])
  assert.deepEqual(queue.map(t => [t.order.id, t.station, t.blocked]), [
    ["two", "Grill", false], ["one", "Grill", false], ["two", "Packing", true], ["one", "Packing", true],
  ])
  assert.equal(timeUntil(urgent.promisedAt, Date.parse(urgent.promisedAt) + 1000), 0)
})

test("urgencyLevel returns the right level for time remaining", () => {
  const at = "2026-01-01T12:00Z"
  const t = Date.parse(at)
  const level = (clock: number) => urgencyLevel(timeUntil(at, clock))
  assert.equal(level(t - 5 * 60_000 - 1), null, "just outside 5 min")
  assert.equal(level(t - 5 * 60_000), "warning", "exactly 5 min")
  assert.equal(level(t - 5 * 60_000 + 1), "warning", "just inside 5 min")
  assert.equal(level(t), "due", "exactly at the deadline")
  assert.equal(level(t + 60_000 - 1), "due", "the minute of the deadline")
  assert.equal(level(t + 60_000), "late", "a whole minute past")
  assert.equal(level(t + 30 * 60_000), "critical", "30 min late")
})

test("finished prep unlocks packing without double counting ingredients", () => {
  const packedNext: RestaurantOrder = { ...order, status: "preparing",
    stationTasks: [{ station: "Packing", status: "pending" }, { station: "Grill", status: "ready" }] }
  assert.equal(kitchenQueue([packedNext])[0].blocked, false)
  assert.deepEqual(demand([order, packedNext]), [["Hambúrguer (un)", 4]])
  assert.deepEqual(demand([packedNext], "Grill"), [])
  assert.deepEqual(demand([packedNext], "Packing"), demand([order]))
  assert.deepEqual(demand([{ ...order, status: "ready" }]), [])
})

test("a screen with several stations counts only their open work, once", () => {
  const mixed: RestaurantOrder = { ...order, lines: [...order.lines,
    { id: "2", name: "Batata", quantity: 1, stations: ["Fryer", "Packing"], parts: [{ name: "Batata", station: "Fryer", unit: "g", amount: 100 }] },
    { id: "3", name: "Suco", quantity: 1, stations: ["Drinks", "Packing"], parts: [{ name: "Limão", station: "Drinks", unit: "g", amount: 50 }] }],
    stationTasks: ["Grill", "Fryer", "Drinks", "Packing"].map(station => ({ station, status: "pending" as const })) }
  assert.deepEqual(demand([mixed], ["Grill", "Fryer"]), [["Hambúrguer (un)", 4], ["Batata (g)", 100]])
  assert.deepEqual(demand([mixed], ["Grill", "Packing"]), [["Hambúrguer (un)", 4]])
  const grilled = { ...mixed, stationTasks: mixed.stationTasks.map(t => t.station === "Grill" ? { ...t, status: "ready" as const } : t) }
  assert.deepEqual(demand([grilled], ["Grill", "Fryer"]), [["Batata (g)", 100]])
})

test("packing joins only to gather stations or for its own items", () => {
  type Line = Pick<OrderLine, "stations" | "parts">
  const burger: Line = order.lines[0]
  const drink: Line = { stations: ["Drinks", "Packing"], parts: [{ name: "Lata", station: "Drinks", unit: "un", amount: 1 }] }
  const sweet: Line = { stations: ["Packing"], parts: [{ name: "Halls", station: "Packing", unit: "un", amount: 1 }] }
  assert.deepEqual(ticketStations([burger, burger]), ["Grill"])
  assert.deepEqual(ticketStations([burger, drink]), ["Grill", "Drinks", "Packing"])
  assert.deepEqual(ticketStations([sweet]), ["Packing"])
  assert.deepEqual(ticketStations([burger, sweet]), ["Grill", "Packing"])
  // A combo repeats its items at Embalagem. Only a choice shown nowhere else needs a ticket there.
  const names = (["Grill", "Packing"] as const).map(station =>
    ({ name: "X-tudo", station, unit: "un" as const, amount: 0, component: "x", instruction: "1× X-tudo" }))
  const combo: Line = { stations: ["Packing", "Grill"], parts: [...names, ...burger.parts!] }
  assert.deepEqual(ticketStations([combo]), ["Grill"])
  assert.deepEqual(ticketStations([{ ...combo, parts: [...combo.parts!,
    { name: "Com talher", station: "Packing", unit: "un", amount: 0, instruction: "Com talher" }] }]), ["Grill", "Packing"])
})

test("combo items keep their own changes at each station", () => {
  const part = (station: "Grill" | "Fryer", component: string | undefined, name: string, instruction = name) =>
    ({ station, name, amount: 0, unit: "un" as const, component, instruction })
  const line: OrderLine = { id: "c", name: "Combo", quantity: 1, stations: ["Grill", "Fryer", "Packing"], parts: [
    part("Grill", "x", "X-duplo", "1× X-duplo"), part("Grill", "x", "Sem maionese"),
    part("Grill", "h", "Hambúrguer", "1× Hambúrguer"), part("Grill", "h", "Sem maionese"),
    part("Fryer", "b", "Batata", "2× Batata"), part("Grill", undefined, "Molho: Barbecue")] }
  assert.deepEqual(itemBlocks(line, "Grill"), [
    { component: "x", name: "1× X-duplo", changes: ["Sem maionese"] },
    { component: "h", name: "1× Hambúrguer", changes: ["Sem maionese"] },
    { component: undefined, name: undefined, changes: ["Molho: Barbecue"] }])
  assert.deepEqual(itemBlocks(line, "Fryer"), [{ component: "b", name: "2× Batata", changes: [] }])
  assert.equal(itemBlocks(line, "Packing").length, 4)
})

const guarana = "Guaraná Antarctica 1,5 L"
const soda = "#refrigerante-guarana"
const flavors = { "1ª metade": "Calabresa", "2ª metade": "Atum" }
const seeded = (name: string) => ({ ...menuItems.find(i => i.name === name)!, id: name, availability: "active", minutes: null, prices: {} }) as MenuItem
/** The seeded pizza made at one station, with its soft drinks at another. */
function pizzaAt(oven: string, bar: string): MenuItem {
  const pizza = seeded("Pizza Média 30cm")
  const moved = { ...pizza, ...moveStation(pizza, pizza.parts, oven) }
  return { ...moved, groups: moved.groups.map(g => g.halves ? g : { ...g,
    options: g.options.map(o => ({ ...o, parts: o.parts.map(p => ({ ...p, station: bar })) })) }) }
}
const lineOf = (item: MenuItem, changes: Record<string, string>, items: MenuItem[] = []): OrderLine =>
  ({ id: "p", name: item.name, quantity: 1, changes, ...prepare(item, changes, false, items) })

test("a pizza's drink leads its ticket at any station, original or created", () => {
  for (const [oven, bar] of [["Pizza", "Drinks"], ["st-forno", "st-bar"], ["Pizza", "st-bar"], ["st-forno", "Drinks"], ["Drinks", "Pizza"]]) {
    const line = lineOf(pizzaAt(oven, bar), { ...flavors, [soda]: "2" })
    assert.deepEqual(pizzaSide(line, bar), { name: guarana, amount: 2, changes: [] }, oven + " " + bar)
    for (const station of [oven, "Packing", "Grill", undefined]) assert.equal(pizzaSide(line, station), undefined, String(station))
    // Accepted lines without the saved choices read the same.
    assert.ok(pizzaSide({ ...line, changes: undefined }, bar))
  }
  const together = lineOf(pizzaAt("st-forno", "st-forno"), { ...flavors, [soda]: "1" })
  assert.equal(pizzaSide(together, "st-forno"), undefined)
})

test("a pizza's drink keeps instructions that say more than its name", () => {
  const pizza = pizzaAt("st-forno", "st-bar")
  const cola: Option = { label: "Coca gelada", price: 0, parts: [
    { name: "Coca-Cola 2 L", amount: 1, unit: "un", station: "st-bar" }, { name: "Gelo", amount: 1, unit: "porção", station: "st-bar", removable: true }] }
  const item = { ...pizza, groups: pizza.groups.map(g => g.halves ? g : { label: g.label, options: [cola] }) }
  const choices = { ...flavors, Refrigerante: "Coca gelada" }
  assert.deepEqual(pizzaSide(lineOf(item, { ...choices, "-Gelo": "remove" }), "st-bar"),
    { name: "Coca-Cola 2 L", amount: 1, changes: ["Refrigerante: Coca gelada", "Sem gelo"] })
  assert.equal(pizzaSide(lineOf(item, choices), "st-bar"), undefined, "two things to serve need the full ticket")
})

test("ingredients another station prepares for a pizza keep the full ticket", () => {
  const pizza = pizzaAt("Pizza", "Drinks")
  const egg = { name: "Ovo", amount: 1, unit: "un" as const, station: "Grill" }
  const extra = { ...pizza, extras: [{ label: "Ovo", price: 5, parts: [egg] }] }
  const line = lineOf(extra, { ...flavors, "+Ovo": "1ª metade" })
  assert.equal(pizzaSide(line, "Grill"), undefined)
  assert.deepEqual(itemBlocks(line, "Grill")[0].changes, ["+ Ovo · 1ª metade"])
  // A second pizza station that makes one of the halves.
  const second = { ...pizza, groups: pizza.groups.map(g => !g.halves ? g : { ...g,
    options: g.options.map(o => o.label === "Atum" ? { ...o, parts: [{ ...egg, station: "st-forno" }] } : o) }) }
  const shared = lineOf(second, { ...flavors, [soda]: "1" })
  assert.equal(pizzaSide(shared, "st-forno"), undefined)
  assert.deepEqual(itemBlocks(shared, "st-forno")[0].changes, ["2ª metade: Atum"])
  assert.ok(pizzaSide(shared, "Drinks"))
})

test("a pizza in a combo keeps its item block at the drinks station", () => {
  const pizza = pizzaAt("st-forno", "st-bar")
  const combo = { ...seeded("Halls"), id: "combo", name: "Combo família", station: "Packing", parts: [], groups: [], components: [{ productId: pizza.id, quantity: 1 }] }
  const line = lineOf(combo, Object.fromEntries(Object.entries({ ...flavors, [soda]: "1" })
    .map(([key, value]) => ["@" + pizza.id + ":" + key, value])), [pizza])
  assert.equal(pizzaSide(line, "st-bar"), undefined)
  assert.deepEqual(itemBlocks(line, "st-bar"), [{ component: pizza.id, name: "1× " + pizza.name, changes: ["Refrigerante: 1× " + guarana] }])
})
