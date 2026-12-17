import assert from "node:assert/strict"
import test from "node:test"
import { audit, manager, setup, sale, checkout, isolated } from "./operations.ts"
import { db } from "../server/db.ts"
import { correctOrder, changeOrder, saveOrder, stationQueue } from "../server/orders.ts"
import { drawer, recordCash } from "../server/cash.ts"

test("corrections serialize, preserve receipts and block stale work", { skip: !isolated }, async () => {
  try {
    await setup()
    const input = await sale(2)
    const { id: orderId, total } = await saveOrder(input, audit, false)
    const body = { orderId, action: "edit", revision: 0, paymentId: null, status: "new", deliveryVersion: null, reason: "Duplicado" }
    const edit = await sale()
    const results = await Promise.allSettled([1,2].map(() => correctOrder(body, audit, false, edit)))
    assert.equal(results.filter(r => r.status === "fulfilled").length, 1)
    assert.ok("error" in await changeOrder(orderId, { station: "Grill", status: "preparing" }, audit))
    assert.equal((await db.order.findUniqueOrThrow({ where: { id: orderId } })).total.toNumber(), total / 2)
    await recordCash({ action: "pay", shiftId: 1, method: "cash", tendered: "100", orderId, revision: 1 }, manager, audit.deviceId)
    const cancel = { ...body, revision: 1, action: "cancel", paymentId: 1, shiftId: 1, confirmed: true }
    await assert.rejects(correctOrder(cancel, audit, false))
    await correctOrder(cancel, audit, true)
    await assert.rejects(correctOrder(cancel, audit, true))
    assert.equal((await drawer(manager))?.expected, 100)
    assert.equal((await stationQueue("Grill")).some(o => o.id === orderId), false)
    assert.equal((await db.payment.findFirstOrThrow()).reversedAt, null)
    await assert.rejects(recordCash({ action: "reverse", shiftId: 1, paymentId: 1, completed: false, reason: "Teste", correctionCount: 1 }, manager, "test"))
    const completed = await checkout()
    await recordCash({ action: "close", shiftId: 1, counted: "100", paymentCount: 2, correctionCount: 1 }, manager, "test")
    await recordCash({ action: "open", opening: "0" }, manager, "test")
    const refund = { ...body, action: "refund", orderId: completed.id, status: "completed", amount: "1,50", paymentId: 2, shiftId: 2, confirmed: true }
    await correctOrder(refund, audit, true)
    assert.equal((await drawer(manager))?.totals.pix, -1.5)
    await assert.rejects(correctOrder({ ...refund, revision: 1, amount: String(completed.total) }, audit, true))
  } finally { await db.$disconnect() }
})
