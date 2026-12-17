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

test("conditional routes disappear on removal and extra quantities multiply portions", () => {
  const item: MenuItem = {
    ...lunch, groups: [], limit: 3, routes: ["Pizza"], removable: ["Tomate"],
    parts: [...lunch.parts, { name: "Tomate", amount: 20, unit: "g", station: "Fryer" }],
    extras: [{ label: "Refresco", price: 5.5, parts: [{ name: "Refresco", amount: 200, unit: "ml", station: "Drinks" }] }],
  }
  assert.deepEqual(new Set(prepare(item).stations), new Set(["Grill", "Pizza", "Fryer", "Packing"]))
  const selected = prepare(item, { "-Tomate": "remove", "+Refresco": "3" })
  assert.deepEqual(new Set(selected.stations), new Set(["Grill", "Pizza", "Drinks", "Packing"]))
  assert.equal(selected.parts.find(p => p.name === "Refresco")?.amount, 600)
  assert.equal(selected.price, 28.5)
  assert.throws(() => prepare(item, { "+Refresco": "4" }))
})

test("a default single choice can be replaced and combo instructions stay scoped", () => {
  const child = { ...lunch, groups: [{ ...lunch.groups[0], max: 1, defaultLabel: "Batata" }] }
  const standard = prepare(combo, {}, false, [child])
  assert.equal(standard.price, 25)
  const upgraded = prepare(combo, { "@lunch:Acompanhamentos": "Água" }, false, [child])
  assert.equal(upgraded.price, 27)
  assert.ok(!upgraded.stations.includes("Fryer"))
  assert.equal(upgraded.parts.find(p => p.instruction?.includes("Água"))?.station, "Drinks")
  assert.throws(() => prepare(combo, { "@unknown:Acompanhamentos": "Água" }, false, [child]))
})
