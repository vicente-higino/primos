import assert from "node:assert/strict"
import test from "node:test"
import { cents } from "../src/cash.ts"
import { permissions } from "../src/staff.ts"

test("manual entries accept decimal comma and dot without rounding fractional cents", () => {
  assert.equal(cents("0"), 0)
  assert.equal(cents("0,01"), 1)
  assert.equal(cents("12,3"), 1230)
  assert.equal(cents("19.99"), 1999)
  assert.equal(cents("999999999999.99"), 99999999999999)
  for (const value of ["", " ", "-1", "1,001", "2.000,00", "1e3", "1.", ".2", "1000000000000", null, true, 1]) {
    assert.equal(cents(value), null)
  }
})

test("staff permissions distinguish preparation, order entry, collection and management", () => {
  const access = (role: Parameters<typeof permissions>[0]["role"]) => permissions({ login: "test", role })
  assert.deepEqual(access("manager"), { manage: true, sell: true, prepare: true, cash: true })
  assert.deepEqual(access("cashier"), { manage: false, sell: true, prepare: false, cash: true })
  assert.deepEqual(access("attendant"), { manage: false, sell: true, prepare: false, cash: false })
  assert.deepEqual(access("kitchen"), { manage: false, sell: false, prepare: true, cash: false })
})
