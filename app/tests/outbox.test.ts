import assert from "node:assert/strict"
import test from "node:test"
import { z } from "zod"
import { afterSteps, stepId, type StoredStep } from "../src/outbox.ts"

const now = 1_000_000
const step = (action: StoredStep["action"], version: number, fields: Partial<StoredStep> = {}): StoredStep =>
  ({ id: stepId(), owner: { login: "ana", device: "d1" }, action, orderId: "a", number: "1", version, createdAt: now, status: "pending", ...fields })
const road = { state: "dispatched", version: 3 } as const

test("ids are valid UUIDs without crypto.randomUUID", () => {
  const ids = Array.from({ length: 200 }, stepId)
  for (const id of ids) assert.ok(z.uuid().safeParse(id).success, id)
  assert.equal(new Set(ids).size, ids.length)
})

test("an unsent failure opens the return at the version it will leave", () => {
  const failed = step("fail", 3), back = step("return", 4)
  assert.deepEqual(afterSteps(road, [failed], now + 60_000), { state: "failed", version: 4, step: failed })
  assert.deepEqual(afterSteps(road, [back, failed], now + 60_000), { state: "returned", version: 5, step: back })
  // The server already shows the failure.
  assert.deepEqual(afterSteps({ state: "failed", version: 4 }, [failed, back], now + 60_000), { state: "returned", version: 5, step: back })
})

test("refused and outdated steps leave the server's view alone", () => {
  for (const other of [step("deliver", 3, { status: "conflict" }), step("deliver", 2)])
    assert.deepEqual(afterSteps(road, [other], now), { ...road, step: undefined })
})

test("a confirmed step counts until the queue is read again", () => {
  const failed = step("fail", 3, { status: "confirmed", settledAt: now })
  // The signal went away right after the answer, hours ago or not: the return must still be possible.
  assert.deepEqual(afterSteps(road, [failed], now - 5000), { state: "failed", version: 4, step: failed })
  assert.equal(afterSteps(road, [failed], now + 1000).state, "failed", "a queue read before the change may arrive after it")
  // A later queue that does not show it, as after a restore, is what counts.
  assert.deepEqual(afterSteps(road, [failed], now + 60_000), { ...road, step: undefined })
})
