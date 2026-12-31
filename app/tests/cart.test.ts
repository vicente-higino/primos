import assert from "node:assert/strict"
import test from "node:test"
import type { MenuItem } from "../src/catalog.ts"
import { duplicateLine, lineLimit, replaceLine, restoreLine, splitLine } from "../src/cart.ts"
import { quickGroup, standardChoices, type Draft } from "../src/recipes.ts"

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

test("a duplicate is one unit below the original and changes on its own", () => {
  const original = { ...custom, quantity: 3 }
  const lines = duplicateLine([original, plain], original.id, "copy")
  assert.deepEqual(lines.map(line => line.id), ["b", "copy", "a"])
  assert.deepEqual(lines[1], { ...custom, id: "copy", quantity: 1 })
  lines[1].changes["+Queijo"] = "2"
  assert.equal(original.changes["+Queijo"], "1")
  const full = Array.from({ length: lineLimit }, (_, id) => ({ ...plain, id: String(id) }))
  assert.equal(duplicateLine(full, "0", "copy"), full)
})

test("one unit taken out of several leaves the total as it was", () => {
  const lines: Draft[] = [{ id: "a", productId: "x", name: "X", quantity: 3, changes: { "+Bacon": "1" }, notes: "Bem passado" }, { id: "b", productId: "y", name: "Y", quantity: 1, changes: {} }]
  const split = splitLine(lines, "a", "new")
  assert.deepEqual(split.map(line => [line.id, line.quantity]), [["a", 2], ["new", 1], ["b", 1]])
  assert.deepEqual([split[1].changes, split[1].notes], [{ "+Bacon": "1" }, "Bem passado"])
  assert.notEqual(split[1].changes, split[0].changes, "each has its own choices")
  assert.equal(lines[0].quantity, 3)
  assert.equal(splitLine(lines, "b", "new"), lines, "a single unit stays")
  const full = Array.from({ length: lineLimit }, (_, i) => ({ ...lines[0], id: String(i) }))
  assert.equal(splitLine(full, "0", "new"), full)
})

test("back to standard keeps what the customer had to choose", () => {
  const option = (label: string) => ({ id: label, label, price: 0, parts: [] })
  const product = (id: string, more: Partial<MenuItem>): MenuItem => ({ id, name: id, base: 10, category: "", station: "Grill", availability: "active", minutes: null, prices: {}, parts: [], groups: [], extras: [], limit: 3, removable: ["Cebola"], ...more })
  const meat = { label: "Carne", min: 2, max: 4, extraPrice: 6, defaultLabel: "boi", options: [option("boi"), option("frango")] }
  const burger = product("burger", { groups: [meat] }), can = product("can", { groups: [{ label: "Sabor", options: [option("Coca"), option("Uva")] }] })
  const pizza = product("pizza", { groups: [{ label: "Sabores", halves: true, options: [option("Calabresa"), option("Atum")] }, { label: "Bebida", min: 0, max: 3, options: [option("Guaraná")] }] })
  const combo = product("combo", { components: [{ productId: "burger", quantity: 1 }, { productId: "can", quantity: 1 }] }), items = [burger, can, pizza, combo]
  assert.deepEqual(standardChoices(burger, { "#frango": "3", "-Cebola": "remove", "+Bacon": "2" }, items), { "#boi": "2" })
  assert.deepEqual(standardChoices(pizza, { "1ª metade": "Calabresa", "2ª metade": "Atum", "#Guaraná": "1", "+Bacon": "inteira" }, items), { "1ª metade": "Calabresa", "2ª metade": "Atum" })
  assert.deepEqual(standardChoices(combo, { "@burger:#boi": "2", "@burger:-Cebola": "remove", "@can:Sabor": "Uva" }, items), { "@burger:#boi": "2", "@can:Sabor": "Uva" })
  // One tap settles the can. The burger is ready, and a pizza or a combo asks for more than that.
  assert.deepEqual(items.map(item => quickGroup(item)?.label), [undefined, "Sabor", undefined, undefined])
  assert.equal(quickGroup(product("two", { groups: [can.groups[0], { ...can.groups[0], label: "Tamanho" }] })), undefined)
  assert.equal(quickGroup(product("many", { groups: [{ label: "Sabor", options: Array.from({ length: 13 }, (_, i) => option(String(i))) }] })), undefined)
})
