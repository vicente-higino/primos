import test from "node:test"
import assert from "node:assert/strict"
import { kitchenQueue } from "../src/kitchen.ts"
import { demand } from "../src/recipes.ts"
import { timeUntil } from "../src/ticketLabels.ts"
import type { RestaurantOrder } from "../src/domain.ts"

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

test("finished prep unlocks packing without double counting ingredients", () => {
  const packedNext: RestaurantOrder = { ...order, status: "preparing",
    stationTasks: [{ station: "Packing", status: "pending" }, { station: "Grill", status: "ready" }] }
  assert.equal(kitchenQueue([packedNext])[0].blocked, false)
  assert.deepEqual(demand([order, packedNext]), [["Hambúrguer (un)", 4]])
  assert.deepEqual(demand([packedNext], "Grill"), [])
  assert.deepEqual(demand([packedNext], "Packing"), demand([order]))
  assert.deepEqual(demand([{ ...order, status: "ready" }]), [])
})
