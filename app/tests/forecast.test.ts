import assert from "node:assert/strict"
import test from "node:test"
import { packsText, purchaseLine } from "../src/financial/purchasing.ts"
import { addDays, atNextService, buySoon, estimateText, forecast, nextService, openWeekdays, quantityText, roundUp, shoppingList, withoutForecast,
  type DayUse, type ForecastItem, type ServiceCalendar } from "../src/forecast.ts"

// Tuesday. Service every day, before tonight's last order.
const today = "2026-12-22"
const back = (n: number) => addDays(today, -n)
const every = (count: number) => Array.from({ length: count }, (_, n) => back(count - n))
const calendar: ServiceCalendar = { today, served: every(28), first: back(28), over: false }
const use = (used: number, lost = 0, adjusted = 0): DayUse => ({ used, lost, adjusted })
const steady = (quantity: number, count = 28) => Object.fromEntries(every(count).map(day => [day, use(quantity)]))
const item = (change: Partial<ForecastItem> = {}): ForecastItem => ({ id: 1, name: "Queijo", unit: "g", onHand: 5000, reserved: 0, minimum: 0, incoming: 0,
  coverageDays: null, opened: back(40), days: steady(1000), inRecipes: true, otherUnits: [], ...change })

test("steady use projects days, a date and a purchase for the coverage", () => {
  const result = forecast(item(), calendar, 7)
  assert.equal(result.state, "estimated")
  assert.deepEqual(result.projection!.rate, { typical: 1000, strong: 1000 })
  // 5.000 g cover today and the next four days exactly.
  assert.deepEqual(result.projection!.lasts, [5, 5])
  assert.deepEqual(result.projection!.shortage, [addDays(today, 5), addDays(today, 5)])
  // Today and seven more days use 8.000 g.
  assert.deepEqual(result.purchase, { quantity: 3000, use: 8000, until: addDays(today, 7) })
  assert.equal(result.risk, "coverage")
  assert.equal(forecast(item(), calendar, 3).risk, null)
  assert.equal(forecast(item({ coverageDays: 3 }), calendar, 14).coverage, 3)
})

test("a supplier's delivery time and packs shape what to buy and by when", () => {
  const supplier = { id: 3, name: "Laticínios", leadDays: 2, pack: { unit: "Caixa", size: 2500 } }
  const result = forecast(item({ supplier }), calendar, 7)
  // Today, two days of delivery and seven more use 10.000 g; the missing 5.000 g are two boxes.
  assert.deepEqual(result.purchase, { quantity: 5000, packs: 2, use: 10000, until: addDays(today, 9) })
  assert.equal(result.orderBy, addDays(today, 3))
  assert.equal(forecast(item({ supplier, onHand: 1000 }), calendar, 7).orderBy, today, "already late")
  assert.equal(forecast(item({ supplier: { ...supplier, leadDays: null } }), calendar, 7).orderBy, null)
  // What is made here is not bought.
  assert.deepEqual([forecast(item({ supplier, recipeYield: 100 }), calendar, 7)].map(f => [f.lead, f.purchase!.quantity, f.purchase!.packs]), [[0, 3000, undefined]])

  const list = shoppingList([forecast(item({ id: 1, name: "Sal", supplier: null }), calendar, 7), forecast(item({ id: 2, supplier }), calendar, 7),
    forecast(item({ id: 4, name: "Massa", supplier, recipeYield: 10 }), calendar, 7), forecast(item({ id: 5, name: "Cheio", supplier, onHand: 90000 }), calendar, 7)])
  assert.deepEqual(list.map(g => [g.supplier?.id ?? null, g.items.map(i => i.id)]), [[3, [2]], [null, [1]]])
  assert.deepEqual(purchaseLine(2, 5000, "g", supplier.pack), { ingredientId: 2, unit: "Caixa", packs: "2", perPack: "2500" })
  assert.deepEqual(purchaseLine(2, 1250, "g"), { ingredientId: 2, unit: "Quilograma", packs: "1,25", perPack: "1000" })
  assert.deepEqual(purchaseLine(2, 7, "un"), { ingredientId: 2, unit: "Unidade", packs: "7", perPack: "1" })
  assert.equal(packsText(2, { unit: "Caixa", size: 24 }, "un"), "2 caixas de 24")
  assert.equal(packsText(2, { unit: "Quilograma", size: 1000 }, "g"), "")
})

test("busy days make a range instead of one exact answer", () => {
  const days = Object.fromEntries(every(28).map((day, n) => [day, use(n % 4 ? 800 : 1600)]))
  const { projection } = forecast(item({ days }), calendar, 7)
  assert.deepEqual(projection!.rate, { typical: 1000, strong: 1600 })
  assert.deepEqual(projection!.lasts, [3, 5])
  assert.equal(forecast(item({ days, onHand: 1200 }), calendar, 7).risk, "maybe")
  assert.equal(forecast(item({ days, onHand: 900 }), calendar, 7).risk, "next")
})

test("zero consumption has no shortage date and buys only up to the minimum", () => {
  const idle = forecast(item({ days: {}, minimum: 100 }), calendar, 7)
  assert.equal(idle.state, "idle")
  assert.equal(idle.projection, null)
  assert.equal(idle.purchase, null)
  assert.equal(idle.risk, null)
  const low = forecast(item({ days: {}, onHand: 40, minimum: 100 }), calendar, 7)
  assert.equal(low.risk, "minimum")
  assert.deepEqual(low.purchase, { quantity: 60, use: null, until: null })
  assert.equal(withoutForecast([idle]).length, 0)
})

test("reservations come out of the balance once, and count as part of today", () => {
  const result = forecast(item({ onHand: 3000, reserved: 600, days: { ...steady(1000), [today]: use(300) } }), calendar, 7)
  assert.equal(result.available, 2400)
  assert.equal(result.projection!.restOfToday, 100)
  // 100 g left for today, then two full days.
  assert.deepEqual(result.projection!.lasts, [3, 3])
  assert.equal(result.purchase!.use, 7100)
  // A slower or finished day never gives stock back.
  assert.equal(forecast(item({ reserved: 4000 }), calendar, 7).projection!.restOfToday, 0)
})

test("negative availability asks for the shortfall; a negative balance asks for a count", () => {
  const short = forecast(item({ onHand: 500, reserved: 900 }), calendar, 7)
  assert.equal(short.available, -400)
  assert.equal(short.risk, "out")
  assert.deepEqual(short.projection!.lasts, [0, 0])
  // Today still needs 100 g beyond the reservations, plus seven days and the 400 g already promised.
  assert.equal(short.purchase!.quantity, 7500)
  const wrong = forecast(item({ onHand: -500 }), calendar, 7)
  assert.equal(wrong.state, "unreliable")
  assert.deepEqual(wrong.doubts, ["negative"])
  assert.equal(wrong.projection, null)
  assert.equal(wrong.purchase, null)
  assert.equal(wrong.risk, "out")
})

test("incomplete history gives no estimate", () => {
  // Control began six days ago, on a partial day: five complete days.
  const recent = forecast(item({ opened: back(6), days: { ...steady(1000, 5), [back(6)]: use(90000) }, onHand: 10, minimum: 50 }), calendar, 7)
  assert.equal(recent.state, "insufficient")
  assert.equal(recent.history.days, 5)
  assert.equal(recent.history.used, 5000)
  assert.equal(recent.projection, null)
  assert.equal(recent.risk, "minimum")
  assert.deepEqual(recent.purchase, { quantity: 40, use: null, until: null })
  assert.deepEqual(withoutForecast([recent]), [recent])
  // Enough days, but used on two of them.
  assert.equal(forecast(item({ days: { [back(3)]: use(5), [back(9)]: use(5) } }), calendar, 7).state, "insufficient")
  assert.equal(forecast(item({ days: {} }), { ...calendar, served: [], first: today }, 7).state, "insufficient")
})

test("one unusual sale is limited; frequent ones make the estimate unreliable", () => {
  const party = { ...steady(1000), [back(4)]: use(40000) }
  const result = forecast(item({ days: party }), calendar, 7)
  assert.equal(result.state, "estimated")
  assert.deepEqual(result.history.spikes, [{ day: back(4), quantity: 40000, counted: 3000 }])
  assert.equal(result.history.used, 67000)
  assert.ok(result.projection!.rate.typical < 1100)
  const wild = Object.fromEntries(every(28).map((day, n) => [day, use(n % 4 ? 100 : 5000)]))
  const irregular = forecast(item({ days: wild }), calendar, 7)
  assert.equal(irregular.state, "unreliable")
  assert.deepEqual(irregular.doubts, ["irregular"])
  assert.equal(irregular.history.spikes.length, 0)
  assert.equal(irregular.projection!.rate.typical, 1325)
})

test("waste counts as use; counts and manual exits question it instead", () => {
  const wasted = Object.fromEntries(every(28).map(day => [day, use(900, 100)]))
  assert.equal(forecast(item({ days: wasted }), calendar, 7).projection!.rate.typical, 1000)
  const counted = { ...steady(1000), [back(2)]: use(1000, 0, 9000) }
  const doubted = forecast(item({ days: counted }), calendar, 7)
  assert.deepEqual(doubted.doubts, ["adjusted"])
  assert.equal(doubted.projection!.rate.typical, 1000)
  // Stock that only leaves by counting is not an unused ingredient.
  assert.equal(forecast(item({ days: { [back(2)]: use(0, 0, 50) } }), calendar, 7).state, "unreliable")
  // A return never makes a day negative.
  assert.equal(forecast(item({ days: { ...steady(1000), [back(2)]: use(-5) } }), calendar, 7).history.uses, 27)
})

test("missing or split recipe mappings are named", () => {
  const removed = forecast(item({ inRecipes: false }), calendar, 7)
  assert.equal(removed.state, "unreliable")
  assert.equal(removed.projection, null)
  assert.equal(forecast(item({ inRecipes: false, days: {} }), calendar, 7).state, "idle")
  const split = forecast(item({ otherUnits: ["un"] }), calendar, 7)
  assert.equal(split.state, "unreliable")
  assert.ok(split.projection)
})

test("closed weekdays are skipped and a finished day moves on to the next service", () => {
  // No orders on Wednesdays.
  const served = calendar.served.filter(day => new Date(day + "T00:00:00Z").getUTCDay() !== 3)
  const closed = { ...calendar, served }
  assert.equal(openWeekdays(closed)[3], false)
  assert.equal(nextService(closed), today)
  assert.equal(nextService({ ...closed, over: true }), "2026-12-24")
  const days = Object.fromEntries(served.map(day => [day, use(1000)]))
  const result = forecast(item({ days, onHand: 900 }), { ...closed, over: true }, 7)
  assert.equal(result.risk, "next")
  assert.deepEqual(result.projection!.shortage, ["2026-12-24", "2026-12-24"])
  // Waste recorded on a closed day belongs to the day before it.
  assert.equal(forecast(item({ days: { ...days, "2026-12-16": use(0, 500) } }), closed, 7).history.days, served.length)
})

test("an open purchase lowers the suggestion but not the risk", () => {
  const result = forecast(item({ onHand: 500, incoming: 20000 }), calendar, 7)
  assert.equal(result.purchase, null)
  assert.equal(result.risk, "next")
})

test("long supplies stop at the horizon", () => {
  assert.deepEqual(forecast(item({ onHand: 900000 }), calendar, 30).projection!.shortage, [null, null])
})

test("the list puts the most urgent first and the warning keeps the next service", () => {
  const make = (id: number, change: Partial<ForecastItem>) => forecast(item({ id, name: "I" + id, ...change }), calendar, 7)
  const list = [make(1, { days: {}, onHand: 1, minimum: 2 }), make(2, { onHand: 6000 }), make(3, { onHand: 5000 }), make(4, { onHand: 0 }), make(5, { onHand: 100 }), make(6, { onHand: 99999 })]
  assert.deepEqual(buySoon(list).map(i => i.id), [4, 5, 3, 2, 1])
  assert.deepEqual(atNextService(list).map(i => i.id), [4, 5])
})

test("units: exact balances, rounded estimates, and no conversion between kinds", () => {
  assert.equal(quantityText(1500, "g"), "1,5 kg")
  assert.equal(quantityText(12345.678, "g"), "12,345678 kg")
  assert.equal(quantityText(-2500, "ml"), "-2,5 L")
  assert.equal(quantityText(999.5, "ml"), "999,5 ml")
  assert.equal(quantityText(1500, "un"), "1.500 un")
  assert.equal(quantityText(2, "porção"), "2 porção")
  assert.equal(estimateText(1234, "g"), "1,2 kg")
  assert.equal(estimateText(0.3333, "un"), "0,33 un")
  assert.deepEqual([0, 0.2, 7, 47, 101, 1234, 3000, 0.1 + 0.2 + 99.7].map(roundUp), [0, 1, 7, 47, 110, 1300, 3000, 100])
  // Fractions of a unit add up without floating-point dust.
  assert.equal(forecast(item({ unit: "un", onHand: 0.3, reserved: 0.1 }), calendar, 7).available, 0.2)
})
