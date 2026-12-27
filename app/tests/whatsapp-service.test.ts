import assert from "node:assert/strict"
import test from "node:test"
import { agentService, serviceText, type AgentHours } from "../src/whatsapp/model.ts"

const at = (time: string) => Date.parse("2026-12-28T" + time + ":00-03:00")
const day = (part: Partial<AgentHours>): AgentHours => ({ drawer: true, hours: true, open: true, change: "2026-12-28T23:00:00-03:00", ...part })

test("why the agent says closed, worked out from the clock alone", () => {
  assert.equal(agentService(day({}), at("20:00")).state, "open")
  assert.equal(agentService(day({ drawer: false }), at("20:00")).state, "drawer")
  // It closed while nothing else changed. When it opens again is not known yet.
  assert.deepEqual(agentService(day({}), at("23:00")), { state: "hours", when: "" })
  const before = day({ open: false, drawer: false, change: "2026-12-28T18:00:00-03:00" })
  assert.deepEqual(agentService(before, at("17:59")), { state: "hours", when: "às 18h" })
  // The restaurant opened, and nobody opened the drawer.
  assert.equal(agentService(before, at("18:00")).state, "drawer")
  assert.equal(agentService({ ...before, drawer: true }, at("18:00")).state, "open")
  // Hours with no opening ahead, and no hours at all.
  assert.equal(agentService(day({ open: false, change: null }), at("20:00")).state, "hours")
  assert.equal(agentService(day({ hours: false, open: false, change: null }), at("03:00")).state, "unset")
  assert.equal(agentService(day({ hours: false, open: false, change: null, drawer: false }), at("03:00")).state, "drawer")
  assert.match(serviceText("hours", "às 18h"), /fechado\. Abre às 18h\.$/)
  assert.doesNotMatch(serviceText("hours"), /Abre/)
})
