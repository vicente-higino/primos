import test from "node:test"
import assert from "node:assert/strict"
import type { MenuItem } from "../src/catalog.ts"
import { available, prepare } from "../src/recipes.ts"

const lunch: MenuItem = {
  id: "lunch", name: "Lanche", base: 12, availability: "active", station: "Grill",
  category: "Lanches", prices: {}, minutes: null, extras: [], removable: [], limit: 0,
  parts: [{ name: "Hambúrguer", amount: 1, unit: "un", station: "Grill" }],
  groups: [{ label: "Acompanhamentos", min: 1, max: 2, options: [
    { id: "a", label: "Batata", price: 3, parts: [{ name: "Batata", amount: 100, unit: "g", station: "Fryer" }] },
    { id: "b", label: "Água", price: 4, station: "Drinks", parts: [] },
    { id: "c", label: "Salada", price: 5, parts: [] },
  ] }],
}
const combo: MenuItem = {
  ...lunch, id: "combo", name: "Dupla", base: 25, station: "Packing", groups: [], parts: [],
  routes: ["HotDog"], components: [{ productId: "lunch", quantity: 2 }],
}

test("multi-select prices, minimum and maximum, secondary station only on selection", () => {
  assert.throws(() => prepare(lunch))
  assert.throws(() => prepare(lunch, { "#a": "1", "#b": "1", "#c": "1" }))
  assert.throws(() => prepare(lunch, { "#a": "2" }))
  assert.deepEqual(prepare(lunch, { "#a": "1" }).stations, ["Grill","Fryer","Packing"])
  const both = prepare(lunch, { "#a": "1", "#b": "1" })
  assert.equal(both.price, 19)
  assert.ok(both.stations.includes("Drinks"))
  assert.equal(prepare({ ...lunch, groups: [{ ...lunch.groups[0], min: 0 }] }).price, 12)
})

test("combo price includes standard choices, multiplies upgrades and counts ingredients once", () => {
  const choices = { "@lunch:#a": "1", "@lunch:#b": "1" }
  const result = prepare(combo, choices, false, [lunch])
  assert.equal(result.price, 33)
  assert.equal(result.parts.find(p => p.name === "Batata")?.amount, 200)
  assert.equal(result.parts.find(p => p.name === "Hambúrguer")?.amount, 2)
  assert.deepEqual(new Set(result.stations), new Set(["Grill","Fryer","Drinks","HotDog","Packing"]))
  assert.throws(() => prepare(combo, {}, false, [lunch]))
  assert.throws(() => prepare(combo, choices, false, []))
  for (const availability of ["soldOut", "archived"] as const) {
    const child = { ...lunch, availability }
    assert.equal(available(combo, [child]), false)
    assert.throws(() => prepare(combo, choices, false, [child]))
  }
})
