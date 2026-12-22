import assert from "node:assert/strict"
import test from "node:test"
import { audit, isolated, sale, setup } from "./operations.ts"
import { db } from "../server/db.ts"
import { changeInventory, inventory } from "../server/inventory.ts"
import { stockForecast } from "../server/forecast.ts"
import { changeOrder, correctOrder, saveOrder, serviceDay } from "../server/orders.ts"
import { addDays, historyDays } from "../src/forecast.ts"
import { serviceDate } from "../src/orderQueue.ts"

test("the forecast reads the real ledger and changes nothing", { skip: !isolated }, async () => {
  try {
    await setup()
    // Fixture orders would count as service days of their own.
    await db.order.updateMany({ data: { createdAt: new Date("2025-01-01T15:00:00Z") } })
    const command = async (body: Record<string, unknown>) => changeInventory({ version: (await inventory()).version, ...body }, audit)
    await command({ action: "opening", name: "Hambúrguer", unit: "un", quantity: "500", minimum: "2", cost: "3" })
    const id = (await inventory()).items[0].id
    const today = serviceDate(Date.now())
    const at = async (n: number, hours: number) => new Date((await serviceDay(undefined, addDays(today, -n))).start.getTime() + hours * 3_600_000)
    const only = async () => (await stockForecast()).items.find(i => i.id === id)!
    const moveTo = async (orderId: string, when: Date, kinds?: string[]) => {
      if (!kinds) await db.order.update({ where: { id: orderId }, data: { createdAt: when } })
      await db.stockMovement.updateMany({ where: { orderId, kind: kinds && { in: kinds } }, data: { createdAt: when } })
    }
    const prepare = async (extra = 0, quantity = 1) => {
      const input = await sale(quantity)
      if (extra) input.lines[0].changes = { "+Carne": String(extra) }
      const order = await saveOrder(input, audit, false)
      for (const { station } of order.stationTasks) for (const status of ["preparing", "ready"] as const)
        assert.ok("order" in await changeOrder(order.id, { station, status }, audit))
      return order
    }
    const cancel = (orderId: string, status: string, returns?: { lineId: string; quantity: number }[]) =>
      correctOrder({ orderId, action: "cancel", status, reason: "Teste", paymentId: null, deliveryVersion: null, revision: 0, returns }, audit, true)

    assert.equal((await only()).state, "insufficient")
    await db.stockMovement.updateMany({ where: { ingredientId: id }, data: { createdAt: await at(20, 10) } })
    // Ten evenings, each with a plain burger and one with an extra patty. The last order comes in after midnight.
    for (let day = 10; day >= 1; day--) {
      await moveTo((await prepare()).id, await at(day, 14))
      await moveTo((await prepare(1)).id, await at(day, 20))
    }
    const patties = (await db.stockMovement.aggregate({ where: { kind: "consume" }, _sum: { delta: true } }))._sum.delta!.negated().toNumber()
    let result = await only()
    assert.equal(result.state, "estimated")
    assert.equal(result.history.days, 10)
    assert.equal(result.history.used, patties)
    assert.equal(result.projection!.rate.typical, patties / 10)
    const perDay = patties / 10

    // Canceled before preparation: released, never consumed.
    const early = await saveOrder(await sale(), audit, false)
    const held = (await only()).reserved
    await cancel(early.id, "new")
    assert.equal((await only()).reserved, held - 1)
    assert.equal((await only()).history.used, patties)

    // Prepared five days ago and canceled now, with the item back in stock: that day loses the use, today gains nothing.
    const late = await prepare()
    await moveTo(late.id, await at(5, 15))
    assert.equal((await only()).history.used, patties + 1)
    await cancel(late.id, "ready", [{ lineId: late.lines[0].id, quantity: 1 }])
    result = await only()
    assert.equal(result.history.used, patties)
    assert.equal(result.projection!.rate.typical, perDay)
    // Canceled without returning: the food was made.
    const made = await prepare()
    await moveTo(made.id, await at(5, 15))
    await cancel(made.id, "ready")
    assert.equal((await only()).history.used, patties + 1)

    // Waste is use, a count is a doubt.
    await command({ action: "waste", id, quantity: "3", reason: "Queimou" })
    await db.stockMovement.updateMany({ where: { kind: "waste" }, data: { createdAt: await at(3, 12) } })
    assert.equal((await only()).history.lost, 3)
    const physical = (await inventory()).items[0].onHand
    await command({ action: "count", id, quantity: String(physical - 100), reason: "Inventário" })
    await db.stockMovement.updateMany({ where: { kind: "count" }, data: { createdAt: await at(2, 12) } })
    result = await only()
    assert.equal(result.state, "unreliable")
    assert.deepEqual(result.doubts, ["adjusted"])

    // Purchases still to arrive, and coverage, change suggestions only.
    await command({ action: "count", id, quantity: "12", reason: "Inventário" })
    await command({ action: "supplier", name: "Fornecedor", contact: "", active: true })
    const wanted = (await only()).purchase!.quantity
    await command({ action: "coverage", id, days: 30 })
    assert.equal((await only()).coverage, 30)
    assert.ok((await only()).purchase!.quantity > wanted)
    await command({ action: "coverage", id, days: null })
    await command({ action: "coverage", days: 3 })
    assert.equal((await only()).coverage, 3)
    await command({ action: "coverage", days: 7 })
    await command({ action: "purchase", id, supplierId: 1, quantity: "1000", total: "50", reference: "" })
    assert.equal((await only()).incoming, 1000)
    assert.equal((await only()).purchase, null)
    assert.equal(await db.managementEvent.count({ where: { action: "Cobertura de compra" } }), 4)

    // Use recorded before the window does not count.
    await db.stockMovement.updateMany({ where: { kind: "waste" }, data: { createdAt: await at(historyDays + 1, 12) } })
    assert.equal((await only()).history.lost, 0)

    // Merged names keep their history; the same name in another unit is a doubt; unmapped products are named.
    const old = await db.ingredient.create({ data: { name: "Hambúrguer antigo", key: "un:hamburguer antigo", unit: "un", onHand: 0, minimum: 0, unitCost: 0, archivedAt: new Date(), mergedIntoId: id } })
    await db.stockMovement.create({ data: { ingredientId: old.id, kind: "consume", delta: -4, reservedDelta: 0, before: 4, unitCost: 0, reason: "", deviceId: "test", createdAt: await at(4, 12) } })
    assert.equal((await only()).history.used, patties + 5)
    const view = await stockForecast()
    assert.ok(view.gaps.untracked.length > 5)
    assert.ok(!view.gaps.untracked.some(name => name.startsWith("Hambúrguer (")))

    const state = async () => JSON.stringify([await db.ingredient.findMany({ orderBy: { id: "asc" } }), await db.purchase.findMany(), await db.stockMovement.count(), await db.stockReservation.findMany(), await db.serviceState.findMany()])
    const before = await state()
    await stockForecast()
    assert.equal(await state(), before)
  } finally { await db.$disconnect() }
})
