import assert from "node:assert/strict"
import test from "node:test"
import { db } from "../server/db.ts"
import { changeOrder, correctOrder, listOrders, saveOrder, stationQueue } from "../server/orders.ts"
import { drawer, recordCash } from "../server/cash.ts"
import { dailySales } from "../server/manager.ts"
import { currentMenu, publish } from "../server/menu.ts"
import { dispatch, manageCourier } from "../server/delivery.ts"
import { amountDue } from "../src/cash.ts"
import { audit, isolated, manager, sale, setup } from "./operations.ts"

test("paid additions reopen only outstanding work and collect each difference once", { skip: !isolated }, async () => {
  try {
    await setup()
    const original = await saveOrder(await sale(), audit, false)
    const { id: orderId, total: unit } = original
    const get = async () => (await listOrders()).find(o => o.id === orderId)!
    const pay = (revision: number, method: string, due: number, tendered?: string) =>
      recordCash({ action: "pay", orderId, revision, method, expectedDueCents: Math.round(due * 100), tendered, shiftId: 1 }, manager, audit.deviceId)
    async function prepare(revision: number) {
      for (const { station } of original.stationTasks) {
        const ticket = (await stationQueue(station)).find(o => o.id === orderId)!
        assert.deepEqual(ticket.lines.map(l => l.quantity), [1])
        assert.equal(ticket.receipt, undefined)
        for (const status of ["preparing", "ready"] as const)
          assert.ok("order" in await changeOrder(orderId, { station, status }, audit, revision))
      }
    }
    async function edit(quantity: number) {
      const row = await get()
      await correctOrder({ orderId, revision: row.revision, action: "edit", reason: "Mais um",
        status: row.status, deliveryVersion: null, paymentId: row.receipt!.id,
        paymentIds: row.receipt!.parts?.map(p => p.id) }, audit, true, await sale(quantity))
    }
    await pay(0, "pix", unit)
    await prepare(0)
    const initial = await db.payment.findFirstOrThrow({ where: { orderId } })
    await edit(2)
    const revised = await get()
    assert.equal(revised.paid, false)
    assert.equal(revised.status, "preparing")
    assert.equal(amountDue(revised), unit)
    assert.equal(revised.receipt!.id, initial.id)
    assert.deepEqual(revised.stationTasks.map(t => t.station), ["Grill"])
    await prepare(1)
    assert.ok("error" in await changeOrder(orderId, { status: "completed" }, audit, 1))
    await assert.rejects(pay(1, "credit", unit * 2))
    await assert.rejects(pay(1, "cash", unit, "0,01"))
    const race = await Promise.allSettled([pay(1, "cash", unit, "100"), pay(1, "cash", unit, "100")])
    assert.equal(race.filter(r => r.status === "fulfilled").length, 1)
    assert.deepEqual(await db.payment.findUnique({ where: { id: initial.id } }), initial)
    assert.equal((await get()).paid, true)
    assert.equal((await drawer(manager))!.expected, 100 + unit)
    await edit(3)
    await pay(2, "credit", unit)
    await prepare(2)
    assert.ok("order" in await changeOrder(orderId, { status: "completed" }, audit, 2))
    const done = await get()
    assert.equal(done.receipt!.parts!.length, 3)
    assert.equal(done.receipt!.remaining, unit * 3)
    assert.equal((await dailySales()).total, unit * 3)
    const refund = { orderId, revision: 2, action: "refund", status: "completed", reason: "Devolução",
      deliveryVersion: null, paymentId: done.receipt!.id, shiftId: 1, confirmed: true, amount: (unit + 1).toFixed(2) }
    await assert.rejects(correctOrder(refund, audit, true))
    await correctOrder({ ...refund, paymentIds: done.receipt!.parts!.map(p => p.id) }, audit, true)
    assert.deepEqual((await drawer(manager))!.totals, { credit: 0, debit: 0, cash: unit - 1, pix: unit })
    assert.equal((await dailySales()).total, unit * 2 - 1)
    assert.equal((await get()).receipt!.remaining, unit * 2 - 1)

    // A separate sale spans shifts and a menu publication. Only the new drink
    // gets its current price. No original burger on either kitchen screen.
    const second = await saveOrder(await sale(), audit, false)
    const secondId = second.id
    const secondOrder = async () => (await listOrders()).find(o => o.id === secondId)!
    await recordCash({ action: "pay", shiftId: 1, method: "pix", orderId: secondId }, manager, audit.deviceId)
    for (const { station } of second.stationTasks)
      for (const status of ["preparing", "ready"] as const)
        assert.ok("order" in await changeOrder(secondId, { station, status }, audit))
    const shift = (await drawer(manager))!
    await recordCash({ action: "close", shiftId: 1, counted: String(shift.expected),
      paymentCount: shift.receipts.length, correctionCount: shift.correctionCount }, manager, audit.deviceId)
    await recordCash({ action: "open", opening: "0" }, manager, audit.deviceId)
    const menu = await currentMenu()
    const burger = menu.items.find(i => i.id === second.lines[0].productId)!
    await publish({ version: menu.version, product: { ...burger, base: burger.base + 5 } }, audit.deviceId)
    const drink = menu.items.find(i => i.station === "Drinks" && !i.groups.length)!
    const input = await sale()
    const extra = drink.prices.Counter ?? drink.base
    const correction = { action: "edit", orderId: secondId, revision: 0, status: "ready", deliveryVersion: null,
      reason: "Bebida", paymentId: (await secondOrder()).receipt!.id }
    await correctOrder(correction, audit, true, { ...input, total: second.total + extra,
      lines: [...input.lines, { id: "drink", name: drink.name, productId: drink.id, stations: ["Drinks"], quantity: 1 }] })
    assert.equal(amountDue(await secondOrder()), extra)
    assert.ok(!(await stationQueue("Grill")).some(o => o.id === secondId))
    for (const station of ["Drinks", "Packing"] as const) {
      const ticket = (await stationQueue(station)).find(o => o.id === secondId)!
      // Embalagem now gathers two stations, so it also checks the burger the grill had packed alone.
      assert.deepEqual(ticket.lines.map(l => l.name), station === "Packing" ? [second.lines[0].name, drink.name] : [drink.name])
    }
    const collect = { action: "pay", shiftId: 2, method: "credit", orderId: secondId, revision: 1, expectedDueCents: Math.round(extra * 100) }
    await recordCash(collect, manager, audit.deviceId)
    const supplemental = (await secondOrder()).receipt!
    assert.equal((await drawer(manager))!.totals.credit, extra)
    await recordCash({ action: "reverse", paymentId: supplemental.id, shiftId: 2, completed: false,
      correctionCount: 0, reason: "Corrigir cartão" }, manager, audit.deviceId)
    assert.equal(amountDue(await secondOrder()), extra)
    assert.equal((await secondOrder()).receipt!.id, correction.paymentId)
    await recordCash({ ...collect, method: "pix" }, manager, audit.deviceId)

    // A prepaid delivery must not leave until the supplement is covered.
    const delivery = await saveOrder({ ...await sale(), orderType: "Delivery", delivery: {
      phone: "21977770001", address: "Rua Fictícia, 10", reference: "", fee: "5", minutes: 30,
      collection: "prepaid", tendered: "" } }, audit, false)
    const id = delivery.id
    await recordCash({ action: "pay", shiftId: 2, method: "pix", orderId: id }, manager, audit.deviceId)
    const originalDelivery = (await listOrders()).find(o => o.id === id)!
    const doubled = await sale(2)
    await correctOrder({ action: "edit", orderId: id, revision: 0, status: "new", reason: "Mais um",
      paymentId: originalDelivery.receipt!.id, deliveryVersion: originalDelivery.delivery!.version }, audit, true,
      { ...doubled, total: doubled.total + 5 })
    for (const { station } of delivery.stationTasks)
      for (const status of ["preparing", "ready"] as const)
        assert.ok("order" in await changeOrder(id, { station, status }, audit, 1))
    await manageCourier({ action: "add", name: "Teste" }, audit)
    const courier = await db.courier.findFirstOrThrow({ where: { name: "Teste" } })
    const step = async (action: string) => dispatch({ orderId: id, action, courierId: courier.id,
      version: (await db.delivery.findUniqueOrThrow({ where: { orderId: id } })).version }, audit)
    await step("assign")
    await assert.rejects(step("depart"), /pagamento/)
    await recordCash({ action: "pay", shiftId: 2, method: "credit", orderId: id, revision: 1,
      expectedDueCents: Math.round(doubled.total * 50) }, manager, audit.deviceId)
    await step("depart")
  } finally { await db.$disconnect() }
})
