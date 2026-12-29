import assert from "node:assert/strict"
import test from "node:test"
import { menuItems, type MenuItem, type Portion } from "../src/catalog.ts"
import { prepare, removableNames } from "../src/recipes.ts"
import { missingRemovals, withAvailability } from "../src/stock.ts"

// Milestone 51: removable ingredients in option and add-on recipes.

const onion = 99
const seed = menuItems.find(item => item.name === "Pizza Média 30cm")!
// Cebola is removable on Calabresa only; every Cebola portion is the same catalog ingredient.
const pizza: MenuItem = { ...seed, id: "media", availability: "active", minutes: null, prices: {},
  groups: seed.groups.map(g => ({ ...g, options: g.options.map(o => ({ ...o, parts: o.parts.map((p): Portion =>
    ({ ...p, ...(p.name === "Cebola" ? { ingredientId: onion } : {}), removable: p.name === "Cebola" && o.label === "Calabresa" })) })) })),
  extras: seed.extras.map(o => o.label === "Cheddar" ? { ...o, parts: o.parts.map(p => ({ ...p, removable: true })) } : o) }
const cebola = (parts: Portion[]) => parts.filter(p => p.name === "Cebola" && p.amount > 0).length
const notes = (parts: Portion[] & { instruction?: string }[]) => parts.flatMap(p => "instruction" in p && p.instruction ? [p.instruction] : [])

test("removable option ingredients: removal, kitchen line, no-op and refusal", () => {
  const whole = { "1ª metade": "Calabresa", "2ª metade": "Calabresa" }
  const full = prepare(pizza, whole)
  const without = prepare(pizza, { ...whole, "-Cebola": "remove" })
  assert.equal(cebola(full.parts), 2)
  assert.equal(cebola(without.parts), 0)
  assert.equal(without.price, full.price, "removal does not change the price")
  assert.deepEqual(notes(without.parts).filter(n => n.startsWith("Sem ")), ["Sem cebola"], "one kitchen line")
  const lines = notes(without.parts)
  assert.ok(lines.indexOf("Inteira: Calabresa") < lines.indexOf("Sem cebola"), "flavour first, then the removal")

  // Only the half whose Cebola is removable loses it.
  assert.equal(cebola(prepare(pizza, { "1ª metade": "Calabresa", "2ª metade": "Atum", "-Cebola": "remove" }).parts), 1)
  // A removal for a flavour not chosen does nothing.
  const plain = prepare(pizza, { "1ª metade": "Mussarela", "2ª metade": "Mussarela", "-Cebola": "remove" })
  assert.ok(!notes(plain.parts).some(n => n.startsWith("Sem ")))
  // Removable nowhere in the product, or a bad value: refused.
  assert.throws(() => prepare(pizza, { ...whole, "-Orégano": "remove" }), /Remoção inválida/)
  assert.throws(() => prepare(pizza, { ...whole, "-Cebola": "1" }), /Remoção inválida/)
  // Add-on parts marked removable are left out too, while the add-on is still charged.
  const cheddar = prepare(pizza, { ...whole, "+Cheddar": "inteira", "-Cheddar": "remove" })
  assert.equal(cheddar.parts.filter(p => p.name === "Cheddar" && p.amount > 0).length, 0)
  assert.equal(cheddar.price, full.price + 14)
})

test("order entry lists removals for the chosen options only", () => {
  assert.deepEqual(removableNames(pizza, { "1ª metade": "Mussarela", "2ª metade": "Mussarela" }), [])
  assert.deepEqual(removableNames(pizza, { "1ª metade": "Mussarela", "2ª metade": "Calabresa" }), ["Cebola"])
  assert.deepEqual(removableNames(pizza, { "1ª metade": "Mussarela", "2ª metade": "Mussarela", "+Cheddar": "inteira" }), ["Cheddar"])
  const burger = menuItems.find(item => item.name === "X-tudo")!
  assert.deepEqual(removableNames(burger), burger.removable, "base removals unchanged")
})

test("Esgotado removable option ingredients do not block the option", () => {
  const out = new Set([onion])
  assert.deepEqual(missingRemovals(pizza, out), ["Cebola"])
  const [shown] = withAvailability([pizza], new Map(), out)
  const flavour = (label: string) => shown.groups[0].options.find(o => o.label === label)!
  assert.equal(flavour("Calabresa").stockOut, false, "removable Cebola")
  assert.equal(flavour("Atum").stockOut, true, "Cebola required on Atum")
  assert.equal(flavour("Mussarela").stockOut, false)
  assert.equal(shown.stockOut, false)
})
