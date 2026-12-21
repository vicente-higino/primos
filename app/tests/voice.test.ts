import assert from "node:assert/strict"
import test from "node:test"
import { simulateTranscription, transcribeFixture } from "../server/messaging/ai/voice.ts"

test("fictional voice keeps Portuguese removals and flags uncertain clips", () => {
  const provider = { transcribe: simulateTranscription }
  const text = "dois xis tudo sem cebola e uma batata média"
  assert.deepEqual(transcribeFixture(text, provider), { text, seconds: 3, unclear: false })
  assert.equal(transcribeFixture("um [inaudível] sem cebola", provider).unclear, true)
  assert.equal(transcribeFixture("oi ".repeat(180), provider).seconds, 60)
  for (const body of ["  ", "a".repeat(1001), "oi ".repeat(181)])
    assert.throws(() => transcribeFixture(body, provider), /curta/)
})

test("failed or malformed transcription never forwards provider details", () => {
  for (const transcribe of [() => ({ text: "  " }), () => ({ text: "oi", action: "accept" }),
    () => { throw new Error("private") }])
    assert.throws(() => transcribeFixture("oi", { transcribe }), /^Error: Falha na transcrição simulada/)
})
