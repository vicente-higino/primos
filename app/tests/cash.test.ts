import { balance } from "../server/balance.ts"
import { Prisma } from "../generated/prisma/client.ts"
import assert from "node:assert/strict"
import test from "node:test"
import { cents, courierTotals } from "../src/cash.ts"
import { permissions } from "../src/staff.ts"
import { permissionList, resolvePermissions } from "../src/permissions.ts"

test("manual entries accept decimal comma and dot without rounding fractional cents", () => {
  assert.equal(cents("0"), 0)
  assert.equal(cents("0,01"), 1)
  assert.equal(cents("12,3"), 1230)
  assert.equal(cents("19.99"), 1999)
  // As people write it: a dot for the thousands.
  assert.equal(cents("1.234,50"), 123450)
  assert.equal(cents("1.000"), 100000)
  assert.equal(cents("12.345.678,9"), 1234567890)
  for (const value of ["1.23,45", "1.2345", "1,234.50", "1234.567", ".500"]) assert.equal(cents(value), null, value)
  assert.equal(cents("999999999999.99"), 99999999999999)
  for (const value of ["", " ", "-1", "1,001", "1e3", "1.", ".2", "1000000000000", null, true, 1]) {
    assert.equal(cents(value), null)
  }
})

test("role permissions resolve from the catalog, ignore unknown names and keep the system role complete", () => {
  assert.deepEqual(resolvePermissions([], true), permissionList)
  assert.deepEqual(resolvePermissions(["cash.operate", "unknown.power", "orders.view"]), ["orders.view", "cash.operate"])
  const access = permissions({ login: "test", role: { id: 2, name: "Caixa" }, permissions: ["orders.view", "cash.operate"] })
  assert.equal(access["cash.operate"], true)
  assert.equal(access["cash.correct"], false)
  assert.equal(access["staff.manage"], false)
})

test("a reversal retains its receipt but removes the original tender from sales and cash", () => {
  const opening = new Prisma.Decimal("40.20")
  const amount = new Prisma.Decimal("19.95")
  const result = balance(opening, [
    { method: "cash", amount, reversedAt: new Date() },
    { method: "pix", amount, reversedAt: null },
    { method: "card", amount, reversedAt: new Date() },
  ], [
    { kind: "deposit", amount: new Prisma.Decimal("20.15") },
    { kind: "withdrawal", amount: new Prisma.Decimal("10.35") },
  ])
  assert.equal(result.correctionCount, 4)
  assert.equal(result.expected.toFixed(2), "50.00")
  assert.equal(result.totals.cash.toNumber(), 0)
  assert.equal(result.totals.card, undefined)
  assert.equal(result.totals.pix.toFixed(2), "19.95")
})

test("offsetting movements still invalidate an earlier count", () => {
  const amount = new Prisma.Decimal("0.01")
  const result = balance(amount, [{ method: "cash", amount, reversedAt: null }], [
    { kind: "withdrawal", amount }, { kind: "deposit", amount },
  ])
  assert.equal(result.correctionCount, 2)
  assert.equal(result.expected.toFixed(2), "0.02")
})

test("refunds affect only their original tender and increment the close guard", () => {
  const result = balance(new Prisma.Decimal(100), [], [], [
    { method: "pix", refund: new Prisma.Decimal("10.95") },
    { method: "cash", refund: new Prisma.Decimal("9.05") },
  ])
  assert.equal(result.expected.toString(), "90.95")
  assert.equal(result.totals.pix.toString(), "-10.95")
  assert.equal(result.correctionCount, 2)
})

test("courier totals group settled receipts per courier and method, leaving out reversals and counter receipts", () => {
  const receipt = (id: number, courier: string | undefined, method: "cash" | "pix" | "card", amount: number, reversed = false) => ({
    id, orderId: "o" + id, number: String(id), courier, method, methodName: { cash: "Dinheiro", pix: "Pix", card: "Cartão" }[method], amount, tendered: amount, recordedBy: "caixa", refunded: false,
    completed: true, paidAt: "2026-12-20T20:00:00.000Z", reversal: reversed ? { actor: "gerente", reason: "teste", at: "2026-12-20T21:00:00.000Z" } : null,
  })
  const totals = courierTotals([
    receipt(1, "Ana", "cash", 10.1), receipt(2, "Ana", "pix", 20.2), receipt(3, "Bruno", "cash", 45),
    receipt(4, "Ana", "cash", 0.1), receipt(5, "Bruno", "card", 5, true), receipt(6, undefined, "cash", 99),
  ])
  assert.deepEqual(totals, [
    { courier: "Bruno", count: 1, total: 4500, methods: { cash: { name: "Dinheiro", amount: 4500 } } },
    { courier: "Ana", count: 3, total: 3040, methods: { cash: { name: "Dinheiro", amount: 1020 }, pix: { name: "Pix", amount: 2020 } } },
  ])
})
