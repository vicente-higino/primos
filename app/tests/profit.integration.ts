import assert from "node:assert/strict"
import test from "node:test"
import { randomUUID } from "node:crypto"
import { audit, isolated, manager, plain, sale, setup, filled } from "./operations.ts"
import { db } from "../server/db.ts"
import { changeOrder, correctOrder, saveOrder } from "../server/orders.ts"
import { recordCash } from "../server/cash.ts"
import { currentMenu, publish } from "../server/menu.ts"
import { changeInventory, inventory } from "../server/inventory.ts"
import { financeReport } from "../server/finance.ts"
import { productReport } from "../server/profit.ts"
import { peakReport } from "../server/peaks.ts"
import { averageTicket, grossContribution, netSales, ordersIn, slotSales, sumProducts } from "../src/analysis.ts"
import { prepare } from "../src/recipes.ts"

test("product contribution keeps sale prices and costs, and flags what it cannot know", { skip: !isolated }, async () => {
  try {
    await setup()
    const menu = await currentMenu()
    const burger = menu.items.find(i => i.station === "Grill" && plain(i))!
    const drink = menu.items.find(i => i.station === "Drinks" && !i.groups.length && !i.components?.length)!
    const recipe = prepare(burger, filled(burger)).parts
    const command = async (body: Record<string, unknown>) => changeInventory(body, audit)
    // Every burger ingredient costs R$ 0,01 per unit of measure. The drink is never opened in Estoque.
    const burgerIds = [...new Set(recipe.filter(p => p.amount).map(p => p.ingredientId!))]
    for (const id of burgerIds) await command({ action: "opening", id, quantity: "100000", minimum: "0", cost: "0.01" })
    const burgerCost = recipe.reduce((sum, p) => sum + p.amount, 0)
    const price = Math.round((burger.prices.Counter ?? burger.base) * 100)
    const drinkPrice = Math.round((drink.prices.Counter ?? drink.base) * 100)

    /** Moves one order's creation and receipts to a day of its own, so each case has its own report. */
    const date = async (orderId: string, day: string, time = "12:30:00") => {
      const at = new Date(`${day}T${time}-03:00`)
      await db.order.update({ where: { id: orderId }, data: { createdAt: at } })
      await db.payment.updateMany({ where: { orderId }, data: { paidAt: at } })
    }
    const pay = async (id: string, revision = 0) => recordCash({ action: "pay", shiftId: 1, method: "pix", orderId: id, revision }, manager, audit.deviceId)
    const cook = async (id: string, revision = 0) => {
      const tasks = await db.stationTask.findMany({ where: { orderId: id, active: true, status: { not: "ready" } }, include: { stationInfo: true }, orderBy: { stationInfo: { position: "asc" } } })
      for (const { station } of tasks) for (const status of ["preparing", "ready"] as const)
        assert.ok("order" in await changeOrder(id, { station, status }, audit, revision))
    }
    const finish = async (id: string, revision = 0) => assert.ok("order" in await changeOrder(id, { status: "completed" }, audit, revision))
    const correct = async (id: string, change: Record<string, unknown>, edit?: Awaited<ReturnType<typeof sale>>) => {
      const row = await db.order.findUniqueOrThrow({ where: { id }, include: { payments: { where: { reversedAt: null }, orderBy: { id: "desc" } } } })
      await correctOrder({ orderId: id, revision: row.revision, status: row.status, deliveryVersion: null, paymentId: row.payments[0]?.id ?? null,
        paymentIds: row.payments.map(p => p.id), shiftId: 1, confirmed: true, reason: "Teste", ...change }, audit, true, edit)
    }
    const withDrink = async () => {
      const input = await sale()
      return { ...input, total: input.total + drinkPrice / 100,
        lines: [...input.lines, { id: randomUUID(), name: drink.name, productId: drink.id, stations: ["Drinks"], quantity: 1, changes: {} }] }
    }
    const one = async (day: string) => {
      const report = await productReport(day, day)
      // Whatever the case, products, fees and unpriced orders add up to the money kept.
      assert.equal(sumProducts(report.products).gross - sumProducts(report.products).discounts - sumProducts(report.products).reversals
        + report.fees + report.unpriced.total, report.received - report.refunded, day)
      return { report, burger: report.products.find(p => p.id === burger.id), drink: report.products.find(p => p.id === drink.id) }
    }

    // 1. Packed and paid: the cost is the one recorded at packing.
    const first = await saveOrder(await sale(2), audit, false)
    await pay(first.id); await cook(first.id); await finish(first.id); await date(first.id, "2025-03-01")
    const recorded = (await one("2025-03-01")).burger!
    assert.deepEqual({ ...recorded, name: "" }, { id: burger.id, name: "", category: burger.category, packaging: 0, units: 2, canceled: 0, gross: price * 2, discounts: 0, reversals: 0,
      recorded: Math.round(burgerCost * 2), estimated: 0, estimatedUnits: 0, missingUnits: 0, approximateUnits: 0, commission: 0, unchargedUnits: 0 })

    // 2. Later ingredient and menu prices never rewrite that sale.
    for (const id of burgerIds) await command({ action: "configure", id, minimum: "0", cost: "0.02", reason: "Alta" })
    const old = await saveOrder(await sale(), audit, false)
    await pay(old.id); await cook(old.id)
    await publish({ version: menu.version, product: { ...burger, base: burger.base + 5 } }, audit.deviceId)
    assert.deepEqual((await one("2025-03-01")).burger, recorded)

    // 3. An addition after the price change keeps the old burger price; the new drink has no cost on record.
    const addition = await withDrink()
    await correct(old.id, { action: "edit" }, { ...addition, total: old.total + drinkPrice / 100 })
    await recordCash({ action: "pay", shiftId: 1, method: "credit", orderId: old.id, revision: 1, expectedDueCents: drinkPrice }, manager, audit.deviceId)
    await cook(old.id, 1); await finish(old.id, 1); await date(old.id, "2025-03-02")
    const added = await one("2025-03-02")
    assert.equal(added.burger!.gross + added.drink!.gross, price + drinkPrice)
    assert.equal(added.burger!.approximateUnits, 1)
    assert.equal(added.burger!.recorded, Math.round(burgerCost * 2))
    assert.deepEqual([added.drink!.recorded, added.drink!.estimated, added.drink!.missingUnits], [0, 0, 1])

    // 4. Paid but not packed: today's price, and labeled as an estimate.
    const waiting = await saveOrder(await sale(), audit, false)
    await pay(waiting.id); await date(waiting.id, "2025-03-03")
    const estimate = (await one("2025-03-03")).burger!
    assert.deepEqual([estimate.recorded, estimate.estimated, estimate.estimatedUnits, estimate.missingUnits], [0, Math.round(burgerCost * 2), 1, 0])
    assert.equal(estimate.gross, price + 500)

    // 5. A reversed receipt is no sale at all.
    const reversed = await saveOrder(await sale(), audit, false)
    await pay(reversed.id); await date(reversed.id, "2025-03-04")
    const receipt = await db.payment.findFirstOrThrow({ where: { orderId: reversed.id } })
    const corrections = await db.orderCorrection.count({ where: { shiftId: 1 } })
    await recordCash({ action: "reverse", shiftId: 1, paymentId: receipt.id, completed: false, reason: "Duplicado", correctionCount: corrections }, manager, audit.deviceId)
    const none = await one("2025-03-04")
    assert.deepEqual([none.report.orders, none.report.received, none.report.products.length], [0, 0, 0])

    // 6. Canceled after cooking: sales go back, the ingredients stay spent.
    const canceled = await saveOrder(await sale(), audit, false)
    await pay(canceled.id); await cook(canceled.id); await correct(canceled.id, { action: "cancel" }); await date(canceled.id, "2025-03-05")
    const lost = (await one("2025-03-05")).burger!
    assert.deepEqual([lost.units, lost.canceled, netSales(lost), lost.recorded], [0, 1, 0, Math.round(burgerCost * 2)])
    assert.equal(grossContribution(lost), -lost.recorded)
    // Canceled before cooking: nothing was used, so nothing is estimated or missing.
    const early = await saveOrder(await sale(), audit, false)
    await pay(early.id); await correct(early.id, { action: "cancel" }); await date(early.id, "2025-03-06")
    const unused = (await one("2025-03-06")).burger!
    assert.deepEqual([unused.recorded, unused.estimated, unused.missingUnits, unused.gross - unused.reversals], [0, 0, 0, 0])

    // 7. Edited down after payment: the removed units were never sold, and are not a reversal either.
    const reduced = await saveOrder(await sale(2), audit, false)
    await pay(reduced.id)
    await correct(reduced.id, { action: "edit" }, await sale(1)); await date(reduced.id, "2025-03-07")
    const kept = await one("2025-03-07")
    assert.deepEqual([kept.burger!.units, kept.burger!.gross, kept.burger!.reversals], [1, price + 500, 0])
    assert.equal(kept.report.refunded, price + 500)

    // 8. A partial refund on a delivery is shared by value, fee included, on the day of the sale.
    const delivery = await saveOrder({ ...await withDrink(), orderType: "Delivery", source: "Phone", customer: "Cliente Fictício",
      delivery: { phone: "(21) 97777-0003", address: "Rua Fictícia, 30", reference: "", fee: "5.00", minutes: 30, collection: "prepaid", tendered: "" } }, audit, false)
    await pay(delivery.id); await cook(delivery.id)
    await db.order.update({ where: { id: delivery.id }, data: { status: "completed" } })
    await correct(delivery.id, { action: "refund", amount: "3.00", deliveryVersion: 0 }); await date(delivery.id, "2025-03-08")
    const shared = await one("2025-03-08")
    assert.ok(shared.report.fees < 500 && shared.report.fees > 0)
    assert.equal(shared.burger!.reversals + shared.drink!.reversals + 500 - shared.report.fees, 300)
    assert.ok(shared.burger!.reversals > 0 && shared.drink!.reversals > 0)

    // 9. An iFood discount is the only one there is. iFood's own item prices win over the menu's.
    const market = await saveOrder({ ...await sale(), source: "iFood" }, audit, false)
    await db.order.update({ where: { id: market.id }, data: { total: 27 } })
    await db.marketplaceOrder.create({ data: { id: "m1", displayId: "1", state: "accepted", deadline: new Date(), orderId: market.id, details: {
      items: [{ name: burger.name, quantity: 1, unitCents: 3000, options: [] }], subtotalCents: 3000, serviceCents: 100,
      discounts: [{ cents: 400, sponsor: "Loja" }], totalCents: 2700 } } })
    await pay(market.id); await date(market.id, "2025-03-09")
    const discounted = await one("2025-03-09")
    assert.deepEqual([discounted.burger!.gross, discounted.burger!.discounts, discounted.report.fees, discounted.burger!.approximateUnits], [3000, 400, 100, 0])

    // 10. Orders older than product IDs are kept out of the products, never guessed.
    const legacy = await saveOrder(await withDrink(), audit, false)
    await db.orderLine.updateMany({ where: { orderId: legacy.id }, data: { productId: null } })
    await pay(legacy.id); await date(legacy.id, "2025-03-10")
    const unknown = await one("2025-03-10")
    assert.deepEqual([unknown.report.products.length, unknown.report.unpriced], [0, { orders: 1, total: Math.round(legacy.total * 100) }])

    // 11. A stock price of zero is no cost: it falls back to today's price and says so.
    const free = await saveOrder(await sale(), audit, false)
    await pay(free.id); await cook(free.id); await date(free.id, "2025-03-11")
    await db.stockMovement.updateMany({ where: { orderId: free.id }, data: { unitCost: 0 } })
    const zero = (await one("2025-03-11")).burger!
    assert.deepEqual([zero.recorded, zero.estimatedUnits], [0, 1])

    // Peaks: creation and payment are separate clocks. Paid the next local day, near midnight.
    const night = await saveOrder(await sale(), audit, false)
    await pay(night.id)
    await db.order.update({ where: { id: night.id }, data: { createdAt: new Date("2025-04-07T23:59:59.999-03:00") } })
    await db.payment.updateMany({ where: { orderId: night.id }, data: { paidAt: new Date("2025-04-08T00:00:00-03:00") } })
    const { current, previous } = await peakReport({ from: "2025-04-08", to: "2025-04-08" }, { from: "2025-04-07", to: "2025-04-07" }, {})
    assert.equal(ordersIn(current).orders, 0)
    assert.deepEqual(current.hours, [{ hour: 0, received: price + 500, refunds: 0, paid: 1 }])
    assert.deepEqual(previous!.orders, [{ weekday: 1, hour: 23, orders: 1, canceled: 0 }])
    assert.equal(previous!.total.paid, 0)
    assert.equal((await productReport("2025-04-07", "2025-04-07")).orders, 0)
    assert.equal((await productReport("2025-04-08", "2025-04-08")).orders, 1)

    // The whole month agrees with Financeiro's receipts. Refunds follow the receipt here and their own date there.
    const month = { from: "2025-03-01", to: "2025-03-31" }
    const peaks = (await peakReport(month, null, {})).current
    const { days } = await financeReport(month.from, month.to)
    assert.equal(peaks.total.received, days.reduce((sum, day) => sum + day.gross, 0))
    const products = await productReport(month.from, month.to)
    assert.equal(slotSales(peaks.total), products.received - products.refunded)
    assert.equal(peaks.hours.reduce((sum, slot) => sum + slot.received, 0), peaks.total.received)
    // Fully refunded orders leave the ticket. The split payment counts once.
    assert.equal(peaks.total.paid, products.orders - 2)
    assert.equal(averageTicket(peaks.total), slotSales(peaks.total) / peaks.total.paid)
    assert.equal(ordersIn(peaks).canceled, 2)
    const filtered = async (filter: { source?: string; type?: string }) => (await peakReport(month, null, filter)).current
    assert.equal(ordersIn(await filtered({ source: "iFood" })).orders, 1)
    assert.equal((await filtered({ source: "iFood" })).total.received, 2700)
    assert.equal(ordersIn(await filtered({ type: "Delivery" })).orders, 1)
    assert.equal((await filtered({ source: "Kiosk", type: "Delivery" })).total.received, 0)

    // Paid at iFood: an order, never a sale of the Caixa.
    const online = await saveOrder({ ...await sale(), source: "iFood" }, audit, false)
    await db.order.update({ where: { id: online.id }, data: { onlinePaid: true, createdAt: new Date("2025-05-02T12:00:00-03:00") } })
    const may = (await peakReport({ from: "2025-05-02", to: "2025-05-02" }, null, {})).current
    assert.deepEqual([ordersIn(may).orders, may.total.received, may.online.orders], [1, 0, 1])
    assert.deepEqual((await productReport("2025-05-02", "2025-05-02")).online, may.online)
  } finally { await db.$disconnect() }
})
