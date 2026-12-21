import assert from "node:assert/strict"
import test from "node:test"
import { db } from "../server/db.ts"
import { estimate, localMonth, recordEstimate, simulationLimit } from "../server/messaging/ai/provider.ts"
import { isolated } from "./operations.ts"

test("simulation only, fixed point estimates and local month boundary", () => {
  assert.equal(simulationLimit({}), 10_000_000)
  assert.equal(simulationLimit({ PRIMOS_AI_BUDGET_USD: "0.01" }), 10000)
  for (const value of ["-1", "0", "1.001", "NaN", ""])
    assert.throws(() => simulationLimit({ PRIMOS_AI_BUDGET_USD: value }))
  for (const mode of ["live", "off"]) assert.throws(() => simulationLimit({ PRIMOS_AI_MODE: mode }))
  assert.equal(localMonth(new Date("2026-02-01T02:59:59Z")), "2026-01")
  assert.equal(localMonth(new Date("2026-02-01T03:00:00Z")), "2026-02")
  assert.equal(estimate("a", "b", 60).microUsd, 4501)
})

test("concurrent simulations share a cap and retries count once", { skip: !isolated }, async () => {
  const usage = estimate("a", "b", 60)
  const record = (key: string) => db.$transaction(tx => recordEstimate(tx, key, usage, 4501))
  const results = await Promise.allSettled([record("a"), record("b")])
  assert.equal(results.filter(r => r.status === "fulfilled").length, 1)
  const entry = await db.simulatedAiUsage.findFirstOrThrow()
  assert.equal((await record(entry.key)).repeated, true)
  assert.equal(await db.simulatedAiUsage.count(), 1)
  await db.simulatedAiUsage.delete({ where: { key: entry.key } })
})
