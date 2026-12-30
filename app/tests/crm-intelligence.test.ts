import assert from "node:assert/strict"
import test from "node:test"
import { comboIdeas, findPairs, missedOnce, offers, awayShare, categoryKey, quietDays, simulateCombo, simulateUpsell, startingCombo, type Basket } from "../src/crm/baskets.ts"
import { peakOf, peakText } from "../src/crm/habits.ts"
import { limitsOf, rhythmOf, rhythmText, spendsLess, type RhythmFacts } from "../src/crm/rhythm.ts"
import { lowerShare, median, returned, secondReport, type FirstPurchase } from "../src/crm/second.ts"
import { sameRules } from "../src/crm/segments.ts"
import { pickSuggestions, type SuggestionRules } from "../src/crm/suggest.ts"
import { bandOf } from "../src/crm/value.ts"
import { lifeGroups } from "../src/crm/groups.ts"
import { defaultConfig } from "../src/crm/model.ts"

const facts = (part: Partial<RhythmFacts>): RhythmFacts => ({ id: 1, days: 10, first: "2026-01-01", last: "2026-06-01", since: 0, usual: 7, wide: 8, recentDays: 12, earlierDays: 12, recentCents: 10_000, earlierCents: 10_000, recentOrders: 12, earlierOrders: 12, ...part })

test("each customer is judged against their own interval", () => {
  // The two customers of the request, both 24 days without buying.
  assert.equal(rhythmOf(facts({ since: 24 })), "far")
  assert.equal(rhythmOf(facts({ since: 24, usual: 45, wide: 50, recentDays: 2, earlierDays: 2 })), "steady")
  // Every 8 days, away for 23.
  const joao = facts({ since: 23, usual: 8, wide: 10, days: 14 })
  assert.equal(rhythmOf(joao), "late")
  assert.equal(rhythmText(joao), "Normalmente compra a cada 8 dias. Última compra há 23 dias.")
  assert.equal(rhythmOf(facts({ since: 10 })), "steady")
  assert.equal(rhythmOf(facts({ since: 11 })), "late")
  // A monthly customer is not late in the sixth week.
  assert.equal(rhythmOf(facts({ since: 40, usual: 30, wide: 33, recentDays: 3, earlierDays: 3 })), "steady")
  // Someone who comes every day is not late after a weekend.
  assert.equal(rhythmOf(facts({ since: 4, usual: 1, wide: 1 })), "steady")
})
test("too little history has no status, and says what is missing", () => {
  assert.equal(limitsOf(facts({ days: 3 })), null)
  assert.equal(rhythmOf(facts({ days: 3, since: 300 })), "unknown")
  assert.match(rhythmText(facts({ days: 1, since: 1, usual: null, wide: null })), /há 1 dia\. Precisa de 4 dias com compras/)
})
test("irregular customers wait for what is long for them", () => {
  assert.equal(rhythmOf(facts({ since: 20, usual: 5, wide: 30 })), "steady")
  assert.equal(rhythmOf(facts({ since: 31, usual: 5, wide: 30 })), "late")
})
test("a fall in frequency or spending needs enough on the earlier side", () => {
  assert.equal(rhythmOf(facts({ since: 5, recentDays: 5, earlierDays: 12 })), "falling")
  assert.equal(rhythmOf(facts({ since: 5, recentDays: 9, earlierDays: 12 })), "steady")
  assert.equal(rhythmOf(facts({ since: 5, recentDays: 1, earlierDays: 4 })), "steady", "four days are too few to compare")
  assert.equal(spendsLess(facts({ recentCents: 5_900 })), true)
  assert.equal(spendsLess(facts({ recentCents: 6_100 })), false)
  assert.equal(spendsLess(facts({ recentCents: 0, recentOrders: 0 })), false, "who stopped is late, not spending less")
})
test("groups never invent a limit beside the configured ones", () => {
  const groups = lifeGroups({ ...defaultConfig, activeDays: 45, recoveredDays: 80 })
  assert.deepEqual(groups.find(g => g.key === "inactive")!.rules.groups[0].items, [{ field: "last", min: 45 }])
  assert.match(groups.find(g => g.key === "recovered")!.why, /80 dias/)
  assert.equal(new Set(groups.map(g => g.key)).size, groups.length)
  assert.ok(sameRules({ all: true, groups: [{ all: true, items: [{ field: "last", min: 1, max: undefined }] }] }, { groups: [{ items: [{ min: 1, field: "last" }], all: true }], all: true }))
})

const first = (age: number, after: number | null, part: Partial<FirstPurchase> = {}): FirstPurchase => ({ customer: 0, age, after, source: "Counter", products: ["a"], unsure: false, ...part })
test("only customers whose deadline is over enter its share", () => {
  const rows = [...Array.from({ length: 8 }, () => first(40, 10)), ...Array.from({ length: 12 }, () => first(40, null)), first(1, null), first(30, null), first(31, 31)]
  assert.deepEqual(returned(rows, 30), { customers: 21, returned: 8, rate: 8 / 21 }, "yesterday's customer, and the one whose 30th day is today, still have time")
  assert.equal(returned(rows.slice(0, 5), 30).rate, null)
  const report = secondReport(rows, { from: "2026-01-01", to: "2026-02-28" }, id => id === "a" ? "X" : undefined, s => s)
  assert.deepEqual(report.windows.map(w => [w.days, w.customers, w.open]), [[7, 22, 1], [14, 22, 1], [30, 21, 2], [60, 0, 23]])
  assert.deepEqual([report.customers, report.again, report.typicalDays], [23, 9, null])
})
test("a product stands out only beyond chance, against who did not take it", () => {
  const rows = [...Array.from({ length: 60 }, (_, i) => first(100, i < 40 ? 10 : null, { products: ["good"] })), ...Array.from({ length: 60 }, (_, i) => first(100, i < 15 ? 10 : null, { products: ["plain"] })), ...Array.from({ length: 10 }, (_, i) => first(100, i < 5 ? 10 : null, { products: ["few"] }))]
  const { products } = secondReport(rows, { from: "", to: "" }, id => id, s => s)
  assert.deepEqual(products.map(p => [p.key, p.above]), [["good", true], ["few", false], ["plain", false]])
})
test("statistics by hand", () => {
  assert.equal(median([]), null)
  assert.equal(median([9, 1, 5]), 5)
  assert.equal(median([1, 3]), 2)
  assert.ok(Math.abs(lowerShare(50, 100) - .4038) < .001)
  assert.equal(lowerShare(0, 0), 0)
})

const menu = [
  { id: "bacon", name: "X-Bacon", category: "Burgers", availability: "active" as const }, { id: "tudo", name: "X-Tudo", category: "Burgers", availability: "active" as const },
  { id: "fries", name: "Batata grande", category: "Porções", availability: "active" as const }, { id: "small", name: "Batata pequena", category: "Porções", availability: "active" as const },
  { id: "cola", name: "Refrigerante", category: "Bebidas", availability: "active" as const }, { id: "old", name: "Fora", category: "Porções", availability: "archived" as const },
  { id: "combo", name: "Combo X", category: "Combos", availability: "active" as const, components: [{ productId: "bacon", quantity: 1 }, { productId: "fries", quantity: 1 }] },
]
const basket = (orders: number, products: string[], part: Partial<Basket> = {}): Basket => ({ products, covered: [], source: "Counter", type: "Pickup", orders, ...part })
test("the example of the request: 420 X-Bacon, 231 with fries", () => {
  const baskets = [basket(231, ["bacon", "fries"]), basket(20, ["bacon", "small"]), basket(169, ["bacon"]), basket(100, ["fries"]), basket(1480, ["cola"])], pair = findPairs(baskets, menu).find(p => p.from === "bacon" && p.to === "fries")!
  assert.deepEqual([pair.withFrom, pair.both, pair.without, pair.missing, pair.confidence], [420, 231, 189, 169, .55])
  assert.equal(pair.withTo, 331)
  assert.ok(Math.abs(pair.lift - .55 / (331 / 2000)) < 1e-9)
  assert.deepEqual(simulateUpsell({ missing: 189, rate: .1, price: 1500, cost: 600 }), { units: 19, salesCents: 28_500, contributionCents: 17_100 })
  assert.equal(simulateUpsell({ missing: 189, rate: .1, price: 1500, cost: null }).contributionCents, null)
})
test("popular is not the same as related", () => {
  // Cola is in 60% of every order, with or without X-Bacon.
  const baskets = [basket(60, ["bacon", "cola"]), basket(40, ["bacon"]), basket(540, ["fries", "cola"]), basket(360, ["fries"])]
  assert.ok(!findPairs(baskets, menu).some(p => p.from === "bacon" && p.to === "cola"))
  // Few orders, or a difference that chance explains, say nothing.
  assert.deepEqual(findPairs([basket(9, ["bacon", "fries"]), basket(500, ["cola"])], menu), [])
  assert.ok(!findPairs([basket(12, ["bacon", "cola"]), basket(28, ["bacon"]), basket(240, ["fries", "cola"]), basket(760, ["fries"])], menu).some(p => p.from === "bacon"))
})
test("combo parts, gifts, archived products and the same category stay out", () => {
  const covered = { covered: ["bacon", "fries"] }, baskets = [basket(50, ["bacon", "fries"]), basket(50, ["bacon"]), basket(30, ["bacon", "combo"], covered), basket(50, ["bacon", "old"]), basket(50, ["bacon", "tudo"]), basket(900, ["cola"])]
  const pairs = findPairs(baskets, menu), pair = pairs.find(p => p.from === "bacon" && p.to === "fries")!
  assert.equal(pair.both, 50, "the fries of a combo were not chosen")
  assert.equal(pair.without, 150, "and whoever has them there lacks nothing")
  assert.equal(pair.missing, 100, "nor does whoever took another side")
  assert.ok(!pairs.some(p => p.to === "old" || p.from === "old"))
  assert.ok(!pairs.some(p => p.from === "bacon" && p.to === "tudo"))
  assert.ok(pairs.some(p => p.from === categoryKey("Burgers") && p.to === "fries"))
})
test("only an addition is offered, never a bigger purchase", () => {
  const pairs = [{ from: "bacon", to: "fries" }, { from: "cola", to: "bacon" }, { from: categoryKey("Bebidas"), to: "bacon" }, { from: categoryKey("Burgers"), to: "cola" }, { from: "bacon", to: "small" }] as Parameters<typeof offers>[0]
  const price: Record<string, number> = { bacon: 17, tudo: 19, fries: 34, small: 0, cola: 7 }
  assert.deepEqual(offers(pairs, menu.map(i => ({ ...i, price: price[i.id] ?? 20 }))).map(p => p.from + ">" + p.to), ["bacon>fries", "category:Burgers>cola"])
})
test("totals count an order once, whatever it misses", () => {
  const baskets = [basket(100, ["bacon"]), basket(10, ["bacon", "fries"]), basket(5, ["tudo", "cola"])], list = [{ from: "bacon", to: "fries" }, { from: "bacon", to: "cola" }, { from: "tudo", to: "fries" }]
  assert.deepEqual(missedOnce(baskets, list, menu), [100, 10, 5])
  assert.equal(awayShare([basket(3, ["a"]), basket(1, ["a"], { type: "Dine in" })], () => true), .75)
})
test("combos are new, of different categories, and warn about a similar one", () => {
  const baskets = [basket(60, ["bacon", "cola", "fries"]), basket(20, ["bacon", "fries"]), basket(30, ["cola"]), basket(900, ["tudo"])], ideas = comboIdeas(baskets, findPairs(baskets, menu), menu)
  assert.deepEqual(ideas.map(i => [i.products.join("+"), i.together, i.like]), [["bacon+cola+fries", 60, "Combo X"], ["bacon+cola", 60, null], ["cola+fries", 60, null]], "X-Bacon with fries is already Combo X")
})
test("a combo counts what the discount takes from who already bought everything", () => {
  assert.equal(startingCombo(4800), 4490)
  assert.ok(startingCombo(90) < 90 && startingCombo(0) === 0)
  const r = simulateCombo({ separate: 4800, cost: 1920, price: 4490, joint: 147, extra: 0 })
  assert.deepEqual([r.discount, r.unit, r.given, r.difference], [310, 2570, 45_570, -45_570], "with no new order it only loses")
  assert.ok(Math.abs(r.margin! - .5724) < .0001)
  assert.equal(r.needed, 18)
  assert.ok(simulateCombo({ separate: 4800, cost: 1920, price: 4490, joint: 147, extra: 18 }).difference! >= 0)
  assert.ok(simulateCombo({ separate: 4800, cost: 1920, price: 4490, joint: 147, extra: 17 }).difference! < 0)
  const hidden = simulateCombo({ separate: 4800, cost: null, price: 4490, joint: 10, extra: 5 })
  assert.deepEqual([hidden.unit, hidden.margin, hidden.difference, hidden.needed], [null, null, null, null])
  assert.equal(simulateCombo({ separate: 4800, cost: 5000, price: 4490, joint: 1, extra: 1 }).needed, null)
})
test("quiet days need four open ones", () => {
  const days = [1, 2, 3, 4].flatMap(() => [{ weekday: 2, orders: 10 }, { weekday: 5, orders: 40 }]), found = quietDays([...days, { weekday: 7, orders: 1 }])
  assert.deepEqual(found.map(d => [d.weekday, d.perDay, d.quiet]), [[2, 10, true], [5, 40, false]])
})

test("suggestions: at most three, each of another category, never what is there or out", () => {
  const items = [...menu, { id: "pie", name: "Torta", category: "Sobremesas" }, { id: "juice", name: "Suco", category: "Sucos" }, { id: "soup", name: "Sopa", category: "Sopas", packagingOut: true }].map(i => ({ packagingOut: false, ...i })), sale = items.filter(i => i.id !== "old")
  const rules: SuggestionRules = { on: true, products: { bacon: ["old", "soup", "fries", "small", "cola", "pie", "juice"] }, categories: { Burgers: ["cola"] } }, pick = (ids: string[], more: Partial<{ rules: SuggestionRules; packed: boolean; avoid: { all: boolean; products: string[] } }> = {}) => pickSuggestions(ids.map(productId => ({ productId })), more.rules ?? rules, sale, more.packed ?? false, more.avoid).map(i => i.id)
  assert.deepEqual(pick(["bacon"]), ["soup", "fries", "cola"])
  assert.deepEqual(pick(["bacon"], { packed: true }), ["fries", "cola", "pie"], "without packaging it stays in")
  assert.deepEqual(pick(["bacon", "small"], { packed: true }), ["cola", "pie", "juice"])
  assert.deepEqual(pick(["tudo"]), ["cola"], "a product without its own history follows its category")
  assert.ok(!pick(["bacon", "combo"]).includes("fries"), "the combo already brings a side")
  assert.deepEqual(pick(["bacon"], { avoid: { all: true, products: [] } }), [])
  assert.ok(!pick(["bacon"], { avoid: { all: false, products: ["cola"] } }).includes("cola"))
  assert.deepEqual(pick([]), [])
  assert.deepEqual(pick(["bacon"], { rules: { ...rules, on: false } }), [])
})
test("a favourite time needs a real part of the orders", () => {
  const peak = peakOf([{ weekday: 5, hour: 19, count: 4 }, { weekday: 5, hour: 20, count: 3 }, { weekday: 2, hour: 12, count: 3 }])!
  assert.equal(peakText(peak), "sexta-feira, entre 19h e 21h")
  assert.equal(peakOf([{ weekday: 1, hour: 12, count: 3 }]), null)
  assert.equal(peakOf([1, 2, 3, 4, 5, 6, 7].map(weekday => ({ weekday, hour: 12, count: 2 }))), null)
})
test("value bands follow the RFM limits", () => {
  const limits = { often: 4, spentCents: 30_000 }
  assert.deepEqual([bandOf(1, 5_000, limits), bandOf(2, 15_000, limits), bandOf(4, 30_000, limits)], ["once-low", "some-middle", "often-high"])
})
