import assert from "node:assert/strict"
import test from "node:test"
import { charge, chargeOnce, ProviderDeclined, providerDeposit } from "../server/payments/provider.ts"
import { simulatedProvider } from "../server/payments/simulator.ts"

const request = (key: string) => ({ key, orderNumber: "1050", amountCents: 4_250, method: "pix" })

test("a charge whose answer was lost is found by its key and never made twice", async () => {
  const bank = simulatedProvider()
  bank.will("lost")
  assert.equal((await chargeOnce(bank.provider, request("a"))).state, "confirmed")
  assert.equal((await chargeOnce(bank.provider, request("a"))).state, "confirmed")
  assert.equal(bank.count(), 1)
})

test("without a certain answer the result is unknown, never refused or paid", async () => {
  const bank = simulatedProvider()
  bank.will("down")
  assert.equal((await chargeOnce(bank.provider, request("a"))).state, "unknown")
  bank.disconnect(true)
  assert.equal((await chargeOnce(bank.provider, request("b"))).state, "unknown")
  bank.disconnect(false)
  bank.will("refused")
  assert.equal((await chargeOnce(bank.provider, request("c"))).state, "refused")
  // An answer about another amount or operation confirms nothing.
  bank.will("confirmed")
  for (const wrong of [{ amountCents: 1 }, { key: "z" }, { confirmedAt: undefined }])
    assert.equal((await chargeOnce({ ...bank.provider, charge: async r => ({ ...await bank.provider.charge(r), ...wrong }) }, request("d" + JSON.stringify(wrong)))).state, "unknown")
})

test("a notice counts only with a valid signature over the bytes received", async () => {
  const bank = simulatedProvider()
  bank.will("waiting")
  assert.equal((await chargeOnce(bank.provider, request("a"))).state, "waiting")
  const { body, signature } = bank.pay("a")
  assert.equal(bank.provider.callback(body, signature)?.state, "confirmed")
  assert.equal(bank.provider.callback(Buffer.from(body.toString().replace("4250", "1")), signature), null)
  assert.equal(bank.provider.callback(body, "0".repeat(64)), null)
  assert.equal(bank.provider.callback(body, ""), null)
})

test("cancellations, refunds and deposits", async () => {
  const bank = simulatedProvider()
  await chargeOnce(bank.provider, request("a"))
  await assert.rejects(bank.provider.cancel("a"), ProviderDeclined)
  const back = await bank.provider.refund("r1", "a", 4_000)
  assert.deepEqual(await bank.provider.refund("r1", "a", 4_000), back)
  await assert.rejects(bank.provider.refund("r2", "a", 251), ProviderDeclined)
  const day = new Date().toISOString().slice(0, 10)
  assert.ok((await bank.provider.deposits(day)).every(d => providerDeposit.safeParse(d).success))
  assert.equal(providerDeposit.safeParse({ reference: "x", grossCents: 100, feeCents: 3, netCents: 98, paidOn: day }).success, false)
  // The shapes have no place for card data, and unknown fields are dropped.
  const parsed = charge.parse({ ...(await bank.provider.find("a"))!, cardNumber: "0000", cvv: "000" })
  assert.ok(!("cardNumber" in parsed) && !("cvv" in parsed))
})
