import assert from "node:assert/strict"
import test from "node:test"
import { cost, requestBody, worstCost } from "../server/messaging/live/model.ts"
import { secondBody } from "../server/messaging/live/second.ts"
import { bill, chance, dress, most } from "./whatsapp-variants.ts"

const body = (name: string, max: number) => JSON.stringify({ model: "gpt-6-luna", reasoning: { effort: name === "mensagem" ? "low" : "medium" }, max_output_tokens: max, input: [{ role: "user", content: "oi" }], text: { format: { name } } })
test("a comparison changes only the model, its thinking and the room for it", () => {
  for (const [name, max] of [["mensagem", 4000], ["conferencia", 8000]] as const) {
    const was = JSON.parse(body(name, max)), { model, reasoning, max_output_tokens, ...rest } = JSON.parse(dress(body(name, max), "terra"))
    assert.deepEqual([model, reasoning.effort, max_output_tokens], ["gpt-6.1-terra", name === "mensagem" ? "none" : "low", name === "mensagem" ? 1500 : 3000])
    assert.deepEqual(rest, { input: was.input, text: was.text })
  }
  const without = JSON.parse(dress(body("mensagem", 4000), "luna"))
  assert.deepEqual([without.reasoning.effort, without.max_output_tokens], ["none", 1500])
  const cart = { lines: [] }, first = requestBody({ products: [], categories: [], payments: [], cart, text: "oi", lookup: false })
  for (const own of [first, secondBody([], [])]) assert.deepEqual(JSON.parse(dress(own, "luna-medium")), JSON.parse(own), "the agent of today is asked exactly as it asks")
})
test("each model is charged at its own price, and never more than was set aside", () => {
  const usage = { input_tokens: 5000, output_tokens: 100, input_tokens_details: { cached_tokens: 4000, cache_write_tokens: 500 } }
  assert.equal(bill("luna", usage), cost(5000, 100, usage.input_tokens_details))
  assert.equal(bill("terra", usage), 500 + 200 + 625 + 500)
  assert.equal(most("luna", body("mensagem", 1500)), worstCost(body("mensagem", 1500)))
  assert.ok(most("terra", body("mensagem", 1500)) >= bill("terra", { input_tokens: Buffer.byteLength(body("mensagem", 1500)), output_tokens: 1500 }))
})
test("a small difference is not taken for a real one", () => {
  assert.equal(chance(0, 0), 1); assert.equal(chance(3, 3), 1)
  assert.equal(chance(7, 0), 2 / 128); assert.equal(chance(1, 5), chance(5, 1)); assert.ok(chance(4, 1) > 0.3)
})
