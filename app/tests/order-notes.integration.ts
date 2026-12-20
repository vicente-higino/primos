import assert from "node:assert/strict"
import test from "node:test"
import { audit, setup, sale, isolated } from "./operations.ts"
import { db } from "../server/db.ts"
import { correctOrder, listOrders, saveOrder, stationQueue } from "../server/orders.ts"

test("an order-wide note is saved, reaches the station tickets and changes with an edit", { skip: !isolated }, async () => {
  try {
    await setup()
    const input = await sale()
    const station = input.lines[0].stations[0]
    const saved = await saveOrder({ ...input, notes: "  Tudo sem sal  " }, audit, false)
    assert.equal(saved.notes, "Tudo sem sal")
    assert.equal((await stationQueue(station)).find(o => o.id === saved.id)?.notes, "Tudo sem sal")
    const body = { orderId: saved.id, action: "edit", revision: 0, paymentId: null, status: "new", deliveryVersion: null, reason: "Cliente pediu", total: saved.total }
    const details = { customer: "Teste", phone: "", method: null }
    // A client that sends no note keeps the saved one.
    await correctOrder({ ...body, details }, audit, false)
    assert.equal((await listOrders()).find(o => o.id === saved.id)?.notes, "Tudo sem sal")
    await correctOrder({ ...body, revision: 1, details: { ...details, notes: "Entregar no balcão 2" } }, audit, false)
    assert.equal((await listOrders()).find(o => o.id === saved.id)?.notes, "Entregar no balcão 2")
    await correctOrder({ ...body, revision: 2, details: { ...details, notes: "   " } }, audit, false)
    assert.equal((await db.order.findUniqueOrThrow({ where: { id: saved.id } })).notes, null)
    assert.equal("notes" in (await listOrders()).find(o => o.id === saved.id)!, false)
    // Orders without a note store none.
    const plain = await saveOrder(await sale(), audit, false)
    assert.equal((await db.order.findUniqueOrThrow({ where: { id: plain.id } })).notes, null)
  } finally { await db.$disconnect() }
})
