import assert from "node:assert/strict"
import test from "node:test"
import { lineLimit, replaceLine, restoreLine } from "../src/cart.ts"

const plain = { id: "a", productId: "burger", name: "X-duplo", quantity: 1, changes: {} }
const custom = { ...plain, id: "b", notes: "Bem passado", changes: { "-Cebola": "remove", "+Queijo": "1" } }

test("undo restores a positive quantity and the exact customized version in its original position", () => {
  const original = [custom, plain]
  const { lines, removed } = replaceLine(original, { ...custom, quantity: 0 })
  assert.deepEqual(lines, [plain])
  assert.ok(removed)
  const restored = restoreLine(lines, removed)
  assert.deepEqual(restored, original)
  assert.equal(restored[0].quantity, 1)
  assert.equal(restoreLine(restored, removed), restored)
  const increased = replaceLine(restored, { ...restored[0], quantity: restored[0].quantity + 1 })
  assert.deepEqual(increased.lines, [{ ...custom, quantity: 2 }, plain])
})

test("undo cannot exceed the cart limit", () => {
  const full = Array.from({ length: lineLimit }, (_, id) => ({ ...plain, id: String(id) }))
  assert.equal(restoreLine(full, { index: 0, line: custom }), full)
})
