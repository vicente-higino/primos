import assert from "node:assert/strict"
import test from "node:test"
import { activeHours, averageTicket, changeOf, channelRows, grossContribution, knownMargin, margin, netSales, perUnit, scopedFigures, scopedProducts, sumFigures, previousPeriod, productCsv, productView, share, sumProducts, verdict, weekdayCount,
  type OrderGroup, type ProductCell, type ProductSales } from "../src/analysis.ts"

const row = (name: string, change: Partial<ProductSales>): ProductSales => ({ id: name, name, category: "Lanches", packaging: 0, units: 1, canceled: 0, gross: 1000, discounts: 0, reversals: 0,
  recorded: 0, estimated: 0, estimatedUnits: 0, missingUnits: 0, approximateUnits: 0, commission: 0, unchargedUnits: 0, ...change })

test("shared amounts keep every centavo", () => {
  assert.deepEqual(share(100, [1, 1, 1]), [33, 34, 33])
  assert.deepEqual(share(5, [0, 0]), [3, 2])
  assert.deepEqual(share(0, [3, 4]), [0, 0])
  assert.deepEqual(share(10, []), [])
  assert.equal(share(99999, [17, 3, 911, 0, 5]).reduce((a, b) => a + b), 99999)
})

test("margins hide missing costs, but a certain loss still shows", () => {
  const good = row("Bom", { recorded: 300, discounts: 100, reversals: 50 })
  assert.equal(grossContribution(good), 550)
  assert.equal(margin(good), 550 / 850)
  assert.equal(verdict(good), "fine")
  const thin = row("Justo", { recorded: 500, estimated: 300, estimatedUnits: 1 })
  assert.equal(verdict(thin), "low")
  const gap = row("Sem custo", { recorded: 100, missingUnits: 1, units: 5 })
  assert.equal(margin(gap), null)
  assert.equal(verdict(gap), "unknown")
  const loss = row("Prejuízo", { recorded: 1200, missingUnits: 1 })
  assert.equal(verdict(loss), "loss")
  assert.equal(margin(row("Devolvido", { reversals: 1000 })), null)
  const rows = [good, thin, gap, loss]
  assert.deepEqual(productView(rows, "sold").map(r => r.name)[0], "Sem custo")
  assert.deepEqual(productView(rows, "best").map(r => r.name), ["Bom", "Justo"])
  assert.deepEqual(productView(rows, "low").map(r => r.name), ["Justo", "Bom"])
  assert.deepEqual(productView(rows, "margin").map(r => r.name), ["Bom", "Justo"])
  assert.deepEqual(productView(rows, "loss").map(r => r.name), ["Prejuízo"])
  assert.deepEqual(productView(rows, "gaps").map(r => r.name).sort(), ["Justo", "Prejuízo", "Sem custo"])
  assert.equal(margin(sumProducts(rows)), null)
  const csv = productCsv([{ ...good, name: "=Bom" }, gap]).split("\r\n")
  assert.equal(csv[1], "'=Bom;1;0;10;1;0,5;8,5;3;0;5,5;64,7;0;0;0;Lanches;0;8,5;3;5,5;")
  assert.equal(csv[2].split(";")[10], "")
})

test("exactly 30% is not low, and a free product or one given back has no margin", () => {
  assert.equal(verdict(row("Trinta", { recorded: 700 })), "fine")
  assert.equal(verdict(row("Quase", { recorded: 701 })), "low")
  const free = row("Brinde", { gross: 0, recorded: 200 })
  assert.deepEqual([margin(free), verdict(free), perUnit(free)], [null, "loss", { price: 0, cost: 200, contribution: -200 }])
  assert.equal(verdict(row("Brinde sem custo", { gross: 0, missingUnits: 1 })), "unknown")
  assert.equal(perUnit(row("Só cancelado", { units: 0, canceled: 2 })), null)
  assert.deepEqual(perUnit(row("Sem custo", { units: 4, missingUnits: 1, recorded: 10 })), { price: 250, cost: null, contribution: null })
})

test("one product without a cost hides only its own margin", () => {
  const rows = [row("A", { recorded: 400 }), row("B", { gross: 3000, recorded: 1200 }), row("C", { missingUnits: 1 })]
  assert.equal(margin(sumProducts(rows)), null)
  assert.deepEqual(knownMargin(rows), { margin: .6, share: .8 })
  assert.deepEqual([knownMargin(rows.slice(2)), knownMargin([])], [{ margin: null, share: 0 }, { margin: null, share: 0 }])
})

test("changes need both periods, and order the lists of falling margins and rising costs", () => {
  const now = [row("Cai", { units: 10, gross: 10000, recorded: 6000 }), row("Sobe", { units: 10, gross: 10000, recorded: 3000 }), row("Novo", { recorded: 900 }), row("Sem custo antes", { recorded: 900 })]
  const before = new Map([row("Cai", { units: 20, gross: 20000, recorded: 8000 }), row("Sobe", { units: 10, gross: 10000, recorded: 4000 }), row("Sem custo antes", { missingUnits: 1 })].map(r => [r.id, r]))
  const change = changeOf(now[0], before.get("Cai"))!
  assert.deepEqual([Math.round(change.margin! * 100), Math.round(change.cost! * 100), change.contribution, change.units], [-20, 50, -8000, -10])
  assert.equal(changeOf(now[2], undefined), null)
  assert.deepEqual(changeOf(now[3], before.get("Sem custo antes")), { margin: null, cost: null, contribution: null, units: 0 })
  assert.deepEqual(productView(now, "falling", before).map(r => r.name), ["Cai"])
  assert.deepEqual(productView(now, "dearer", before).map(r => r.name), ["Cai"])
  assert.deepEqual(productView(now, "falling"), [])
})

test("filters by channel, type and category add up to the whole", () => {
  const cell = (id: string, source: ProductCell["source"], type: ProductCell["type"], change: Partial<ProductSales>): ProductCell => { const { name: _n, category: _c, ...amounts } = row(id, change); return { ...amounts, source, type } }
  const cells = [cell("A", "Counter", "Dine in", { units: 2, gross: 2000, recorded: 501 }), cell("A", "Online", "Delivery", { units: 1, gross: 1200, recorded: 333, packaging: 100 }), cell("B", "Online", "Pickup", { units: 3, gross: 900, estimated: 300 })]
  const products = [{ ...sumProducts(cells.slice(0, 2)), id: "A", name: "A", category: "Lanches" }, { ...sumProducts(cells.slice(2)), id: "B", name: "B", category: "Bebidas" }]
  const group = (source: OrderGroup["source"], type: OrderGroup["type"], received: number): OrderGroup => ({ ...sumFigures([]), source, type, orders: 1, received, processing: { total: 10, unknown: 1 } })
  const period = { products, cells, groups: [group("Counter", "Dine in", 2000), group("Online", "Delivery", 1200), group("Online", "Pickup", 900)] }
  assert.deepEqual(scopedProducts(period, {}), products)
  assert.deepEqual(scopedProducts(period, { source: "Online" }).map(r => [r.id, r.units, r.packaging]), [["A", 1, 100], ["B", 3, 0]])
  assert.deepEqual(scopedProducts(period, { source: "Online", category: "Bebidas" }).map(r => r.id), ["B"])
  assert.deepEqual(scopedProducts(period, { type: "Dine in", product: "B" }), [])
  const channels = channelRows(period)
  assert.equal(channels.reduce((sum, c) => sum + netSales(c.amounts), 0), netSales(sumProducts(products)))
  assert.equal(channels.reduce((sum, c) => sum + grossContribution(c.amounts), 0), grossContribution(sumProducts(products)))
  assert.deepEqual([scopedFigures(period, { source: "Online" }).received, scopedFigures(period, {}).processing], [2100, { total: 30, unknown: 3 }])
  assert.equal(scopedFigures({ groups: period.groups.map(g => ({ ...g, processing: null })) }, {}).processing, null)
})

test("periods count their weekdays and compare with the days just before", () => {
  // 2026-12-01 is a Tuesday.
  const period = { from: "2026-12-01", to: "2026-12-09" }
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map(day => weekdayCount(period, day)), [1, 2, 2, 1, 1, 1, 1])
  assert.equal(weekdayCount({ from: "2026-12-01", to: "2026-12-01" }, 1), 0)
  assert.deepEqual(previousPeriod("2026-03-01", "2026-03-07"), { from: "2026-02-22", to: "2026-02-28" })
  assert.deepEqual(activeHours([13, 11, 11]), [11, 12, 13])
  assert.equal(averageTicket({ received: 1000, refunds: 1000, paid: 0 }), null)
  assert.equal(averageTicket({ received: 5000, refunds: 1000, paid: 2 }), 2000)
})
