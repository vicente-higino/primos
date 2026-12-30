import assert from "node:assert/strict"
import test from "node:test"
import type { ProductCell, ProductSales } from "../src/analysis.ts"
import type { MenuItem, Option, Portion } from "../src/catalog.ts"
import { inChannel } from "../src/channelPrices.ts"
import { attention, boughtUse, classifyMenu, countChoices, losesMoney, mayUse, optionMargins, priceDelta, recipeRows, type AttentionInput, type PriceChange } from "../src/financial/profitability.ts"
import { priceFor, readPercent, simulate, unitMargin } from "../src/financial/simulator.ts"
import { estimateCost, ingredientKey, type CostItem, type Unit } from "../src/stock.ts"

const none = { percent: 0, fixed: 0 }

test("the example of the request: a higher price, the extra a month and the sales that may be lost", () => {
  const r = simulate({ current: { price: 3000, cost: 1200 }, proposed: { price: 3300, cost: 1200 }, ...none, target: .6, volume: 320 })
  assert.deepEqual([r.now.margin, Math.round(r.next.margin! * 1000), r.difference.unit], [.6, 636, 300])
  assert.deepEqual([r.now.monthly, r.next.monthly, r.difference.monthly, r.spare, r.extra], [576000, 672000, 96000, 45, null])
  assert.deepEqual([r.required, r.breakEven], [3000, 1200])
})

test("suggested prices round up to the centavo that really reaches the margin", () => {
  for (const cost of [1, 99.4, 333, 1001, 1234.567]) for (const target of [0, .1, .3, 1 / 3, .55, .9]) for (const percent of [0, .035, .12]) {
    const costs = { cost, percent, fixed: 50 }, price = priceFor(target, costs)
    if (percent + target >= 1) { assert.equal(price, null); continue }
    assert.ok(Number.isInteger(price) && unitMargin(price!, costs)! >= target - 1e-9, `${cost} ${target} ${percent}`)
    assert.ok(unitMargin(price! - 1, costs)! < target, "one centavo less is not enough")
  }
  // 0.1 + 0.2 must not cost the customer a centavo.
  assert.equal(priceFor(.7, { cost: 30, ...none }), 100)
  assert.equal(priceFor(.3, { cost: 700, ...none }), 1000)
})

test("impossible targets, free products and losses have no invented answer", () => {
  assert.equal(priceFor(1, { cost: 100, ...none }), null)
  assert.equal(priceFor(.9, { cost: 100, percent: .1, fixed: 0 }), null)
  assert.equal(priceFor(0, { cost: 100, percent: 1, fixed: 0 }), null)
  assert.equal(priceFor(.5, { cost: NaN, ...none }), null)
  assert.equal(unitMargin(0, { cost: 100, ...none }), null)
  const base = { current: { price: 1000, cost: 400 }, ...none, target: null, volume: 100 }
  const worse = simulate({ ...base, proposed: { price: 800, cost: 400 } })
  assert.deepEqual([worse.spare, worse.extra, worse.required, worse.impossible], [null, 50, null, false])
  const loss = simulate({ ...base, proposed: { price: 300, cost: 400 }, target: 1 })
  assert.deepEqual([loss.spare, loss.extra, loss.next.unit < 0, loss.impossible], [null, null, true, true])
  assert.deepEqual([simulate({ ...base, current: { price: 300, cost: 400 }, proposed: { price: 900, cost: 400 } }).spare, simulate({ ...base, proposed: { price: 900, cost: 400 }, volume: 0 }).spare], [null, null])
  assert.equal(simulate({ ...base, proposed: base.current }).spare, 0)
  assert.deepEqual(["12,5", "0", "100", "100,01", "-1", "", "1e2", "abc"].map(readPercent), [.125, 0, 1, null, null, null, null, null])
})

test("hypothetical expenses weigh on both sides", () => {
  const r = simulate({ current: { price: 2000, cost: 800 }, proposed: { price: 2200, cost: 800 }, percent: .1, fixed: 100, target: .5, volume: 10 })
  assert.deepEqual([r.now.unit, r.next.unit, r.breakEven, r.required], [900, 1080, 1000, 2250])
})

// ---- A small menu

const units: Record<string, Unit> = { Mussarela: "g", Farinha: "g", Massa: "g", Molho: "ml" }
const costs: Record<string, number> = { Pão: 1, Carne: 5, Picanha: 9, Bacon: 3.2, Ovo: 0, Mussarela: .032, Farinha: .005, Massa: .004, Molho: .01, Caixa: 2, Calabresa: 4 }
const stock: CostItem[] = Object.entries(costs).map(([name, unitCost], i) => ({ id: i + 1, name, key: ingredientKey(name, units[name] ?? "un"), unit: units[name] ?? "un", unitCost }))
const idOf = (name: string) => stock.find(i => i.name === name)!.id
stock.find(i => i.name === "Massa")!.recipe = { yield: 1600, parts: [{ id: idOf("Farinha"), quantity: 1000 }] }
const part = (name: string, amount = 1): Portion => ({ name, amount, unit: units[name] ?? "un", station: "Grill", ingredientId: idOf(name) })
const option = (id: string, label: string, price: number, ...parts: Portion[]): Option => ({ id, label, price, parts })
const product = (id: string, change: Partial<MenuItem>): MenuItem => ({ id, name: id, category: "Lanches", station: "Grill", base: 20, parts: [part("Pão")], groups: [], extras: [], limit: 5, removable: [], prices: {}, availability: "active", minutes: null, ...change })
const burger = product("Burger", { groups: [{ label: "Carne", min: 1, max: 3, extraPrice: 6, defaultLabel: "Carne", options: [option("c", "Carne", 0, part("Carne")), option("p", "Picanha", 5, part("Picanha")), option("o", "Ovo", 0, part("Ovo"))] }],
  extras: [option("b", "Bacon", 4, part("Bacon")), option("b2", "Bacon duplo", 5, part("Bacon", 2)), option("e", "Ovo", 2, part("Ovo"))] })
const pizza = product("Pizza G", { category: "Pizzas", base: 0, parts: [part("Massa", 400), part("Molho", 80)], packaging: [part("Caixa")], halfExtras: true, extras: [option("bo", "Borda", 3, part("Mussarela", 50))],
  groups: [{ label: "Sabores", halves: true, options: [option("m", "Mussarela", 20, part("Mussarela", 150)), option("k", "Calabresa", 6, part("Mussarela", 100), part("Calabresa"))] }] })
const combo = product("Combo", { category: "Combos", base: 30, parts: [], components: [{ productId: "Burger", quantity: 2 }] })
const menu = [burger, pizza, combo]

test("each choice is judged by what it adds, with the units that come in the price left alone", () => {
  const rows = optionMargins(burger, menu, stock), find = (label: string, kind: string) => rows.find(r => r.label === label && r.kind === kind)!
  const bacon = find("Bacon", "extra")
  assert.deepEqual([bacon.price, Math.round(bacon.cost), Math.round(bacon.contribution), Math.round(bacon.margin! * 100), losesMoney(bacon)], [400, 320, 80, 20, false])
  assert.ok(losesMoney(find("Bacon duplo", "extra")))
  // One more meat costs its fee and its own price; the first one is already paid for.
  assert.deepEqual([find("Carne", "more").price, Math.round(find("Carne", "more").cost)], [600, 500])
  assert.deepEqual([find("Picanha", "more").price, Math.round(find("Picanha", "more").cost)], [1100, 900])
  assert.deepEqual([find("Picanha", "swap").price, Math.round(find("Picanha", "swap").cost), losesMoney(find("Picanha", "swap"))], [500, 400, false])
  assert.ok(!rows.some(r => r.label === "Carne" && r.kind === "swap"))
  // Ovo has a cost of zero, which nobody typed.
  assert.deepEqual([find("Ovo", "extra").missing, find("Ovo", "extra").margin, losesMoney(find("Ovo", "extra"))], [["Ovo"], null, false])
  const cheaper = inChannel({ ...burger, extras: [{ ...burger.extras[0], prices: { iFood: 3 } }] }, "iFood")
  assert.ok(losesMoney(optionMargins(cheaper, [cheaper], stock).find(r => r.label === "Bacon")!), "only iFood sells it below cost")
})

test("a flavour is a whole pizza, half and half costs half of each, and a combo doubles its burger", () => {
  const rows = optionMargins(pizza, menu, stock), kala = rows.find(r => r.label === "Calabresa")!
  // Dough 1.60, sauce 0.80, box 2.00, cheese 200 g at 0.032 and two portions of sausage.
  assert.deepEqual([kala.kind, kala.price, Math.round(kala.cost), losesMoney(kala)], ["flavour", 1200, 160 + 80 + 200 + 640 + 800, true])
  assert.deepEqual([rows.find(r => r.kind === "extra")!.price, Math.round(rows.find(r => r.kind === "extra")!.cost)], [600, 320])
  const half = estimateCost(pizza, menu, stock, { "1ª metade": "Mussarela", "2ª metade": "Calabresa" })
  assert.deepEqual([half.price, Math.round(half.cost * 100)], [26, 160 + 80 + 200 + 800 + 400])
  const pair = estimateCost(combo, menu, stock)
  assert.deepEqual([pair.price, pair.cost, pair.missing], [30, 12, []])
  assert.deepEqual(countChoices(pizza, { "1ª metade": "Mussarela", "2ª metade": "Calabresa", "+Borda": "1ª metade", "-Molho": "remove" }), [["+Borda", .5], ["1ª metade=Mussarela", .5], ["1ª metade=Calabresa", .5]])
  assert.deepEqual(countChoices(burger, { "#c": "2", "+Bacon": "3" }), [["#c", 2], ["+Bacon", 3]])
})

test("what is made here is opened into what is bought, once", () => {
  const use = boughtUse(estimateCost(pizza, menu, stock).parts, stock)
  assert.equal(use.has(idOf("Massa")), false)
  assert.equal(use.get(idOf("Farinha")), 250)
  assert.ok(mayUse(pizza, menu, stock).has(idOf("Calabresa")))
  assert.ok(mayUse(combo, menu, stock).has(idOf("Bacon")))
  const rows = recipeRows([part("Mussarela", 100), part("Mussarela", 50.5), { ...part("Caixa"), packaging: true }, part("Ovo")], stock)
  assert.deepEqual(rows.map(r => [r.name, r.quantity, r.unitCost, r.packaging]), [["Mussarela", 150.5, .032, false], ["Caixa", 1, 2, true], ["Ovo", 1, null, false]])
})

const sold = (id: string, change: Partial<ProductSales>): ProductSales => ({ id, name: id, category: "Lanches", units: 100, canceled: 0, gross: 200000, discounts: 0, reversals: 0, recorded: 80000, estimated: 0, estimatedUnits: 0, missingUnits: 0, approximateUnits: 0, packaging: 0, commission: 0, unchargedUnits: 0, ...change })
const period = { from: "2026-11-01", to: "2026-11-30" }

test("the menu groups compare a category, need enough sales and leave new and uncosted products out", () => {
  const rows = [sold("Estrela", {}), sold("Popular", { units: 200, gross: 200000, recorded: 160000 }), sold("Escondido", { units: 10, gross: 40000, recorded: 5000 }), sold("Fraco", { units: 10, gross: 10000, recorded: 9900 }),
    sold("Novo", { units: 50 }), sold("Sem custo", { missingUnits: 1 }), sold("Saiu", { category: "" }), sold("Suco", { category: "Bebidas" }), sold("Água", { category: "Bebidas" })]
  const first = Object.fromEntries(rows.map(r => [r.id, r.id === "Novo" ? "2026-11-03" : "2026-01-01"]))
  const { groups, left } = classifyMenu(rows, period, first)
  assert.deepEqual(groups.map(g => [g.row.id, g.class]), [["Estrela", "star"], ["Popular", "popular"], ["Escondido", "hidden"], ["Fraco", "weak"]])
  assert.deepEqual(left.map(l => [l.row.id, l.reason]), [["Novo", "new"], ["Sem custo", "cost"], ["Saiu", "off"], ["Suco", "few"], ["Água", "few"]])
  assert.equal(classifyMenu(rows, { from: "2026-11-20", to: "2026-11-30" }, first).short, true)
  assert.equal(classifyMenu(rows.slice(0, 3).map(r => ({ ...r, units: 5 })), period, first).groups.length, 0)
})

const input = (change: Partial<AttentionInput>): AttentionInput => ({ products: [], cells: [], before: [], first: {}, period, picks: new Map(), menu: [], stock, prices: [], costRise: 10, stale: [], ...change })
const cell = (id: string, source: ProductCell["source"], type: ProductCell["type"], change: Partial<ProductSales> = {}): ProductCell => { const { name: _n, category: _c, ...rest } = sold(id, change); return { ...rest, source, type } }

test("alerts say what is below cost now, by channel, and what the sales lost with it", () => {
  const cheap = product("Barato", { base: 5, parts: [part("Pão"), part("Carne")], prices: { iFood: 8 } }), promo = product("Só no iFood", { base: 9, parts: [part("Pão"), part("Carne")], prices: { iFood: 4 } })
  const alerts = attention(input({ menu: [cheap, promo], cells: [cell("Barato", "Counter", "Pickup", { units: 30 }), cell("Barato", "iFood", "Delivery", { units: 7 }), cell("Só no iFood", "iFood", "Delivery", { units: 10 })] }))
  assert.equal(alerts[0].kind, "loss")
  assert.deepEqual(alerts[0].items.map(i => [i.name, Math.round(i.cents!)]), [["Barato", 3000], ["Só no iFood", 2000]])
  assert.match(alerts[0].items[1].detail, /^iFood: preço R\$ 4,00, custo R\$ 6,00$/)
  assert.equal(alerts[0].cents, 5000)
})

test("a price that covers the cost only before the iFood commission is a loss there, and only there", () => {
  const close = product("Justo", { base: 6.5, parts: [part("Pão"), part("Carne")] }), sales = { menu: [close], cells: [cell("Justo", "iFood", "Delivery", { units: 10 }), cell("Justo", "Counter", "Pickup", { units: 10 })] }
  assert.equal(attention(input(sales)).find(a => a.kind === "loss"), undefined)
  const [alert] = attention(input({ ...sales, commission: .2 }))
  assert.deepEqual([alert.kind, Math.round(alert.cents!), alert.items[0].detail], ["loss", 800, "iFood: preço R$ 6,50, R$ 5,20 após a comissão, custo R$ 6,00"])
})

test("alerts of the period: thresholds, enough sales, one alert for each kind, the most money first", () => {
  const products = [sold("Baixa", { recorded: 160000 }), sold("Limite", { recorded: 140000 }), sold("Caiu", { recorded: 100000 }), sold("Poucos", { units: 5, recorded: 100000 }), sold("Caro", { gross: 250000, recorded: 90000 }), sold("Falta", { missingUnits: 100, recorded: 0 }), sold("Caixa", { packaging: 30000 })]
  const before = products.map(p => ({ ...p, recorded: p.id === "Caiu" || p.id === "Poucos" ? 60000 : p.id === "Caro" ? 80000 : p.recorded }))
  const alerts = attention(input({ products, before, cells: [cell("Caixa", "Online", "Delivery", { packaging: 30000 })], stale: [{ id: 3, name: "Bacon", on: "2026-01-02" }] })), of = (kind: string) => alerts.find(a => a.kind === kind)
  // 1600 of cost needs 2285.71 of sales for 30%.
  assert.deepEqual(of("low")!.items.map(i => [i.name, Math.round(i.cents!)]), [["Baixa", 28571]])
  assert.deepEqual(of("falling")!.items.map(i => [i.name, Math.round(i.cents!)]), [["Caiu", 40000]])
  assert.match(of("falling")!.items[0].detail, /caiu de 70% para 50%, custo subiu 66,7%/)
  assert.deepEqual(of("dearer")!.items.map(i => i.name), ["Caro"])
  assert.deepEqual(of("packaging")!.items.map(i => i.name), ["Caixa"])
  assert.deepEqual([of("gaps")!.cents, of("gaps")!.items.length, of("stale")!.items[0].detail], [null, 1, "Último custo em 02/01/2026"])
  assert.equal(new Set(alerts.map(a => a.kind)).size, alerts.length)
  // Opportunities stay after problems, however much they could bring.
  assert.deepEqual(alerts.map(a => a.tone === "info"), alerts.map(a => a.tone === "info").sort())
  const money = alerts.filter(a => a.tone !== "info").map(a => a.cents ?? -1)
  assert.deepEqual(money, [...money].sort((a, b) => b - a))
  assert.deepEqual(attention(input({})), [])
})

test("options below cost are weighed by how often they were taken, and dear ingredients by the month", () => {
  const change = (name: string, latest: number, previous: number | null, relevant: boolean): PriceChange => { const point = (price: number) => ({ on: "2026-11-10", price, supplier: "S" }); return { id: idOf(name), name, unit: "g", history: [point(latest)], latest: point(latest), previous: previous === null ? null : point(previous), made: false, average: 1, change: previous === null ? null : latest / previous - 1, relevant, products: [{ id: "Pizza G", name: "Pizza G", perUnit: 1, units: 1, monthly: 5 }], monthly: 124800 } }
  const prices = [change("Mussarela", 3.9, 3.2, true), change("Farinha", .5, null, false), change("Molho", 1, 2, true)]
  const alerts = attention(input({ menu: [burger], prices, picks: new Map([["Burger", new Map([["+Bacon duplo", 10]])]]) }))
  assert.deepEqual(alerts.map(a => a.kind), ["ingredient", "option", "optionGaps"])
  assert.equal(alerts[0].title, "O aumento de Mussarela afeta 1 produto")
  assert.deepEqual([alerts[1].cents, alerts[1].items[0].detail], [1400, "cobra R$ 5,00, custa R$ 6,40 · Burger"])
  assert.deepEqual(alerts[2].items.map(i => i.name), ["Ovo"])
  assert.equal(Math.round(priceDelta(prices[0]) * 100), 70)
  assert.equal(priceDelta(prices[1]), 0)
})
