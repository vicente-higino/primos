import test from "node:test"
import assert from "node:assert/strict"
import { customerName, detailsIssue, orderTitle } from "../src/orderDetails.ts"

test("an order may have no name, but not one that is too long", () => {
  const details = { customer: "", phone: "", method: null }
  const plan = {} as Parameters<typeof detailsIssue>[3]
  assert.equal(detailsIssue(details, null, 10, plan), "")
  assert.equal(detailsIssue({ ...details, customer: "a".repeat(161) }, null, 10, plan), "Confira o nome ou identificação.")
})

test("the old default names are not shown", () => {
  assert.equal(customerName("Mesa sem identificação"), "")
  assert.equal(customerName("Cliente"), "")
  assert.equal(customerName("Mesa 4"), "Mesa 4")
  assert.equal(orderTitle({ number: "12", customer: "" }), "#12")
  assert.equal(orderTitle({ number: "12", customer: "Ana" }), "#12 · Ana")
})
