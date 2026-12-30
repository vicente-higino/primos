import test from "node:test"
import assert from "node:assert/strict"
import { awaitsCounterHandoff, byUrgency, isLate, newestFirst } from "../src/orderQueue.ts"
import type { RestaurantOrder } from "../src/domain.ts"

const clock = Date.parse("2026-01-01T12:30Z")
const base: RestaurantOrder = {
  id: "base", number: "1", customer: "Ana", source: "Counter", orderType: "Pickup", total: 20,
  status: "preparing", createdAt: "2026-01-01T12:00Z", promisedAt: "2026-01-01T12:40Z", lines: [], stationTasks: [],
}
const order = (id: string, extra: Partial<RestaurantOrder>): RestaurantOrder => ({ ...base, id, ...extra })

test("ready orders come first, then late ones, then by deadline", () => {
  const queue = byUrgency([
    order("later", { promisedAt: "2026-01-01T12:50Z" }),
    order("ready", { status: "ready", promisedAt: "2026-01-01T12:20Z" }),
    order("soon", { status: "new", promisedAt: "2026-01-01T12:35Z" }),
    order("late", { promisedAt: "2026-01-01T12:25Z" }),
    order("very-late", { status: "new", promisedAt: "2026-01-01T12:10Z" }),
  ], clock)
  assert.deepEqual(queue.map(o => o.id), ["ready", "very-late", "late", "soon", "later"])
})

test("same deadline falls back to the oldest order", () => {
  const queue = byUrgency([order("young", { createdAt: "2026-01-01T12:10Z" }), order("old", {})], clock)
  assert.deepEqual(queue.map(o => o.id), ["old", "young"])
})

test("ready, completed and canceled orders are never late", () => {
  const due = "2026-01-01T12:00Z"
  assert.equal(isLate(order("a", { promisedAt: due }), clock), true)
  assert.equal(isLate(order("b", { promisedAt: due, status: "ready" }), clock), false)
  assert.equal(isLate(order("c", { promisedAt: due, status: "completed" }), clock), false)
  assert.equal(isLate(order("d", { promisedAt: due, canceled: true }), clock), false)
  assert.equal(isLate(order("e", { promisedAt: due, heldUntil: "2026-01-01T13:00Z" }), clock), false, "not in the kitchen yet")
})

test("only ready counter orders are handed off in Pedidos", () => {
  const delivery = { state: "waiting" } as RestaurantOrder["delivery"]
  assert.equal(awaitsCounterHandoff(order("a", { status: "ready" })), true)
  assert.equal(awaitsCounterHandoff(order("b", { status: "ready", delivery })), false)
  assert.equal(awaitsCounterHandoff(order("c", { status: "ready", canceled: true })), false)
  assert.equal(awaitsCounterHandoff(order("d", {})), false)
})

test("history shows the newest order first", () => {
  const list = newestFirst([order("old", {}), order("new", { createdAt: "2026-01-01T12:20Z" })])
  assert.deepEqual(list.map(o => o.id), ["new", "old"])
})

test("the service day turns at 05:00 in São Paulo", async () => {
  const { serviceDate } = await import("../src/orderQueue.ts")
  assert.equal(serviceDate(Date.parse("2026-12-20T07:59Z")), "2026-12-19")
  assert.equal(serviceDate(Date.parse("2026-12-20T08:00Z")), "2026-12-20")
  assert.equal(serviceDate(Date.parse("2026-12-20T08:00Z"), 1), "2026-12-19")
})

test("ready orders count their wait and the longest wait comes first", async () => {
  const { readyMinutes, readyWaitAlert } = await import("../src/orderQueue.ts")
  const ready = (id: string, readyAt: string) => order(id, { status: "ready", readyAt })
  assert.equal(readyMinutes(ready("a", "2026-01-01T12:18Z"), clock), 12)
  assert.ok(readyMinutes(ready("a", "2026-01-01T12:18Z"), clock)! >= readyWaitAlert)
  assert.equal(readyMinutes(order("b", { readyAt: "2026-01-01T12:18Z" }), clock), undefined)
  assert.equal(readyMinutes({ ...ready("d", "2026-01-01T12:18Z"), canceled: true }, clock), undefined)
  const queue = byUrgency([
    ready("recent", "2026-01-01T12:28Z"),
    order("late", { promisedAt: "2026-01-01T12:25Z" }),
    ready("waiting", "2026-01-01T12:15Z"),
    ready("unknown", ""),
  ], clock)
  assert.deepEqual(queue.map(o => o.id), ["waiting", "recent", "unknown", "late"])
})
