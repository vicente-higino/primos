import assert from "node:assert/strict"
import test from "node:test"
import type { MenuItem } from "../src/catalog.ts"
import { addShortcut, combinationKey, readyShortcut, readyShortcuts, tapsSaved, type Shortcut } from "../src/shortcuts.ts"

const product = (id: string, name: string, base: number, more: Partial<MenuItem> = {}): MenuItem => ({ id, name, base, category: "Teste",
  station: "Grill", availability: "active", minutes: null, prices: {}, parts: [], groups: [], extras: [], limit: 3, removable: [], ...more })
const burger = product("burger", "X-teste", 20, { prices: { iFood: 25 }, removable: ["Cebola"],
  parts: [{ name: "Cebola", amount: 1, unit: "un", station: "Grill" }], extras: [{ id: "bacon", label: "Bacon", price: 4, parts: [] }] })
const fries = product("fries", "Batata", 10, { station: "Fryer" })
const can = product("can", "Lata", 8, { station: "Drinks", groups: [{ label: "Sabor", options: [{ id: "coca", label: "Coca", price: 0, parts: [] },
  { id: "uva", label: "Uva", price: 0, parts: [] }] }] })
const combo = product("combo", "Combo", 26, { station: "Packing", components: [{ productId: "burger", quantity: 1 }, { productId: "fries", quantity: 1 }] })
const menu = (...items: MenuItem[]) => ({ version: 1, canEdit: false, items })
const full = menu(burger, fries, can, combo)
const shortcut: Shortcut = { id: 1, name: "Da casa", lines: [
  { productId: "burger", name: "X-teste", quantity: 1, changes: { "-Cebola": "remove", "+Bacon": "2" }, notes: "Bem passado" },
  { productId: "fries", name: "Batata", quantity: 1, changes: {} },
  { productId: "can", name: "Lata", quantity: 1, changes: { Sabor: "Coca" } }] }
let ids = 0
const newId = () => "new" + ++ids

test("a combination shows today's channel price, its choices and its notes", () => {
  const ready = readyShortcut(shortcut, "Counter", full)
  assert.equal(ready.price, 20 + 8 + 10 + 8)
  assert.equal(readyShortcut(shortcut, "iFood", full).price, 25 + 8 + 10 + 8)
  assert.equal(readyShortcut(shortcut, "Counter", menu({ ...burger, base: 22 }, fries, can)).price, 48)
  assert.deepEqual(ready.items.map(item => item.text), ["1× X-teste", "1× Batata", "1× Lata"])
  assert.match(ready.items[0].details, /Sem cebola.*\+ 2× Bacon.*Obs\.: Bem passado/)
  assert.equal(ready.items[1].details, "")
})

test("what is out is named, never replaced, and hides only suggestions", () => {
  const noFries = menu(burger, { ...fries, stockOut: true }, can, { ...combo, stockOut: true })
  const ready = readyShortcut(shortcut, "Counter", noFries)
  assert.deepEqual(ready.unavailable, ["Batata"])
  assert.equal(ready.price, 36)
  assert.equal(ready.ready.length, 2)
  const single: Shortcut = { id: 2, name: "Combo da casa", lines: [{ productId: "combo", name: "Combo", quantity: 1, changes: {} }] }
  const out = readyShortcut(single, "Counter", noFries)
  assert.deepEqual([out.unavailable, out.ready], [["Combo (falta Batata)"], []])
  const suggestion = { ...shortcut, id: undefined, orders: 7 }
  assert.equal(readyShortcuts([shortcut, suggestion], "Counter", noFries).length, 1)
  assert.equal(readyShortcuts([shortcut, suggestion], "Counter", full).length, 2)
  // A renamed or sold-out choice.
  const gone = { ...can, groups: [{ ...can.groups[0], options: [can.groups[0].options[1]] , min: 0 }] }
  assert.match(readyShortcut(shortcut, "Counter", menu(burger, fries, gone)).flags[0].text, /Saiu do cardápio: Sabor: Coca/)
  const soldOut = { ...can, groups: [{ ...can.groups[0], options: [{ ...can.groups[0].options[0], stockOut: true }, can.groups[0].options[1]] }] }
  assert.match(readyShortcut(shortcut, "Counter", menu(burger, fries, soldOut)).flags[0].text, /Esgotado: Coca/)
})

test("adding twice gains units, and a changed or annotated item stays apart", () => {
  const ready = readyShortcut(shortcut, "Counter", full)
  const once = addShortcut([], ready, newId)
  assert.equal(once.lines[0].id, once.first)
  assert.equal(new Set(once.lines.map(line => line.id)).size, 3)
  assert.equal(once.lines[0].notes, "Bem passado")
  const twice = addShortcut(once.lines, ready, newId)
  assert.deepEqual(twice.lines.map(line => line.quantity), [2, 2, 2])
  assert.deepEqual(once.lines.map(line => line.quantity), [1, 1, 1], "the earlier draft is not changed")
  const edited = addShortcut(once.lines.map((line, i) => i ? line : { ...line, notes: "Mal passado" }), ready, newId)
  assert.deepEqual(edited.lines.map(line => [line.quantity, line.notes]), [[1, "Mal passado"], [2, undefined], [2, undefined], [1, "Bem passado"]])
  const flagged = addShortcut([], { ...ready, flags: [{ id: ready.ready[2].id, changes: ready.ready[2].changes, text: "Esgotado: Coca" }] }, newId)
  assert.equal(flagged.flags[0].id, flagged.lines[2].id)
  assert.equal(flagged.flags[0].changes, flagged.lines[2].changes)
})

test("the same items are one combination in any order", () => {
  assert.equal(combinationKey(shortcut.lines), combinationKey(shortcut.lines.toReversed()))
  assert.notEqual(combinationKey(shortcut.lines), combinationKey(shortcut.lines.map(line => ({ ...line, notes: "" }))))
})

test("only what takes more than one tap by hand is worth a shortcut", () => {
  const line = (productId: string, changes = {}, quantity = 1) => ({ productId, name: "", quantity, changes })
  assert.equal(tapsSaved([line("burger")], full.items), 0)
  assert.equal(tapsSaved([line("can", { Sabor: "Coca" })], full.items), 0, "the menu adds a can with its flavour")
  assert.equal(tapsSaved([line("can", { Sabor: "Coca" }, 2)], full.items), 1)
  assert.equal(tapsSaved(shortcut.lines, full.items), 5)
  const halves = { "1ª metade": "Calabresa", "2ª metade": "Calabresa" }
  assert.equal(tapsSaved([line("burger", halves)], full.items), 1)
  assert.equal(tapsSaved([line("burger", { ...halves, "2ª metade": "Bacon" })], full.items), 2)
})
