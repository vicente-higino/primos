import assert from "node:assert/strict"
import test from "node:test"

const kept = new Map<string, string>()
Object.assign(globalThis, { sessionStorage: { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => kept.set(key, value), removeItem: (key: string) => kept.delete(key) } })
const { attemptDone, attemptId } = await import("../src/attempts.ts")

test("a form sent without an answer keeps its id until it is recorded, for some minutes", () => {
  const now = Date.parse("2026-12-30T12:00:00Z"), loss = 'inventory{"action":"waste","id":3,"quantity":"1","reason":"Caiu"}'
  const first = attemptId(loss, now)
  assert.match(first, /^[0-9a-f]{8}-[0-9a-f]{4}-4/)
  assert.equal(attemptId(loss, now + 60_000), first, "the same content again, also after opening the page again")
  assert.notEqual(attemptId(loss.replace('"1"', '"2"'), now), first)
  assert.ok(![...kept.values()].join().includes("Caiu"), "the content is not kept")
  attemptDone(loss, now + 120_000)
  const second = attemptId(loss, now + 121_000)
  assert.notEqual(second, first, "recorded, so the same loss again is another one")
  assert.notEqual(attemptId(loss, now + 121_000 + 4 * 60_000), second, "after three minutes it is taken as something new")
})
