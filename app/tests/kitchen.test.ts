import test from "node:test"
import assert from "node:assert/strict"
import { itemBlocks, kitchenQueue, ticketStations } from "../src/kitchen.ts"
import { demand } from "../src/recipes.ts"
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
  assert.equal(timeUntil(urgent.promisedAt, Date.parse(urgent.promisedAt) + 1000), -1)
})

test("urgencyLevel returns the right level for time remaining", () => {
  const at = "2026-01-01T12:00Z"
  const t = Date.parse(at)
  const level = (clock: number) => urgencyLevel(timeUntil(at, clock))
  assert.equal(level(t - 5 * 60_000 - 1), null, "just outside 5 min")
  assert.equal(level(t - 5 * 60_000), "warning", "exactly 5 min")
  assert.equal(level(t - 5 * 60_000 + 1), "warning", "just inside 5 min")
  assert.equal(level(t), "warning", "exactly at deadline rounds to 0 min")
  assert.equal(level(t + 1), "late", "1 ms past deadline")
  assert.equal(level(t + 30 * 60_000), "late", "30 min late")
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
