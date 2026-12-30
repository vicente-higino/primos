import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { audit, isolated } from "./operations.ts"
import { finance, lineOf } from "./financial-tools.ts"
import { db } from "../server/db.ts"
import { changeInventory } from "../server/inventory.ts"
import { currentMenu, publish } from "../server/menu.ts"
import { changeOrder, correctOrder, saveOrder } from "../server/orders.ts"
import { recordProduction } from "../server/production.ts"
import { financialDate } from "../src/finance.ts"
import { addDays } from "../src/payments.ts"
import { channelRows, grossContribution, ingredientCost, knownMargin, margin, netSales, scopedProducts, sumProducts, type ProductDetail, type ProductReport } from "../src/analysis.ts"
import type { MenuItem, Portion } from "../src/catalog.ts"
import { inChannel } from "../src/channelPrices.ts"
import type { NewRestaurantOrder, OrderSource, RestaurantOrder } from "../src/domain.ts"
import type { AttentionReport, PriceReport } from "../src/financial/profitability.ts"
import type { CmvReport, LossReport, MarginReport, ReportTable } from "../src/financial/reports.ts"
import type { OrderView } from "../src/financial/purchasing.ts"
import { packagingFor, prepare, takesPackaging, type Choices } from "../src/recipes.ts"
import { estimateCost, type CostItem } from "../src/stock.ts"

const today = financialDate(Date.now()), ago = (days: number) => addDays(today, -days)
const span = (from: string, to: string, compare = true) => { const days = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1; return `from=${from}&to=${to}` + (compare ? `&compareFrom=${addDays(from, -days)}&compareTo=${addDays(from, -1)}` : "") }

test("products, purchase prices, alerts, losses and files over a fictional restaurant", { skip: !isolated }, async t => {
  const f = await finance(), { get, call, boss, run } = f
  try {
    // ---- A small menu of its own, published over the seed: everything else is archived.
    for (const item of (await currentMenu()).items) await publish({ version: (await currentMenu()).version, product: { ...item, availability: "archived" } }, "test")
    const part = (name: string, amount: number, unit: Portion["unit"] = "un"): Portion => ({ name, amount, unit, station: "Grill" })
    const product = async (name: string, change: Partial<MenuItem>) => {
      const { version } = await currentMenu()
      await publish({ version, product: { id: undefined, name, category: "Lanches", station: "Grill", base: 0, parts: [], groups: [], extras: [], limit: 0, removable: [], prices: {}, availability: "active", minutes: null, ...change } }, "test")
      return (await currentMenu()).items.find(i => i.name === name && i.availability === "active")!
    }
    const box = part("Caixa T", 1)
    const xis = await product("Xis T", { base: 30, prices: { iFood: 36 }, parts: [part("Pão T", 1), part("Queijo T", 50, "g")], packaging: [box], limit: 3, removable: ["Queijo T"], extras: [{ label: "Bacon T", price: 4, prices: { iFood: 3 }, parts: [part("Bacon T", 1)] }] })
    const pizza = await product("Pizza T", { category: "Pizzas", parts: [part("Massa T", 400, "g")], packaging: [box], groups: [{ label: "Sabores", halves: true, defaultLabel: "Queijo", options: [{ label: "Queijo", price: 20, parts: [part("Queijo T", 150, "g")] }, { label: "Bacon", price: 25, parts: [part("Queijo T", 100, "g"), part("Bacon T", 2)] }] }] })
    const loss = await product("Barato T", { base: 2, parts: [part("Pão T", 1), part("Bacon T", 1)] })
    const blank = await product("Sem custo T", { base: 8, parts: [part("Misterioso T", 1)] })
    const combo = await product("Combo T", { category: "Combos", station: "Packing", base: 55, components: [{ productId: xis.id, quantity: 2 }] })
    const quiet = await product("Parado T", { base: 5, parts: [part("Pão T", 1)] })
    const ids = Object.fromEntries((await db.ingredient.findMany({ where: { name: { endsWith: " T" } } })).map(i => [i.name.slice(0, -2), i.id]))

    const stock = (body: Record<string, unknown>) => changeInventory({ requestId: randomUUID(), ...body }, audit)
    // Reais for one unit of measure. Farinha is only in the dough. The mysterious one is never opened in Estoque.
    await stock({ action: "opening", name: "Farinha T", unit: "g", quantity: "100000", minimum: "0", cost: "0.005" })
    ids.Farinha = (await db.ingredient.findFirstOrThrow({ where: { name: "Farinha T" } })).id
    for (const [name, cost, quantity] of [["Pão", "1", "1000"], ["Queijo", "0.032", "0"], ["Bacon", "3.2", "1000"], ["Caixa", "2", "1000"], ["Massa", "0.004", "100000"]]) await stock({ action: "opening", id: ids[name], quantity, minimum: "0", cost })
    await stock({ action: "recipe", id: ids.Massa, yield: "1600", parts: [{ id: ids.Farinha, quantity: "1000" }] })
    await db.stockMovement.updateMany({ data: { createdAt: new Date(ago(120) + "T12:00:00-03:00") } })

    // ---- Purchases. A supplier, a day and a price for a quantity in the ingredient's own unit.
    const supplier = async (name: string) => run("supplier", { items: [], fields: { name, legalName: "", document: "", contact: "", phone: "", whatsapp: "", email: "", address: "", termDays: [], leadDays: null, minimumCents: null, notes: "", active: true } })
    const [mercado, atacado] = [await supplier("Mercado T"), await supplier("Atacado T")]
    const buy = async (id: number, supplierId: number, day: string, packs: string, perPack: string, priceCents: number, deliveries: string[] = [packs]) => {
      const before = await db.stockMovement.aggregate({ _max: { id: true } }), order = await run("order", { state: "draft", supplierId, expectedOn: today, freightCents: 0, otherCents: 0, discountCents: 0, invoice: "", notes: "", termDays: [], lines: [{ ingredientId: id, categoryId: null, description: "", unit: "Pacote", packs, perPack, priceCents }] })
      await run("placeOrder", { id: order, version: 0, on: today })
      const { lines } = await get<OrderView>("orders/" + order)
      for (const quantity of deliveries) await run("receive", { orderId: order, receivedOn: today, invoice: "", note: "", lines: [{ lineId: lines[0].id, quantity: String(Number(quantity) * Number(perPack)), refused: "0", reason: "" }], bill: { mode: "none" } })
      await db.stockMovement.updateMany({ where: { id: { gt: before._max.id! } }, data: { createdAt: new Date(day + "T10:00:00-03:00") } })
      return (await db.purchase.findFirstOrThrow({ orderBy: { id: "desc" } })).id
    }
    // Mussarela: 10 kg for R$ 320, before the window, then 10 kg for R$ 390 in two deliveries.
    await buy(ids.Queijo, mercado, ago(40), "10", "1000", 32_000)

    // ---- Sales through the same commands the screens use, then moved to their own day.
    const sell = async (item: MenuItem, day: string, { quantity = 1, source = "Counter", type = "Pickup", choices = {}, pay = true, cook = true }: { quantity?: number; source?: OrderSource; type?: RestaurantOrder["orderType"]; choices?: Choices; pay?: boolean; cook?: boolean } = {}) => {
      const menu = await currentMenu(), price = prepare(inChannel(item, source), choices, false, menu.items.map(i => inChannel(i, source))).price, now = new Date().toISOString()
      const body: NewRestaurantOrder = { id: randomUUID(), menuVersion: menu.version, customer: "Cliente Fictício", orderType: type, createdAt: now, promisedAt: now, status: "new", source, total: price * quantity, lines: [{ id: randomUUID(), productId: item.id, name: item.name, quantity, stations: [item.station], changes: choices }],
        ...(type === "Delivery" ? { delivery: { phone: "(21) 97777-0003", address: "Rua Fictícia, 30", reference: "", fee: "5.00", minutes: 30, collection: "prepaid" as const, tendered: "" } } : {}) }
      const order = await saveOrder(body, audit, false)
      if (pay) assert.equal((await f.cash({ action: "pay", orderId: order.id, method: "pix", expectedDueCents: Math.round(order.total * 100) })).status, 200)
      if (cook) for (const { station } of (await db.stationTask.findMany({ where: { orderId: order.id, active: true }, include: { stationInfo: true }, orderBy: { stationInfo: { position: "asc" } } }))) for (const status of ["preparing", "ready"] as const) assert.ok("order" in await changeOrder(order.id, { station, status }, audit))
      const at = new Date(day + "T19:00:00-03:00")
      await db.order.update({ where: { id: order.id }, data: { createdAt: at } })
      await db.payment.updateMany({ where: { orderId: order.id }, data: { paidAt: at } })
      await db.stockMovement.updateMany({ where: { orderId: order.id }, data: { createdAt: at } })
      return order
    }
    // The 30 days before: cheese at 0.032.
    await sell(xis, ago(35), { quantity: 20, type: "Dine in" })
    const second = await buy(ids.Queijo, atacado, ago(20), "10", "1000", 39_000, ["4", "6"])
    const average = (await db.ingredient.findUniqueOrThrow({ where: { id: ids.Queijo } })).unitCost.toNumber()
    // 10,000 g less the 1,000 g sold, at 0.032, with 10,000 g at 0.039.
    assert.ok(Math.abs(average - (9000 * .032 + 10_000 * .039) / 19_000) < 1e-6)

    await sell(xis, ago(10), { quantity: 4, type: "Dine in" })
    await sell(xis, ago(9), { quantity: 6, type: "Delivery", source: "Phone" })
    await sell(xis, ago(8), { quantity: 5, source: "iFood", choices: { "+Bacon T": "1" } })
    await sell(xis, ago(7), { quantity: 1, choices: { "-Queijo T": "remove" } })
    await sell(pizza, ago(6), { quantity: 2, type: "Dine in", choices: { "1ª metade": "Queijo", "2ª metade": "Bacon" } })
    await sell(combo, ago(5), { quantity: 1 })
    await sell(loss, ago(4), { quantity: 10, type: "Dine in" })
    await sell(blank, ago(3), { quantity: 3, type: "Dine in" })
    const from = ago(29), period = span(from, today), row = (r: Pick<ProductReport, "products">, id: string) => r.products.find(p => p.id === id)!
    const near = (a: number, b: number, what = "") => assert.ok(Math.abs(a - b) <= 1, `${what} ${a} is not ${b}`)

    await t.test("packaging once for what leaves, none at the table, and the recorded cost of the day", async () => {
      const report = await get<ProductReport>("products?" + period), x = row(report, xis.id), cheese = average * 50 * 100
      assert.deepEqual([x.units, x.gross, x.packaging, x.category, x.missingUnits, x.estimatedUnits], [16, 4 * 3000 + 6 * 3000 + 5 * 3900 + 3000, 12 * 200, "Lanches", 0, 0])
      near(ingredientCost(x), 16 * 100 + 15 * cheese + 5 * 320 + 12 * 200, "cost")
      // Quantities are for each half: 150 g and 100 g of cheese, and two bacons, at a table.
      const p = row(report, pizza.id)
      assert.deepEqual([p.gross, p.packaging], [9000, 0])
      near(ingredientCost(p), 2 * (400 * .4 + 250 * average * 100 + 640))
      // The combo carries the boxes of its two burgers.
      const c = row(report, combo.id)
      assert.deepEqual([c.gross, c.packaging], [5500, 400])
      near(ingredientCost(c), 2 * (100 + cheese + 200))
      assert.ok(grossContribution(row(report, loss.id)) < 0)
      assert.deepEqual([row(report, blank.id).missingUnits, margin(row(report, blank.id))], [3, null])
      assert.deepEqual(report.unsold.map(i => i.name), [quiet.name])
      assert.equal(report.first[xis.id], ago(35))
      // Cheese went from 0.032 to the average, so the same burger costs more than before.
      const old = report.previous!.products.find(i => i.id === xis.id)!
      assert.deepEqual([old.units, old.packaging, ingredientCost(old)], [20, 0, 20 * (100 + 160)])
    })

    await t.test("channels, order types and the detail of a product add up to the report, and to the orders", async () => {
      const report = await get<ProductReport>("products?" + period), whole = sumProducts(report.products), channels = channelRows(report)
      for (const pick of [ingredientCost, netSales, grossContribution]) assert.equal(channels.reduce((sum, c) => sum + pick(c.amounts), 0), pick(whole))
      assert.equal(channels.reduce((sum, c) => sum + c.amounts.packaging, 0), whole.packaging)
      assert.equal(netSales(whole) + report.fees + report.unpriced.total, report.received - report.refunded)
      const ifood = scopedProducts(report, { source: "iFood" })
      assert.deepEqual(ifood.map(r => [r.id, r.units, netSales(r) / r.units]), [[xis.id, 5, 3900]], "the channel's own prices")
      const detail = await get<ProductDetail>(`product?id=${xis.id}&${period}`), x = row(report, xis.id)
      assert.deepEqual(detail.amounts, sumProducts([x]))
      assert.equal(detail.ingredients.reduce((sum, i) => sum + i.cost, 0), ingredientCost(x))
      assert.equal(detail.ingredients.filter(i => i.packaging).reduce((sum, i) => sum + i.cost, 0), x.packaging)
      const cheese = detail.ingredients.find(i => i.id === ids.Queijo)!, was = detail.previous!.ingredients.find(i => i.id === ids.Queijo)!
      assert.deepEqual([cheese.quantity, was.quantity], [750, 1000])
      assert.ok(cheese.cost / cheese.quantity > was.cost / was.quantity)
      assert.equal((await call("GET", `financial/product?id=nada&${period}`, boss)).status, 404)
      // The other two reports read the same orders with their own SQL.
      const margins = await get<MarginReport>(`margins?${span(from, today, false)}&by=source`)
      near(margins.total.ingredients, ingredientCost(whole) + report.looseCost, "margins")
      assert.equal(margins.total.gross - margins.total.refunds - margins.total.delivery, netSales(whole))
      const cmv = await get<CmvReport>("cmv?" + span(from, today, false))
      near(cmv.totals.consumed, whole.recorded + report.looseCost, "cmv")
      assert.equal(lineOf(await f.result(from, today).then(r => r.rows), "net"), netSales(whole) + report.fees)
    })

    await t.test("a purchase price against the one before the period, in the unit people buy", async () => {
      const prices = await get<PriceReport>("purchase-prices?" + span(from, today, false)), cheese = prices.ingredients.find(i => i.id === ids.Queijo)!
      // Two deliveries of one purchase are one price, or the rise would vanish.
      assert.deepEqual([cheese.previous!.on, cheese.latest.on, cheese.previous!.supplier, cheese.latest.supplier, cheese.history.length], [ago(40), ago(20), "Mercado T", "Atacado T", 2])
      assert.deepEqual([Math.round(cheese.previous!.price * 1e4) / 1e4, Math.round(cheese.latest.price * 1e4) / 1e4, Math.round(cheese.change! * 1000), cheese.relevant], [3.2, 3.9, 219, true])
      assert.ok(cheese.average! > 3.2 && cheese.average! < 3.9, "the average is not the price")
      const of = (id: string) => cheese.products.find(p => p.id === id)!
      assert.deepEqual(cheese.products.map(p => p.name).sort(), ["Combo T", "Pizza T", "Xis T"])
      assert.deepEqual([of(xis.id).perUnit, of(pizza.id).perUnit, of(combo.id).perUnit].map(v => Math.round(v!)), [35, 210, 70])
      // 0.7 centavo a gram: 750 g in burgers, 500 g in pizzas, 100 g in the combo.
      assert.deepEqual([of(xis.id).monthly, of(pizza.id).monthly, of(combo.id).monthly, cheese.monthly], [525, 350, 70, 945])
      assert.deepEqual(prices.window, { from, to: today })
    })

    await t.test("a first purchase is no increase, a returned one says nothing, and a drop is a drop", async () => {
      await buy(ids.Farinha, mercado, ago(15), "1", "25000", 15_000)
      const flour = async () => (await get<PriceReport>("purchase-prices?" + span(from, today, false))).ingredients.find(i => i.id === ids.Farinha)!
      const first = await flour()
      assert.deepEqual([first.previous, first.change, first.monthly, first.relevant], [null, null, 0, false])
      const wrong = await buy(ids.Farinha, atacado, ago(12), "1", "25000", 50_000)
      assert.ok((await flour()).change! > 2)
      await run("returnGoods", { purchaseId: wrong, quantity: "25000", on: today, reason: "Preço errado" })
      assert.equal((await flour()).change, null)
      await buy(ids.Farinha, atacado, ago(11), "1", "25000", 12_000)
      const cheaper = await flour()
      assert.deepEqual([Math.round(cheaper.change! * 100), cheaper.relevant], [-20, true])
      // Only in the dough: 800 g of it took 500 g of flour, once.
      assert.deepEqual(cheaper.products.map(p => [p.name, Math.round(p.perUnit! * 1000) / 1000, p.monthly]), [["Pizza T", 250 * -.12, Math.round(500 * -.12)]])
      assert.ok(second > 0)
    })

    await t.test("what is made here shows its batches and adds nothing to the impact", async () => {
      const before = await get<PriceReport>("purchase-prices?" + span(from, today, false)), cmv = await get<CmvReport>("cmv?" + span(from, today, false))
      const batch = () => recordProduction({ requestId: randomUUID(), id: ids.Massa, batches: "1", quantity: "1600", recipe: { yield: 1600, parts: [{ id: ids.Farinha, quantity: 1000 }] } }, audit)
      await batch(); await batch()
      const after = await get<PriceReport>("purchase-prices?" + span(from, today, false)), dough = after.ingredients.find(i => i.id === ids.Massa)!
      assert.deepEqual([dough.made, dough.products.length, dough.monthly, dough.relevant, dough.history.length], [true, 0, 0, false, 2])
      assert.equal(after.monthly, before.monthly)
      // Neither consumption, nor a purchase, nor a loss.
      const now = await get<CmvReport>("cmv?" + span(from, today, false)), losses = await get<LossReport>("losses?" + period)
      assert.deepEqual([now.totals.consumed, now.totals.waste, losses.total.cents], [cmv.totals.consumed, cmv.totals.waste, 0])
    })

    await t.test("later prices never rewrite a sale, and free or refunded orders keep their cost", async () => {
      const before = row(await get<ProductReport>("products?" + period), xis.id)
      await stock({ action: "configure", id: ids["Pão"], minimum: "0", cost: "1.5", reason: "Alta" })
      const live = (await currentMenu()).items.find(i => i.id === xis.id)!
      await publish({ version: (await currentMenu()).version, product: { ...live, base: 33 } }, "test")
      assert.deepEqual(row(await get<ProductReport>("products?" + period), xis.id), before)
      // A partial refund, then the whole order.
      const order = await sell(quiet, ago(2), { quantity: 2, type: "Dine in" }), fix = async (change: Record<string, unknown>) => { const o = await db.order.findUniqueOrThrow({ where: { id: order.id }, include: { payments: true } }); await correctOrder({ orderId: order.id, revision: o.revision, status: o.status, deliveryVersion: null, paymentId: o.payments[0].id, paymentIds: o.payments.map(p => p.id), shiftId: 1, confirmed: true, reason: "Teste", ...change }, audit, true) }
      assert.ok("order" in await changeOrder(order.id, { status: "completed" }, audit))
      await fix({ action: "refund", amount: "4.00" })
      let sold = row(await get<ProductReport>("products?" + period), quiet.id)
      assert.deepEqual([sold.gross, sold.reversals, netSales(sold), sold.recorded], [1000, 400, 600, 300])
      await fix({ action: "refund", amount: "6.00" })
      sold = row(await get<ProductReport>("products?" + period), quiet.id)
      assert.deepEqual([netSales(sold), margin(sold), grossContribution(sold)], [0, null, -300])
    })

    await t.test("losses by ingredient and reason, apart from counts, and equal to the CMV", async () => {
      const cost = (await db.ingredient.findUniqueOrThrow({ where: { id: ids.Queijo } })).unitCost.toNumber()
      await stock({ action: "waste", id: ids.Queijo, quantity: "500", reason: "Caiu" })
      await stock({ action: "spoilage", id: ids["Pão"], quantity: "4", reason: "Venceu" })
      await stock({ action: "waste", id: ids["Pão"], quantity: "2", reason: "caiu" })
      await stock({ action: "remove", id: ids.Bacon, quantity: "3", reason: "Sumiu" })
      const r = await get<LossReport>("losses?" + period), cmv = await get<CmvReport>("cmv?" + span(from, today, false))
      assert.deepEqual([r.total.cents, r.total.previous, r.total.count, r.missing, r.found], [Math.round(cost * 500 * 100) + 900, 0, 3, 960, 0])
      assert.equal(r.total.cents, cmv.totals.waste)
      assert.deepEqual(r.reasons.map(s => [s.name.toLowerCase(), s.count]).sort(), [["caiu", 2], ["venceu", 1]])
      assert.deepEqual([r.largest[0].name, r.differences.map(d => [d.name, d.quantity])], ["Queijo T", [["Bacon T", 3]]])
    })

    await t.test("the iFood commission of each day comes off the channel, everywhere the same, and never enters the DRE", async () => {
      const at = "products?" + period, before = await get<ProductReport>(at), xisBefore = row(before, xis.id), dre = (await f.result(from, today)).totals
      const ifood = (r: ProductReport) => sumProducts(scopedProducts(r, { source: "iFood" })), margins = () => get<MarginReport>(`margins?${span(from, today, false)}&by=source`), of = (r: MarginReport) => r.rows.find(m => m.key === "iFood")!
      assert.deepEqual([ifood(before).commission, ifood(before).unchargedUnits, before.commission, before.commission!.unknown === of(await margins()).uncharged], [0, 5, { total: 0, unknown: before.commission!.unknown }, true], "unknown, not zero")
      assert.ok(before.commission!.unknown > 0)
      // A rate that starts tomorrow says nothing about these sales.
      await run("commission", { basis: 3000, delivery: false, from: addDays(today, 1) })
      assert.equal((await get<ProductReport>(at)).commission!.total, 0)
      // 12% of 5 × R$ 39,00.
      await run("commission", { basis: 1200, delivery: false, from: ago(300) })
      const after = await get<ProductReport>(at), x = row(after, xis.id)
      assert.deepEqual([ifood(after).commission, x.commission, x.unchargedUnits, after.commission], [2340, 2340, 0, { total: 2340, unknown: 0 }])
      assert.deepEqual({ ...x, commission: 0, unchargedUnits: 5 }, xisBefore, "nothing else moves")
      const m = await margins()
      assert.deepEqual([of(m).commission, m.total.commission, of(m).uncharged], [2340, 2340, 0])
      assert.equal(of(m).contribution, of(m).gross - of(m).refunds - of(m).ingredients - of(m).fees - of(m).couriers - 2340)
      const detail = await get<ProductDetail>(`product?id=${xis.id}&${period}`)
      assert.equal(detail.amounts.commission, 2340)
      for (const name of ["products", "channels"]) { const file = await get<ReportTable>(`report?name=${name}&format=json&${span(from, today, false)}`); assert.equal(file.totals![file.columns.findIndex(c => c.title === "Comissão do iFood")], 2340, name) }
      assert.deepEqual((await f.result(from, today)).totals, dre)

      // A delivery with a R$ 5,00 fee and an odd price, first without and then with the commission on the fee.
      const add = async () => sell(xis, ago(1), { source: "iFood", type: "Delivery", choices: { "+Bacon T": "1" } })
      await add()
      assert.equal((await get<ProductReport>(at)).commission!.total, 2340 + 468)
      await run("commission", { basis: 1250, delivery: true, from: ago(1) })
      const fee = await get<ProductReport>(at)
      // 12,5% of R$ 44,00 is R$ 5,50: R$ 4,88 of the burger and R$ 0,62 of the fee, which belongs to the order.
      assert.deepEqual([fee.commission!.total, ifood(fee).commission], [2340 + 550, 2340 + 488])
      assert.equal(of(await margins()).commission, 2340 + 550)
      // The same day again replaces it, and the earlier sales keep the rate of their time.
      await run("commission", { basis: 1000, delivery: false, from: ago(1) })
      assert.equal((await get<ProductReport>(at)).commission!.total, 2340 + 390)
      await f.refused("commission", { basis: 1000, delivery: false, from: ago(1) }, /já está cadastrada/)
      await f.refused("commission", { basis: 6001, delivery: false, from: today }, /./, boss, 400)
      const rates = await get<{ percent: number; from: string; actor: string }[]>("commission")
      assert.deepEqual(rates.map(r => [r.percent, r.from]), [[.3, addDays(today, 1)], [.1, ago(1)], [.125, ago(1)], [.12, ago(300)]])
      assert.equal(await db.financeEvent.count({ where: { action: "Comissão do iFood" } }), 4)
      // Reading is for results, changing is for whoever sets up the accounts, and Vendas hides it without the fees.
      const reads = await f.employee("le.comissao", ["finance.results"]), sales = await f.employee("so.vendas", ["reports.view"]), costs = await f.employee("custos.comissao", ["finance.costs"])
      assert.deepEqual([(await call("GET", "financial/commission", reads)).status, (await call("GET", "financial/commission", costs)).status, (await call("GET", "financial/commission", sales)).status], [200, 403, 403])
      assert.equal((await f.send("commission", { basis: 100, delivery: false, from: today }, reads)).status, 403)
      const hidden = await call<ProductReport>("GET", "manager/products?" + period, sales)
      assert.deepEqual([hidden.status, hidden.data.commission, sumProducts(hidden.data.products).commission, sumProducts(hidden.data.cells).commission, hidden.data.groups.every(g => g.commission === null), sumProducts(hidden.data.previous!.products).commission], [200, null, 0, 0, true, 0])
    })

    await t.test("alerts name the products, the money and nothing else", async () => {
      const report = await get<AttentionReport>("attention"), of = (kind: string) => report.alerts.find(a => a.kind === kind)
      assert.deepEqual(of("loss")!.items.map(i => i.name), [loss.name])
      // Bread is 1.50 now, bacon 3.20, and it sells for 2.00.
      assert.deepEqual([of("loss")!.cents, of("loss")!.items[0].detail], [2700, "Preço R$ 2,00, custo R$ 4,70. iFood: preço R$ 2,00, R$ 1,80 após a comissão, custo R$ 4,70"])
      assert.deepEqual(of("option")!.items.map(i => [i.name, i.detail]), [["Bacon T", "iFood: cobra R$ 3,00, custa R$ 3,20 · Xis T"]])
      assert.deepEqual(of("ingredient")!.items.map(i => i.name), ["Queijo T"])
      assert.match(of("gaps")!.items[0].detail, /3 unidades sem custo completo, R\$ 24,00 em vendas · falta Misterioso T/)
      assert.deepEqual([report.counts.loss, report.counts.ingredients, report.counts.gaps, report.totals.missing], [1, 1, 1, 3])
      const all = await get<ProductReport>("products?" + period), known = knownMargin(all.products)
      assert.deepEqual([report.totals.margin, report.totals.share], [known.margin, known.share])
      assert.ok(known.share < 1 && known.share > .9, "what has no cost stays out of the margin")
      assert.deepEqual([report.totals.contribution, report.totals.net], [grossContribution(sumProducts(all.products)), netSales(sumProducts(all.products))])
    })

    await t.test("every file has the figures of its screen", async () => {
      const report = await get<ProductReport>("products?" + period), table = async (name: string, more = "") => get<ReportTable>(`report?name=${name}&format=json&${span(from, today, false)}${more}`), at = (r: ReportTable, title: string) => r.columns.findIndex(c => c.title === title)
      const products = await table("products"), all = sumProducts(report.products)
      assert.deepEqual(["Vendas líquidas", "Ingredientes", "Embalagens", "Contribuição bruta"].map(title => products.totals![at(products, title)]), [netSales(all), ingredientCost(all) - all.packaging, all.packaging, grossContribution(all)])
      const phone = await table("products", "&source=Phone"), own = sumProducts(scopedProducts(report, { source: "Phone" }))
      assert.deepEqual([phone.rows.length, phone.totals![at(phone, "Contribuição bruta")], phone.filters], [1, grossContribution(own), ["Canal: Telefone"]])
      const low = await table("lowMargin")
      assert.deepEqual(low.rows.map(r => r[0]), report.products.filter(p => grossContribution(p) < 0 || margin(p) !== null && margin(p)! < .3).sort((a, b) => (margin(a) ?? -1e9) - (margin(b) ?? -1e9)).map(p => p.name))
      const channels = await table("channels")
      assert.equal(channels.totals![at(channels, "Contribuição bruta")], grossContribution(all))
      const prices = await get<PriceReport>("purchase-prices?" + span(from, today, false)), file = await table("prices"), affected = await table("affected")
      assert.deepEqual([file.totals![at(file, "Impacto estimado por mês")], affected.totals![at(affected, "Impacto estimado por mês")]], [prices.monthly, prices.monthly])
      assert.equal(file.rows.find(r => r[0] === "Queijo T")![at(file, "Último preço (R$)")], .039)
      const composition = await table("composition"), rows = composition.rows.filter(r => r[0] === "Pizza T")
      assert.deepEqual(rows.map(r => r[1]).sort(), ["Caixa T", "Massa T", "Queijo T"])
      const losses = await get<LossReport>("losses?" + period), lost = await table("losses")
      assert.equal(lost.rows.filter(r => r[1] === "Perda registrada").reduce((sum, r) => sum + Number(r[4]), 0), losses.total.cents)
      const csv = await f.app.request(`/api/financial/report?name=products&format=csv&${span(from, today, false)}`, { headers: boss }), text = await csv.text()
      assert.match(text, /Período: /)
      assert.match(text, /Não é lucro líquido/)
      assert.ok(text.includes((grossContribution(all) / 100).toString().replace(".", ",")))
    })

    await t.test("costs and margins need both permissions, on the server, and a screen without them gets nothing", async () => {
      const paths = ["products?" + period, `product?id=${xis.id}&${period}`, "attention"]
      const costs = await f.employee("so.custos", ["finance.costs", "finance.export"]), results = await f.employee("so.resultados", ["finance.results", "finance.export"]), kitchen = await f.employee("cozinha.t", ["kitchen.view", "stock.waste", "stock.produce"])
      for (const who of [costs, results, kitchen]) for (const path of paths) assert.equal((await call("GET", "financial/" + path, who)).status, 403, path)
      for (const path of ["costs", "purchase-prices?" + span(from, today, false), "losses?" + period]) { assert.equal((await call("GET", "financial/" + path, costs)).status, 200); for (const who of [results, kitchen]) assert.equal((await call("GET", "financial/" + path, who)).status, 403, path) }
      for (const name of ["products", "lowMargin", "channels"]) for (const who of [costs, results]) assert.equal((await call("GET", `financial/report?name=${name}&format=json&${span(from, today, false)}`, who)).status, 409, name)
      assert.equal((await call("GET", `financial/report?name=losses&format=json&${span(from, today, false)}`, results)).status, 409)
      const reports = await f.employee("painel", ["reports.view"]), seen = (await call<ProductReport>("GET", "manager/products?" + period, reports)).data
      assert.ok(seen.processing === null && seen.groups.every(g => g.processing === null) && seen.previous!.groups.every(g => g.processing === null))
      for (const bad of ["products?from=2026-01-02&to=2026-01-01", "products?from=2026-01-01&to=2026-01-02&compareFrom=2025-01-01", "losses?" + span(from, today, false), "report?name=products&format=json&source=Fax&" + span(from, today, false)]) assert.ok([400, 409, 422].includes((await call("GET", "financial/" + bad, boss)).status), bad)
      // The blind count is in financial-access, with every other route.
    })

    await t.test("reading and simulating write nothing", async () => {
      const state = async () => JSON.stringify(await db.$queryRaw`SELECT (SELECT max(version) FROM "MenuRevision") AS menu, (SELECT count(*)::int FROM "StockMovement") AS moves, (SELECT sum(version)::int FROM "Ingredient") AS stock, (SELECT count(*)::int FROM "FinanceEntry") AS entries, (SELECT count(*)::int FROM "Order") AS orders, (SELECT "stockVersion" FROM "ServiceState") AS service`)
      const before = await state(), items = (await currentMenu()).items, costs = await get<CostItem[]>("costs")
      for (const path of ["products?" + period, `product?id=${pizza.id}&${period}`, "attention", "costs", "purchase-prices?" + span(from, today, false), "losses?" + period]) await get(path)
      const item = items.find(i => i.id === pizza.id)!, whole = estimateCost(item, items, costs)
      assert.equal(whole.missing.length, 0)
      assert.equal(packagingFor(item, items).length, 1)
      assert.ok(takesPackaging("Delivery") && whole.cost - estimateCost(item, items, costs, undefined, false).cost > 1.99)
      assert.ok(costs.every(c => !("onHand" in c)), "balances stay in Estoque")
      assert.equal(await state(), before)
    })

    await t.test("a day begins and ends in São Paulo", async () => {
      const order = await sell(quiet, ago(1), { type: "Dine in" })
      await db.payment.updateMany({ where: { orderId: order.id }, data: { paidAt: new Date("2025-06-10T23:59:59.999-03:00") } })
      const units = async (day: string) => (await get<ProductReport>("products?" + span(day, day, false))).products.reduce((sum, p) => sum + p.units, 0)
      assert.deepEqual([await units("2025-06-10"), await units("2025-06-11")], [1, 0])
      await db.payment.updateMany({ where: { orderId: order.id }, data: { paidAt: new Date("2025-06-11T00:00:00-03:00") } })
      assert.deepEqual([await units("2025-06-10"), await units("2025-06-11")], [0, 1])
    })
  } finally { await f.close() }
})
