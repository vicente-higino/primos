import test from "node:test"
import assert from "node:assert/strict"
import type { MenuItem } from "../src/catalog.ts"
import { available, initialChoices, prepare, removableNames } from "../src/recipes.ts"
import { plainLine } from "../src/cart.ts"
import { estimateCost, standardChoices, withAvailability } from "../src/stock.ts"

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

test("repeatable choices charge upgrades per unit, extras above the minimum and scale recipes in combos", () => {
  const item: MenuItem = { ...lunch, parts: [], groups: [{ label: "Carnes", min: 2, max: 4, extraPrice: 5.5, options: [
    { id: "a", label: "Bovina", price: 0, parts: [{ ingredientId: 1, name: "Carne", amount: 1, unit: "un", station: "Grill" }] },
    { id: "b", label: "Premium", price: 2, parts: [
      { ingredientId: 2, name: "Angus", amount: 150, unit: "g", station: "Grill" },
      { name: "Molho", amount: 10, unit: "g", station: "Grill", removable: true },
    ] },
  ] }] }
  const choices = { "#a": "1", "#b": "2" }
  const result = prepare(item, choices)
  assert.equal(result.price, 12 + 5.5 + 4)
  assert.equal(result.parts.find(p => p.name === "Angus")?.amount, 300)
  assert.ok(result.parts.some(p => p.instruction === "Carnes: 2× Premium"))
  assert.deepEqual(removableNames(item, choices), ["Molho"])
  assert.ok(!prepare(item, { ...choices, "-Molho": "remove" }).parts.some(p => p.name === "Molho"))
  assert.equal(prepare(item, { "#a": "2" }).price, 12)
  assert.equal(prepare(item, { "#b": "4" }).price, 31)
  assert.deepEqual(prepare(item, { "#b": "1" }, true).missing, ["Carnes"])
  assert.equal(prepare(item, { "#b": "1" }, true).price, 14)
  for (const value of ["0", "1", "-1", "2.5", "02", " 2", "2e0", "5", "80", "NaN"])
    assert.throws(() => prepare(item, { "#a": value }))
  assert.throws(() => prepare(item, { "#a": "2", "#b": "3" }))
  const pair = prepare(combo, { "@lunch:#a": "1", "@lunch:#b": "2" }, false, [item])
  assert.equal(pair.price, 25 + 2 * 9.5)
  assert.equal(pair.parts.find(p => p.name === "Angus")?.amount, 600)
  const priced = { ...item, groups: [{ ...item.groups[0], options: item.groups[0].options.map(o => ({ ...o, price: o.price + 1 })) }] }
  assert.equal(prepare(priced, { "#a": "1" }, true).price, 14)
  assert.deepEqual(standardChoices(priced, []), { "#a": "2" })
  assert.equal(estimateCost(priced, [], []).price, 14)
  const soldOut = (a: number, b: number) => withAvailability([item], new Map([["#1", a], ["#2", b]]))[0].stockOut
  assert.equal(soldOut(2, 0), false)
  assert.equal(soldOut(1, 150), false)
  assert.equal(soldOut(1, 149), true)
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

test("quantity defaults seed new items and combo units once, without merging an edited line", () => {
  const group = { ...lunch.groups[0], min: 2, max: 4, extraPrice: 6, defaultLabel: "Água" }
  const item = { ...lunch, groups: [group] }
  const initial = initialChoices(item, [])
  assert.deepEqual(initial, { "#b": "2" })
  assert.deepEqual(standardChoices(item, []), initial)
  assert.equal(prepare(item, initial).price, 20)
  assert.deepEqual(prepare(item, {}, true).missing, [group.label])
  assert.throws(() => prepare(item, { "#a": "1" }))
  assert.equal(prepare(item, { "#a": "1", "#b": "1" }).price, 19)
  const pair = initialChoices(combo, [item])
  assert.deepEqual(pair, { "@lunch:#b": "2" })
  assert.equal(prepare(combo, pair, false, [item]).price, 29)
  const custom = { id: "custom", productId: item.id, name: item.name, quantity: 1, changes: { "#b": "1", "#a": "1" } }
  const plain = { ...custom, id: "plain", changes: initial }
  assert.equal(plainLine([custom, { ...plain, changes: {} }, plain], item.id, initial), plain)
  assert.equal(plainLine([custom, { ...plain, notes: "Teste" }], item.id, initial), undefined)
  const unavailable = { ...group, options: group.options.map(o => ({ ...o, stockOut: o.label === "Água" })) }
  assert.deepEqual(initialChoices({ ...item, groups: [unavailable] }, []), {})
  assert.deepEqual(initialChoices(lunch, []), {})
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
