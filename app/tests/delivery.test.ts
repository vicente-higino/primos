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
