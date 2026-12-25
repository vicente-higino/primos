import assert from "node:assert/strict"
import test from "node:test"
import { canCollect, deliveryIssue, type Delivery, type DeliveryInput } from "../src/delivery.ts"

const draft: DeliveryInput = {
  address: "Rua de teste, 1", phone: "(21) 99999-9999", reference: "",
  fee: "5,75", collection: "cash", tendered: "26,75", minutes: 45,
}

test("delivery validation includes the fee when checking requested change", () => {
  assert.equal(deliveryIssue(draft, 21), "")
  assert.equal(deliveryIssue({ ...draft, tendered: "" }, 21), "")
  for (const invalid of [{ fee: "5,755" }, { fee: "-1" }, { tendered: "26.74" }, { phone: "" },
    { address: " " }, { minutes: 0 }, { minutes: 1.2 }, { minutes: 1441 }]) {
    assert.ok(deliveryIssue({ ...draft, ...invalid }, 21))
  }
})

test("cashier collects prepaid orders before dispatch and courier payments only after delivery", () => {
  const delivery: Delivery = { ...draft, state: "dispatched", version: 2, arrival: "", events: [],
    courierId: 1, fee: 5.75, tendered: 50 }
  assert.ok(canCollect())
  assert.ok(canCollect({ ...delivery, collection: "prepaid", state: "waiting" }))
  for (const collection of ["cash", "pix", "card"] as const) {
    assert.equal(canCollect({ ...delivery, collection }), false)
    assert.equal(canCollect({ ...delivery, collection, state: "returned" }), false)
    assert.ok(canCollect({ ...delivery, collection, state: "delivered" }))
  }
})

test("open deliveries list the dispatcher's next action first", async () => {
  const { byNextStep, nextStep, departedAt } = await import("../src/delivery.ts")
  const job = (state: Delivery["state"], status: string, arrival: string, extra: object = {}) =>
    ({ status, paid: false, delivery: { state, collection: "cash" as const, arrival, events: [] }, ...extra })
  const list = [
    job("dispatched", "ready", "2026-12-20T10:00:00Z"),
    job("waiting", "preparing", "2026-12-20T09:00:00Z"),
    job("assigned", "ready", "2026-12-20T11:00:00Z"),
    job("failed", "ready", "2026-12-20T11:00:00Z"),
    job("waiting", "ready", "2026-12-20T12:00:00Z"),
    job("returned", "ready", "2026-12-20T11:30:00Z"),
    job("delivered", "ready", "2026-12-20T08:00:00Z"),
  ]
  assert.deepEqual(list.sort(byNextStep).map(o => o.delivery.state + "/" + o.status),
    ["returned/ready", "waiting/ready", "assigned/ready", "failed/ready", "waiting/preparing", "dispatched/ready", "delivered/ready"])
  const prepaid = job("assigned", "ready", "2026-12-20T11:00:00Z")
  prepaid.delivery = { ...prepaid.delivery, collection: "prepaid" as never }
  assert.equal(nextStep(prepaid), 3)
  assert.equal(nextStep({ ...prepaid, paid: true }), 1)
  const event = (state: Delivery["state"], createdAt: string) => ({ id: 1, state, courierId: 1, actor: "", reason: null, createdAt })
  assert.equal(departedAt({ events: [event("dispatched", "a"), event("failed", "b"), event("dispatched", "c")] }), "c")
  assert.equal(departedAt({ events: [] }), undefined)
})

test("open deliveries are grouped by stage, and couriers show what they already have", async () => {
  const { stageOf, stages, courierLoad } = await import("../src/delivery.ts")
  const job = (state: Delivery["state"], status = "ready", extra: object = {}) =>
    ({ status, paid: false, delivery: { state, courierId: 1, collection: "cash" as "cash" | "prepaid", arrival: "", events: [], ...extra } })
  assert.deepEqual([job("waiting"), job("returned"), job("assigned"), job("failed"), job("assigned", "ready", { collection: "prepaid" }),
    job("assigned", "preparing"), job("waiting", "new"), job("dispatched"), job("delivered")].map(stageOf),
    ["assign", "assign", "leave", "failed", "payment", "kitchen", "kitchen", "road", "settle"])
  assert.equal(stageOf({ ...job("assigned", "ready", { collection: "prepaid" }), paid: true }), "leave")
  assert.equal(new Set(stages.map(([id]) => id)).size, 7)
  assert.equal(courierLoad([job("dispatched"), job("failed"), job("assigned"), job("dispatched", "ready", { courierId: 2 })], 1), "2 em rota")
  assert.equal(courierLoad([job("assigned"), job("assigned", "preparing")], 1), "2 para sair")
  // Delivered and closed work, or work of someone else, does not keep a courier busy.
  assert.equal(courierLoad([job("delivered"), job("dispatched", "completed"), job("dispatched", "ready", { courierId: 2 })], 1), "livre")
})

test("courier settlement lists only that courier's delivered, unpaid collections", async () => {
  const { courierSettlement } = await import("../src/delivery.ts")
  const o = (id: string, courierId: number, state: Delivery["state"], extra: object = {}, collection = "cash") =>
    ({ id, status: "ready", paid: false, delivery: { courierId, state, collection: collection as "cash", arrival: "2026-12-20T1" + id + ":00:00Z" }, ...extra })
  const list = [o("3", 1, "delivered"), o("1", 1, "delivered", {}, "pix"), o("2", 2, "delivered"), o("4", 1, "dispatched"),
    o("5", 1, "delivered", { paid: true }), o("6", 1, "delivered", {}, "prepaid"), o("7", 1, "delivered", { canceled: true }),
    o("8", 1, "delivered", { status: "completed" })]
  assert.deepEqual(courierSettlement(list, 1).map(x => x.id), ["1", "3"])
})
