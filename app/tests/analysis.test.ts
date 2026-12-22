import assert from "node:assert/strict"
import test from "node:test"
import { activeHours, averageTicket, grossContribution, margin, previousPeriod, productCsv, productView, share, sumProducts, verdict, weekdayCount,
  type ProductSales } from "../src/analysis.ts"

const row = (name: string, change: Partial<ProductSales>): ProductSales => ({ id: name, name, units: 1, canceled: 0, gross: 1000, discounts: 0, reversals: 0,
  recorded: 0, estimated: 0, estimatedUnits: 0, missingUnits: 0, approximateUnits: 0, ...change })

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
  assert.deepEqual(productView(rows, "low").map(r => r.name), ["Prejuízo", "Justo"])
  assert.deepEqual(productView(rows, "gaps").map(r => r.name).sort(), ["Justo", "Prejuízo", "Sem custo"])
  assert.equal(margin(sumProducts(rows)), null)
  const csv = productCsv([{ ...good, name: "=Bom" }, gap]).split("\r\n")
  assert.equal(csv[1], "'=Bom;1;0;10;1;0,5;8,5;3;0;5,5;64,7;0;0;0")
  assert.equal(csv[2].split(";")[10], "")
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
