import assert from "node:assert/strict"
import test from "node:test"
import { bankClosed, choices, defaultPayments, feeBack, feeOf, fits, percentUnits, settlementDay } from "../src/payments.ts"

test("percentage fees round half up to the centavo and the fixed part is added after", () => {
  const rule = (percent: string, fixedCents = 0) => ({ percent: percentUnits(percent)!, fixedCents })
  assert.equal(feeOf(10_000, rule("2,5")), 250)
  assert.equal(feeOf(100, rule("0,5")), 1) // 0.5 centavo
  assert.equal(feeOf(99, rule("0,5")), 0) // 0.495
  assert.equal(feeOf(1_990, rule("3,19", 40)), 103) // 63.481 → 63 + 40
  assert.equal(feeOf(3_333, rule("0")), 0)
  assert.equal(feeOf(30, rule("0", 50)), 30) // never above the payment
  assert.equal(feeOf(99_999_999_999_999, rule("99,9999")), 99_999_900_000_000 - 1)
  // Two halves of a payment are two transactions and may cost a centavo more or less than one.
  assert.equal(feeOf(1_010, rule("2,5")) * 2, 50)
  assert.equal(feeOf(2_020, rule("2,5")), 51)
  for (const bad of ["", "-1", "100,1", "2,55555", "1e3", 2.5]) assert.equal(percentUnits(bad), null)
})

test("partial refunds return the same fee as a single refund", () => {
  const percent = percentUnits("3,19")!
  const parts = [333, 333, 1_324]
  let before = 0, back = 0
  for (const part of parts) { back += feeBack(1_990, percent, before, part); before += part }
  assert.equal(back, feeBack(1_990, percent, 0, 1_990))
  assert.equal(back, feeOf(1_990, { percent, fixedCents: 0 }))
})

test("settlement days skip weekends and bank holidays only when asked", () => {
  assert.equal(settlementDay("2026-12-22", 1, false), "2026-12-23")
  assert.equal(settlementDay("2026-12-24", 1, true), "2026-12-28") // Christmas on Friday, then the weekend
  assert.equal(settlementDay("2026-12-24", 1, false), "2026-12-25")
  assert.equal(settlementDay("2026-12-19", 0, true), "2026-12-21") // paid on a Saturday
  assert.equal(settlementDay("2026-02-13", 1, true), "2026-02-18") // Carnival Monday and Tuesday
  assert.equal(settlementDay("2026-12-31", 30, false), "2027-01-30")
  for (const day of ["2026-04-03", "2026-06-04", "2026-11-20", "2027-02-09", "2027-03-26"]) assert.equal(bankClosed(day), true, day)
  assert.equal(bankClosed("2026-12-22"), false)
})

test("a method must accept both the channel and the kind of order", () => {
  const [cash, pix, credit] = defaultPayments.methods
  const config = { ...defaultPayments, methods: [cash, { ...pix, phone: false }, { ...credit, delivery: false, roleIds: [7] }] }
  const ids = (source: "Counter" | "Phone" | "WhatsApp", orderType: "Pickup" | "Delivery", role?: { id: number; system?: boolean }) =>
    choices(config, { source, orderType }, role).map(m => m.id)
  assert.deepEqual(ids("Phone", "Pickup"), ["cash", "credit"])
  assert.deepEqual(ids("WhatsApp", "Delivery"), ["cash", "pix"])
  assert.deepEqual(ids("Counter", "Pickup", { id: 2 }), ["cash", "pix"])
  assert.deepEqual(ids("Counter", "Pickup", { id: 2, system: true }), ["cash", "pix", "credit"])
  assert.equal(fits({ ...cash, counter: false }, { source: "Counter", orderType: "Pickup" }), false)
})
