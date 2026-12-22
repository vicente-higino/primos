import assert from "node:assert/strict"
import test from "node:test"
import { change, kitchenDelay, minimumSample, ticketMinutes, timingIssues, timingQuality, type StationTimes } from "../src/times.ts"

const good: StationTimes = { station: "Grill", finished: 40, usable: 40, together: 0, unstarted: 0, dropped: 0, bursts: 0,
  queue: 4, work: 6, total: 10, p90: 15, late: 0, tight: 0, parallel: 2 }

test("a station is reliable only with a full sample that speaks for most of its tickets", () => {
  assert.deepEqual(timingIssues(good), [])
  assert.equal(ticketMinutes(good), 3)
  assert.deepEqual(timingIssues({ ...good, finished: minimumSample, usable: minimumSample }), [])
  const few = { ...good, finished: 19, usable: 19 }
  assert.deepEqual(timingIssues(few), ["few"])
  assert.equal(timingQuality(few), "few")
  // Twenty good tickets among a hundred tapped together do not switch the estimate on.
  const together = { ...good, finished: 120, usable: 20, together: 100 }
  assert.deepEqual(timingIssues(together), ["together"])
  assert.equal(timingQuality(together), "unreliable")
  assert.deepEqual(timingIssues({ ...good, finished: 100, usable: 70, together: 10, dropped: 20 }), ["dropped"])
  assert.deepEqual(timingIssues({ ...good, finished: 100, usable: 71, together: 29 }), [])
  assert.deepEqual(timingIssues({ ...good, bursts: 0.3 }), ["bursts"])
  assert.deepEqual(timingIssues({ ...good, finished: 6, usable: 0, together: 6, bursts: 0.5, queue: null, work: null }), ["together", "bursts", "few"])
  for (const row of [few, together, { ...good, bursts: 0.3 }, { ...good, work: null }]) assert.equal(ticketMinutes(row), null)
  // A station without an estimate adds nothing to the deadline.
  assert.equal(kitchenDelay({ Grill: 12.2 }, ["Fryer"]), 0)
  assert.equal(kitchenDelay({ Grill: 12.2 }, ["Fryer", "Grill"]), 13)
})

test("periods are compared only when both can be trusted", () => {
  const before = { ...good, queue: 5, work: 8, total: 13 }
  assert.deepEqual((["queue", "work", "total"] as const).map(part => change(good, before, part)), [-1, -2, -3])
  assert.equal(change(good, null, "work"), null)
  // Taps made together hide queue and preparation but not the total.
  const together = { ...before, usable: 1, together: 39 }
  assert.deepEqual((["queue", "work", "total"] as const).map(part => change(good, together, part)), [null, null, -3])
  assert.equal(change(good, { ...together, bursts: 0.4 }, "total"), null)
  assert.equal(change(good, { ...before, finished: 10, usable: 10 }, "total"), null)
})
