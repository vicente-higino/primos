import assert from "node:assert/strict"
import test from "node:test"
import { audit, isolated, setup, sale } from "./operations.ts"
import { db } from "../server/db.ts"
import { saveOrder, correctOrder, changeOrder } from "../server/orders.ts"
import { changeInventory, inventory } from "../server/inventory.ts"

// Cancelling a prepared order can return chosen units to stock, never more than the order consumed.
// Run against a fresh, migrated verify_ database with PRIMOS_TEST=1.
test("per-item stock returns on cancelling a prepared order", { skip: !isolated }, async () => {
  try {
    await setup()
    await changeInventory({ version: (await inventory()).version, action: "opening", name: "Hambúrguer", unit: "un", quantity: "25", minimum: "0", cost: "3" }, audit)
    const item = async () => (await inventory()).items.find(i => i.name === "Hambúrguer")!
    const cancel = (order: { id: string }, status: string, revision: number, returns?: { lineId: string; quantity: number }[]) =>
      correctOrder({ orderId: order.id, action: "cancel", status, reason: "Cliente desistiu", paymentId: null, deliveryVersion: null, revision, returns }, audit, true)
    async function prepare(id: string) {
      const order = await db.order.findUniqueOrThrow({ where: { id }, include: { stationTasks: true } })
      for (const { station } of order.stationTasks) for (const status of ["preparing", "ready"] as const)
        assert.ok("order" in await changeOrder(id, { station, status }, audit))
    }

    // Two units prepared: both burgers are consumed.
    // Demo orders from setup() already hold reservations; compare against them.
    const start = (await item()).onHand
    const held = (await item()).reserved
    const order = await saveOrder(await sale(2), audit, false)
    await prepare(order.id)
    const perUnit = start - (await item()).onHand
    assert.ok(perUnit > 0, "the sale recipe uses hamburger")
    assert.equal((await item()).reserved, held)

    // Quantities above the line, including split across entries, are refused without side effects.
    const line = order.lines[0].id
    await assert.rejects(cancel(order, "ready", 0, [{ lineId: line, quantity: 3 }]), /quantidades devolvidas/)
    await assert.rejects(cancel(order, "ready", 0, [{ lineId: line, quantity: 2 }, { lineId: line, quantity: 1 }]), /quantidades devolvidas/)
    await assert.rejects(cancel(order, "ready", 0, [{ lineId: "outra-linha", quantity: 1 }]), /quantidades devolvidas/)
    assert.equal((await db.order.findUniqueOrThrow({ where: { id: order.id } })).canceledAt, null)

    // Return one of two units: half of the consumption comes back, the rest stays consumed.
    await cancel(order, "ready", 0, [{ lineId: line, quantity: 1 }])
    assert.equal((await item()).onHand, start - perUnit / 2)
    const returned = await db.stockMovement.findMany({ where: { orderId: order.id, kind: "return" } })
    assert.equal(returned.length, 1)
    assert.equal(returned[0].delta.toNumber(), perUnit / 2)
    assert.match(returned[0].reason, /Devolvido no cancelamento · Cliente desistiu/)

    // Before preparation nothing was consumed, so a return choice adds nothing; the reservation is released as before.
    const before = (await item()).onHand
    const fresh = await saveOrder(await sale(), audit, false)
    await cancel(fresh, "new", 0, [{ lineId: fresh.lines[0].id, quantity: 1 }])
    assert.equal((await item()).onHand, before)
    assert.equal((await item()).reserved, held)
    assert.equal(await db.stockMovement.count({ where: { orderId: fresh.id, kind: "return" } }), 0)
  } finally {
    await db.$disconnect()
  }
})
