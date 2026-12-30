import assert from "node:assert/strict"
import test from "node:test"
import { waitLimits, waitOf } from "../src/whatsapp/model.ts"

test("a wait is said in minutes, hours and days, and stands out after 5 and 15 minutes", () => {
  const now = Date.parse("2026-12-29T20:00:00.000Z"), after = (minutes: number) => waitOf(new Date(now - minutes * 60_000).toISOString(), now)
  for (const [minutes, text] of [[-3, "menos de 1 min"], [0.9, "menos de 1 min"], [1, "1 min"], [3.9, "3 min"], [59, "59 min"], [60, "1 h"], [65, "1 h 5 min"], [23 * 60 + 59, "23 h 59 min"], [24 * 60 + 5, "24 h"], [47 * 60, "47 h"], [72 * 60, "3 dias"]] as const) assert.equal(after(minutes).text, "Aguardando há " + text)
  assert.deepEqual([4.9, waitLimits.long, 14.9, waitLimits.late, 900].map(m => after(m).level), ["new", "long", "long", "late", "late"])
})
