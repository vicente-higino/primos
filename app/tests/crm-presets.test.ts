import assert from "node:assert/strict"
import test from "node:test"
import { evaluate } from "../src/crm/engine.ts"
import { describe, type Names } from "../src/crm/offers.ts"
import { presets } from "../src/crm/presets.ts"

test("every model is a readable draft that gives nothing away by itself", () => {
  const names: Names = { product: String, method: String, area: String, tag: String, segment: String, tier: String, offer: String }
  assert.equal(new Set(presets.map(p => p.name)).size, presets.length)
  assert.ok(presets.length >= 30)
  for (const p of presets) {
    const def = p.build()
    assert.ok(def.benefits.length && describe("promotion", def, names).endsWith("."), p.name)
    assert.ok(!JSON.stringify(def).includes("null"), p.name)
    const facts = { source: "Counter" as const, type: "Pickup" as const, method: null, areaId: null, day: "2027-12-01", weekday: 3, minute: 720, customer: null }
    const priced = evaluate({ lines: [{ id: "a", category: "A", name: "A", units: 1, unitCents: 1_000, options: [] }], feeCents: 0, facts, candidates: [{ offerId: 1, version: 1, kind: "promotion", name: p.name, points: 0, chosen: false, def }] })
    // One unit alone reaches none of them, so nobody publishes an amount nobody typed.
    if (!["Happy hour"].includes(p.name)) assert.equal(priced.totalCents, 1_000, p.name)
  }
})
