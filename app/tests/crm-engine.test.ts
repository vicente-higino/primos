import assert from "node:assert/strict"
import test from "node:test"
import { cashbackFor, evaluate, extras, freeDeliveryGap, judge, pointsFor, stampsFor, yearlyWindow, type Candidate, type Facts, type Line, type Shopper } from "../src/crm/engine.ts"
import { always, describe, everyItem, standing, type Benefit, type CashbackProgram, type Condition, type Names, type PointsProgram, type Promotion, type Reward, type Rules, type Selector, type StampCard } from "../src/crm/offers.ts"

const of = (part: Partial<Selector>): Selector => ({ ...everyItem, ...part })
const line = (id: string, category: string, unitCents: number, units = 1, options: Line["options"] = []): Line => ({ id, productId: id, category, name: id, units, unitCents, options })
const burger = line("burger", "Sanduíches", 2_000, 2), fries = line("fries", "Porções", 1_200), drink = line("drink", "Bebidas", 600)
const pizza = line("pizza", "Pizzas", 5_000, 1, [{ label: "Calabresa", cents: 400 }, { label: "Borda recheada", cents: 800 }])
const shopper: Shopper = { id: 1, tags: [3], segments: [7], tier: "ouro", enrolled: true, purchases: 4, spentCents: 20_000, firstOn: "2025-02-10", lastOn: "2027-11-01", registeredOn: "2025-01-05", birthday: { day: 29, month: 2 } }
const facts = (part: Partial<Facts> = {}): Facts => ({ source: "Counter", type: "Pickup", method: null, areaId: null, day: "2027-12-01", weekday: 3, minute: 19 * 60, customer: shopper, ...part })
const when = (...items: Condition[]): Rules => ({ all: true, groups: [{ all: true, items }] })
let next = 1
const promo = (benefits: Benefit | Benefit[], part: Partial<Promotion> = {}, more: Partial<Candidate> = {}): Candidate => ({ offerId: next++, version: 1, kind: "promotion", name: "P" + next, points: 0, chosen: false,
  def: { text: "", internal: "", trigger: "auto", priority: 0, combine: "together", group: "", rules: always, limits: {}, ...part, benefits: [benefits].flat() }, ...more })
const price = (lines: Line[], candidates: Candidate[], part: Partial<Parameters<typeof evaluate>[0]> = {}) => {
  const result = evaluate({ lines, feeCents: 0, facts: facts(), candidates, ...part })
  // True for every calculation, whatever the offers.
  for (const l of result.lines) assert.ok(l.discount >= 0 && l.cashback >= 0 && l.discount + l.cashback <= l.gross, "line " + l.id)
  assert.ok(result.totalCents >= 0 && result.feeDiscountCents <= result.feeCents)
  assert.equal(result.totalCents, result.itemsCents - result.discountCents - result.cashbackCents + result.feeCents - result.feeDiscountCents)
  assert.equal(result.lines.reduce((sum, l) => sum + l.discount, 0), result.discountCents)
  assert.equal(result.applied.reduce((sum, a) => sum + a.itemCents, 0) + result.manualCents, result.discountCents)
  for (const a of result.applied) assert.equal(Object.values(a.lines).reduce((x, y) => x + y, 0), a.itemCents)
  assert.deepEqual(evaluate({ lines, feeCents: 0, facts: facts(), candidates, ...part }), result, "the same input gives the same answer")
  return result
}
const off = (lines: Line[], benefit: Benefit | Benefit[], part: Partial<Promotion> = {}, more: Partial<Parameters<typeof evaluate>[0]> = {}) => price(lines, [promo(benefit, part)], more).discountCents
const names: Names = { product: id => id, method: id => id, area: id => id, tag: String, segment: String, tier: id => id === "ouro" ? "Ouro" : id, offer: String }

test("what is missing for free delivery", () => {
  const free: Benefit = { kind: "delivery", mode: "free", value: 0 }, over = (cents: number, part: Partial<Promotion> = {}, more: Partial<Candidate> = {}) => promo(free, { rules: when({ kind: "subtotal", min: cents }), ...part }, more)
  const gap = (candidates: Candidate[], part: Partial<Parameters<typeof freeDeliveryGap>[0]> = {}) => freeDeliveryGap({ lines: [burger], feeCents: 500, facts: facts({ type: "Delivery", areaId: "perto" }), candidates, ...part })
  assert.equal(gap([over(6_000)]), 2_000)
  assert.equal(gap([over(6_000)], { lines: [burger, line("x", "Bebidas", 1_999)] }), 1, "to the last centavo")
  assert.equal(gap([over(4_000)]), 0); assert.equal(gap([]), null); assert.equal(gap([], { feeCents: 0 }), 0)
  assert.equal(gap([over(9_000), over(6_000)]), 2_000, "the nearest one")
  assert.equal(gap([promo(free, { rules: when({ kind: "subtotal", max: 5_999, not: true }) })]), 2_000)
  assert.equal(gap([promo(free, { rules: when({ kind: "items", of: everyItem, cents: 6_000 }) })]), 2_000)
  assert.equal(gap([over(6_000)], { guard: { minCents: 7_000 } }), 3_000, "the store's own minimum for promotions")
  // Nothing is promised when more items would not be enough, or when it depends on which ones.
  for (const other of [over(6_000, {}, { blocked: "Quantidade esgotada" }), over(6_000, { maxCents: 300 }), over(6_000, { endsOn: "2027-11-30" }), over(6_000, {}, { capCents: 100 }),
    promo({ kind: "delivery", mode: "percent", value: 5_000 }, { rules: when({ kind: "subtotal", min: 6_000 }) }),
    promo(free, { rules: when({ kind: "subtotal", min: 6_000 }, { kind: "area", in: ["longe"] }) }), promo(free, { rules: when({ kind: "subtotal", min: 6_000 }, { kind: "method", in: ["pix"] }) }),
    promo(free, { rules: when({ kind: "subtotal", min: 6_000 }, { kind: "items", of: of({ notCategories: ["Bebidas"] }), cents: 5_000 }) })]) assert.equal(gap([other]), null)
  assert.equal(gap([over(6_000, { combine: "alone" }), promo({ kind: "percent", percent: 2_000, of: everyItem }, { combine: "alone" })]), null, "a larger offer that does not combine wins")
})

test("every kind of discount, in whole centavos", () => {
  assert.equal(off([burger, fries], { kind: "amount", cents: 1_000, of: everyItem }, { rules: when({ kind: "subtotal", min: 5_000 }) }), 1_000)
  assert.equal(off([burger], { kind: "amount", cents: 1_000, of: everyItem }, { rules: when({ kind: "subtotal", min: 5_000 }) }), 0)
  assert.equal(off([drink], { kind: "amount", cents: 1_000, of: everyItem }), 600, "never more than the items")
  assert.equal(off([burger, fries], { kind: "percent", percent: 1_500, of: of({ products: ["burger"] }) }), 600)
  assert.equal(off([burger, fries], { kind: "percent", percent: 1_500, of: of({ categories: ["Porções"] }) }), 180)
  assert.equal(off([burger, fries], { kind: "percent", percent: 1_000, of: of({ notCategories: ["Porções"] }) }), 400)
  assert.equal(off([burger], { kind: "price", cents: 1_500, of: everyItem }), 1_000)
  assert.equal(off([burger], { kind: "price", cents: 2_500, of: everyItem }), 0, "a fixed price never raises one")
  assert.equal(off([burger], { kind: "amount", cents: 300, of: of({ products: ["burger"] }), each: true }), 600)
  // Buy two burgers, one drink free. Buy three pay two. Second at half price. Cheapest free.
  assert.equal(off([burger, drink], { kind: "buyGet", buy: of({ products: ["burger"] }), units: 2, get: of({ categories: ["Bebidas"] }), gets: 1, percent: 10_000 }), 600)
  assert.equal(off([line("a", "Pizzas", 4_000), line("b", "Pizzas", 5_000), line("c", "Pizzas", 3_000)], { kind: "buyGet", buy: everyItem, units: 2, get: everyItem, gets: 1, percent: 10_000 }), 3_000)
  assert.equal(off([line("a", "Pizzas", 4_000, 7)], { kind: "buyGet", buy: everyItem, units: 2, get: everyItem, gets: 1, percent: 10_000 }), 8_000, "two full sets of seven")
  assert.equal(off([burger], { kind: "buyGet", buy: everyItem, units: 1, get: everyItem, gets: 1, percent: 5_000 }), 1_000)
  assert.equal(off([burger], { kind: "buyGet", buy: everyItem, units: 2, get: everyItem, gets: 1, percent: 10_000 }), 0)
  assert.equal(off([line("a", "X", 1_000, 4)], { kind: "percent", percent: 2_000, of: of({ categories: ["X"] }), minUnits: 4 }), 800)
  assert.equal(off([line("a", "X", 1_000, 3)], { kind: "percent", percent: 2_000, of: of({ categories: ["X"] }), minUnits: 4 }), 0)
  const steps: Benefit = { kind: "steps", of: everyItem, by: "cents", steps: [{ from: 5_000, percent: 500 }, { from: 10_000, percent: 1_000 }, { from: 15_000, percent: 1_500 }] }
  assert.deepEqual([4_999, 5_000, 10_000, 20_000].map(v => off([line("a", "X", v)], steps)), [0, 250, 1_000, 3_000])
  assert.equal(off([burger, fries, drink], { kind: "bundle", cents: 3_000, parts: [{ of: of({ products: ["burger"] }), units: 1 }, { of: of({ products: ["fries"] }), units: 1 }, { of: of({ products: ["drink"] }), units: 1 }] }), 800)
  assert.equal(off([pizza], { kind: "option", options: ["borda recheada"], of: everyItem, units: 1, percent: 10_000 }), 800)
  assert.equal(off([pizza], { kind: "percent", percent: 1_000, of: of({ options: ["Calabresa"] }) }), 500)
})

test("delivery is discounted once and never below zero", () => {
  const trip = { feeCents: 800, facts: facts({ type: "Delivery", areaId: "centro" }) }
  const free = promo({ kind: "delivery", mode: "free", value: 0 }), half = promo({ kind: "delivery", mode: "percent", value: 5_000 })
  assert.equal(price([burger], [free], trip).totalCents, 4_000)
  assert.equal(price([burger], [free, half], trip).feeDiscountCents, 800)
  assert.equal(price([burger], [promo({ kind: "delivery", mode: "fixed", value: 300 })], trip).feeDiscountCents, 500)
  assert.equal(price([burger], [promo({ kind: "delivery", mode: "amount", value: 2_000 })], trip).feeDiscountCents, 800)
  assert.match(price([burger], [free]).excluded[0].reason, /Só para entregas/)
})

test("offers combine, exclude and compete by a fixed rule", () => {
  const ten = promo({ kind: "percent", percent: 1_000, of: everyItem }, { combine: "alone" }), five = promo({ kind: "amount", cents: 500, of: everyItem }), fixed = promo({ kind: "amount", cents: 300, of: everyItem })
  const combined = price([burger], [ten, five, fixed])
  assert.deepEqual([combined.discountCents, combined.applied.length], [800, 2], "two that combine beat one that does not")
  assert.match(combined.excluded[0].reason, /Não combina/)
  assert.deepEqual(price([burger], [ten, fixed]).applied.map(a => a.offerId), [ten.offerId])
  const g1 = promo({ kind: "percent", percent: 500, of: everyItem }, { combine: "group", group: "semana" }), g2 = promo({ kind: "percent", percent: 2_000, of: everyItem }, { combine: "group", group: "semana" })
  assert.deepEqual(price([burger], [g1, g2]).applied.map(a => a.offerId), [g2.offerId])
  // One unit receives one item offer. The order of the list does not matter.
  const a = promo({ kind: "percent", percent: 5_000, of: of({ products: ["burger"] }) }, { priority: 5 }), b = promo({ kind: "price", cents: 100, of: of({ products: ["burger"] }) })
  assert.equal(price([burger], [a, b]).discountCents, 2_000)
  assert.equal(price([burger], [b, a]).discountCents, 2_000)
  assert.match(price([burger], [a, b]).excluded[0].reason, /já receberam/)
  // Item offers first, then the whole order over what is left: 40,00 − 20,00, then 10%.
  assert.equal(price([burger], [promo({ kind: "percent", percent: 1_000, of: everyItem }), a]).discountCents, 2_200)
})

test("maximums, budgets, safeguards and staff discounts", () => {
  assert.equal(off([burger], { kind: "percent", percent: 5_000, of: everyItem }, { maxCents: 700 }), 700)
  assert.equal(price([burger], [promo({ kind: "percent", percent: 5_000, of: everyItem }, {}, { capCents: 150 })]).discountCents, 150)
  assert.match(price([burger], [promo({ kind: "percent", percent: 5_000, of: everyItem }, {}, { capCents: 0 })]).excluded[0].reason, /Orçamento/)
  const guarded = price([burger, fries], [promo({ kind: "percent", percent: 9_000, of: everyItem })], { guard: { maxPercent: 2_000 } })
  assert.equal(guarded.discountCents, 1_040)
  assert.equal(guarded.notes.length, 1)
  assert.equal(price([burger, fries], [promo({ kind: "percent", percent: 1_000, of: everyItem })], { guard: { exclude: of({ products: ["burger"] }) } }).discountCents, 120)
  const manual = price([burger], [promo({ kind: "amount", cents: 1_000, of: everyItem })], { manual: { percent: 1_000, reason: "Atraso" } })
  assert.deepEqual([manual.manualCents, manual.totalCents], [300, 2_700])
  assert.equal(price([drink], [], { manual: { cents: 99_999, reason: "Teste" } }).totalCents, 0)
})

test("cashback pays items only, within its rules", () => {
  const rules = { minCents: 2_000, percent: 5_000, withOffers: false, methods: [] as string[] }, use = { offerId: 90, version: 1, name: "Cashback", available: 5_000, asked: 5_000, rules }
  const trip = { feeCents: 800, facts: facts({ type: "Delivery" }) }
  assert.deepEqual([price([burger], [], { ...trip, cashback: use }).cashbackCents, price([burger], [], { ...trip, cashback: use }).totalCents], [2_000, 2_800])
  assert.equal(price([burger], [], { cashback: { ...use, available: 350 } }).cashbackCents, 350)
  assert.equal(price([drink], [], { cashback: use }).cashbackCents, 0)
  const five = promo({ kind: "amount", cents: 500, of: everyItem })
  assert.match(price([burger], [five], { cashback: use }).excluded[0].reason, /não combina/)
  assert.equal(price([burger], [five], { cashback: { ...use, rules: { ...rules, withOffers: true } } }).cashbackCents, 1_750)
})

test("conditions: dates, hours past midnight, birthdays and people", () => {
  const ok = (c: Condition | Rules, part: Partial<Facts> = {}, lines = [burger]) => judge("groups" in c ? c : when(c), facts(part), lines).ok
  const night: Condition = { kind: "hours", from: "22:00", to: "02:00" }
  assert.deepEqual([21 * 60 + 59, 22 * 60, 23 * 60 + 59, 0, 119, 120].map(minute => ok(night, { minute })), [false, true, true, true, true, false])
  // Saturday 1h still belongs to Friday's night.
  const friday = when({ kind: "weekday", in: [5] }, night)
  assert.ok(ok(friday, { weekday: 6, minute: 60 }))
  assert.ok(!ok(friday, { weekday: 5, minute: 60 }))
  assert.ok(ok(friday, { weekday: 5, minute: 22 * 60 }))
  assert.equal(ok({ kind: "hours", from: "18:00", to: "20:00" }, { minute: 20 * 60 }), false)
  // 29 February: on the 28th in common years, on the 29th in leap ones. Windows cross the year.
  assert.equal(yearlyWindow(2, 29, 0, 0, "2027-02-28"), "2027-02-28")
  assert.equal(yearlyWindow(2, 29, 0, 0, "2028-02-28"), null)
  assert.equal(yearlyWindow(2, 29, 0, 0, "2028-02-29"), "2028-02-29")
  assert.equal(yearlyWindow(1, 2, 7, 0, "2027-12-28"), "2028-01-02")
  assert.equal(yearlyWindow(12, 30, 0, 7, "2028-01-03"), "2027-12-30")
  assert.ok(ok({ kind: "birthday", before: 0, after: 6 }, { day: "2027-03-05" }) && !ok({ kind: "birthday", before: 0, after: 4 }, { day: "2027-03-05" }))
  assert.ok(!ok({ kind: "anniversary", of: "purchase", before: 0, after: 0 }, { day: "2025-02-10" }), "the first purchase is not its own anniversary")
  assert.ok(ok({ kind: "anniversary", of: "purchase", before: 0, after: 0 }, { day: "2026-02-10" }))
  assert.ok(ok({ kind: "away", days: 30 }) && !ok({ kind: "away", days: 31 }))
  assert.ok(ok({ kind: "tier", in: ["ouro"] }) && ok({ kind: "tag", in: [3] }) && ok({ kind: "segment", in: [7] }) && !ok({ kind: "first" }))
  for (const c of [{ kind: "tier", in: ["ouro"] }, { kind: "first" }, { kind: "birthday", before: 1, after: 1 }, { kind: "away", days: 1 }] as Condition[]) assert.ok(!ok(c, { customer: null }), c.kind)
  assert.ok(ok({ kind: "weekday", in: [1, 2], not: true }))
  assert.ok(ok({ all: false, groups: [{ all: true, items: [{ kind: "first" }] }, { all: false, items: [{ kind: "tag", in: [9] }, { kind: "source", in: ["Counter"] }] }] }))
  assert.ok(!ok({ kind: "method", in: ["pix"] }) && ok({ kind: "method", in: ["pix"] }, { method: "pix" }))
  assert.match(price([burger], [promo({ kind: "amount", cents: 100, of: everyItem }, { rules: when({ kind: "tier", in: ["prata"] }) })], { facts: facts({ customer: null }) }).excluded[0].reason, /Identifique/)
  assert.equal(standing("active", { startsOn: "2027-12-02" }, "2027-12-01"), "scheduled")
  assert.equal(standing("active", { endsOn: "2027-11-30" }, "2027-12-01"), "expired")
})

const earning = { rules: always, of: everyItem, minCents: 0, includeFee: false, includeDiscounted: true, includeCashback: false, whenRedeeming: true, methods: [], rounding: "down" as const, holdDays: 0, enrolled: false }
test("points, cashback and stamps follow what was really paid", () => {
  const points: PointsProgram = { ...earning, term: "pontos", earn: { mode: "amount", cents: 100, points: 1 }, welcome: 0 }
  const plain = price([burger, fries], []), none = extras([]), all = { paid: 5_200, total: 5_200 }
  const got = (p: Partial<PointsProgram> = {}, money = all, extra = none, tier = 100, priced = plain, f = facts()) => pointsFor({ ...points, ...p }, [burger, fries], priced, f, money, extra, tier)
  assert.deepEqual([got(), got({ earn: { mode: "order", points: 10 } }), got({ earn: { mode: "items", points: 3 } }), got({ of: of({ products: ["fries"] }) }), got({ maxPerOrder: 20 }), got({ minCents: 6_000 })], [52, 10, 9, 12, 20, 0])
  assert.deepEqual([got({}, { paid: 2_600, total: 5_200 }), got({}, { paid: 0, total: 5_200 }), got({}, all, none, 150), got({}, all, extras([{ benefits: [{ kind: "points", factor: 200, bonus: 5 }] }]))], [26, 0, 78, 109])
  const odd = { earn: { mode: "amount", cents: 300, points: 1 } as const }
  assert.deepEqual([got(odd), got({ ...odd, rounding: "nearest" }), got({ ...odd, rounding: "up" })], [17, 17, 18])
  assert.equal(got({}, all, none, 100, plain, facts({ customer: null })), 0)
  const cut = price([burger, fries], [promo({ kind: "percent", percent: 5_000, of: of({ products: ["burger"] }) })])
  assert.deepEqual([got({}, all, none, 100, cut), got({ includeDiscounted: false }, all, none, 100, cut)], [32, 12])
  const back: CashbackProgram = { ...earning, percent: 500, cents: 0, first: 0, use: { minCents: 0, percent: 10_000, withOffers: true, methods: [] } }
  const cash = (p: Partial<CashbackProgram> = {}, money = all) => cashbackFor({ ...back, ...p }, [burger, fries], plain, facts(), money, none)
  assert.deepEqual([cash(), cash({ cents: 100 }), cash({ maxPerOrder: 200 }), cash({}, { paid: 1_300, total: 5_200 })], [260, 360, 200, 65])
  // Paying with cashback earns nothing on that part, so it never feeds itself.
  const paidWith = price([burger], [], { cashback: { offerId: 1, version: 1, name: "", available: 4_000, asked: 4_000, rules: back.use } })
  assert.deepEqual([paidWith.totalCents, cashbackFor(back, [burger], paidWith, facts(), { paid: 0, total: 0 }, none)], [0, 0])
  const card: StampCard = { text: "", of: of({ products: ["burger"] }), rules: always, needed: 10, perUnit: true, minCents: 0, rewardId: 1, repeat: true, carry: true, enrolled: false }
  const stamps = (p: Partial<StampCard> = {}, money = all, priced = plain) => stampsFor({ ...card, ...p }, [burger, fries], priced, facts(), money)
  assert.deepEqual([stamps(), stamps({ perUnit: false }), stamps({ maxPerOrder: 1 }), stamps({}, { paid: 2_600, total: 5_200 }), stamps({}, { paid: 0, total: 5_200 })], [2, 1, 1, 1, 0])
  const free = price([burger, fries], [promo({ kind: "buyGet", buy: of({ products: ["burger"] }), units: 1, get: of({ products: ["burger"] }), gets: 1, percent: 10_000 })])
  assert.equal(stamps({}, all, free), 1, "a free unit earns no stamp")
})

test("a reward asked for says why it does not apply, and summaries read as sentences", () => {
  const reward: Candidate = { ...promo({ kind: "percent", percent: 10_000, of: of({ products: ["drink"] }) }), kind: "reward", chosen: true, def: { text: "", instructions: "", points: 100, combine: "together", rules: always, benefits: [{ kind: "percent", percent: 10_000, of: of({ products: ["drink"] }) }], limits: {} } satisfies Reward }
  assert.match(price([burger], [reward]).excluded[0].reason, /Nenhum item/)
  assert.equal(price([burger, drink], [reward]).discountCents, 600)
  const text = describe("promotion", { text: "", internal: "", trigger: "auto", priority: 0, combine: "together", group: "", maxCents: 2_000, limits: { perCustomer: 1 },
    rules: when({ kind: "weekday", in: [1, 2, 3, 4] }, { kind: "hours", from: "18:00", to: "20:00" }, { kind: "tier", in: ["ouro"] }), benefits: [{ kind: "percent", percent: 1_500, of: of({ categories: ["hambúrgueres"] }) }] }, names)
  assert.equal(text.replaceAll("\u00a0", " "), "De segunda a quinta, das 18:00 às 20:00 e cliente Ouro: 15% de desconto em hambúrgueres, limitado a R$ 20,00 por pedido, 1 uso por cliente.")
})

test("random orders and offers never break the totals", () => {
  let seed = 7
  const random = (n: number) => { seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648; return seed % n }
  const cats = ["A", "B", "C"]
  for (let round = 0; round < 1_500; round++) {
    const lines = Array.from({ length: 1 + random(5) }, (_, i) => line("l" + i, cats[random(3)], 1 + random(9_000), 1 + random(6), random(2) ? [{ label: "X", cents: random(500) }] : []))
    const select = () => random(2) ? everyItem : of({ categories: [cats[random(3)]] })
    const benefit = (): Benefit => [
      () => ({ kind: "percent", percent: random(10_001), of: select() }), () => ({ kind: "amount", cents: random(5_000), of: select(), each: !!random(2) }), () => ({ kind: "price", cents: random(5_000), of: select() }),
      () => ({ kind: "buyGet", buy: select(), units: 1 + random(3), get: select(), gets: 1 + random(2), percent: random(10_001) }), () => ({ kind: "bundle", cents: random(9_000), parts: [{ of: select(), units: 1 }, { of: select(), units: 1 + random(2) }] }),
      () => ({ kind: "steps", of: select(), by: random(2) ? "cents" : "units", steps: [{ from: random(9), percent: random(10_001) }] }), () => ({ kind: "option", options: ["x"], of: select(), units: 1 + random(3), percent: 10_000 }), () => ({ kind: "delivery", mode: "percent", value: random(10_001) }),
    ][random(8)]() as Benefit
    const combine = () => (["alone", "group", "together"] as const)[random(3)]
    price(lines, Array.from({ length: random(7) }, () => promo(benefit(), { combine: combine(), group: "g" + random(2), priority: random(3), ...(random(4) ? {} : { maxCents: 1 + random(900) }) })), { feeCents: random(1_500), facts: facts({ type: "Delivery" }),
      ...(random(3) ? {} : { manual: { percent: random(10_001), reason: "x" } }), ...(random(3) ? {} : { guard: { maxPercent: random(10_001) } }),
      ...(random(2) ? {} : { cashback: { offerId: 1, version: 1, name: "", available: random(9_000), asked: random(9_000), rules: { minCents: 0, percent: random(10_001), withOffers: true, methods: [] } } }) })
  }
})
