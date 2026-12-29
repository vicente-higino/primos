import assert from "node:assert/strict"
import test from "node:test"
import { menuItems, type MenuItem, type Option } from "../src/catalog.ts"
import { addPart, changeOptions, changeProblem, editPart, flavourDifferences, joinFlavours, newPart, repeatedFlavour, sizeNames, sizeRatio, typeAmount, type SizeList } from "../src/flavours.ts"

const pizzas = (): SizeList[] => menuItems.filter(p => p.groups.some(g => g.linkId === "sabores-pizzas")).map((product, i) => {
  const item = structuredClone({ ...product, id: "p" + i, availability: "active", minutes: null, prices: {} }) as MenuItem
  const group = item.groups.find(g => g.halves)!
  group.options.forEach((o, n) => { o.id = i + "-" + n })
  return { item, group }
})
const name = (id: string) => id
const flavour = (list: Option[], label: string) => list.find(o => o.label === label)!

test("proportions come from the menu", () => {
  const [big, family, medium] = pizzas().map(s => s.group.options)
  assert.equal(sizeRatio(medium, big), 2.25)
  assert.equal(sizeRatio(medium, family), 1.778)
  assert.equal(sizeRatio([], big), undefined)
  // An ingredient with a proportion of its own keeps it.
  for (const o of big) for (const p of o.parts) if (p.name === "Azeitona") p.amount = 3
  assert.equal(sizeRatio(medium, big, { name: "Azeitona", amount: 1, unit: "porção", station: "Pizza" }), 3)
  assert.equal(sizeRatio(medium, big, { name: "Palmito", amount: 1, unit: "porção", station: "Pizza" }), 2.25)
  assert.deepEqual(sizeNames(["Pizza Gigante 45cm", "Pizza Média 30cm"]), ["Gigante 45cm", "Média 30cm"])
  assert.deepEqual(sizeNames(["Pizza", "Pizza Média"]), ["Pizza", "Pizza Média"])
})

test("equal lists join without questions and keep prices and quantities", () => {
  const sizes = pizzas()
  assert.deepEqual(flavourDifferences(sizes, name), [])
  const lists = joinFlavours(sizes, new Map())
  lists.forEach((list, i) => {
    assert.deepEqual(list.map(o => [o.label, o.price, o.parts]), sizes[i].group.options.map(o => [o.label, o.price, o.parts]))
    assert.deepEqual(list.map(o => o.id), sizes[0].group.options.map(o => o.id))
  })
})

test("differences are decided, never guessed", () => {
  const sizes = pizzas(), [big, , medium] = sizes.map(s => s.group.options)
  medium.splice(medium.findIndex(o => o.label === "Banana"), 1)
  flavour(big, "Atum").parts.push({ name: "Milho", amount: 2.25, unit: "porção", station: "Pizza" })
  flavour(medium, "Bacon").label = "BACON "
  medium.push({ id: "extra", label: "Palmito", price: 20, parts: [{ name: "Palmito", amount: 1, unit: "porção", station: "Pizza" }] })
  const found = flavourDifferences(sizes, name)
  assert.deepEqual(found.map(d => [d.label, d.missing, d.recipes.map(r => r.sizes)]), [["Atum", [], [[0], [1, 2]]], ["Banana", [2], [[0, 1]]], ["Palmito", [0, 1], [[2]]]])
  const [a, b, c] = joinFlavours(sizes, new Map([["atum", 0], ["banana", 0], ["palmito", 2]]))
  assert.equal(flavour(c, "Atum").parts.at(-1)!.amount, 1)
  assert.equal(flavour(b, "Atum").parts.at(-1)!.amount, 1.778)
  assert.ok(Number.isNaN(flavour(c, "Banana").price), "a price it never had is asked for")
  assert.equal(flavour(c, "Banana").parts[0].amount, 1)
  assert.equal(flavour(a, "Palmito").parts[0].amount, 2.25)
  assert.equal(flavour(a, "Palmito").id, undefined, "new to the published product")
  assert.equal(flavour(c, "Palmito").price, 20)
  assert.ok(!joinFlavours(sizes, new Map([["banana", null]]))[0].some(o => o.label === "Banana"))
  medium.push({ label: "ATUM", price: 1, parts: [] })
  assert.match(repeatedFlavour(sizes)!, /aparece duas vezes em Pizza Média/)
})

test("a station apart is named", () => {
  const sizes = pizzas()
  flavour(sizes[1].group.options, "Alho").parts[0].station = "Grill"
  assert.match(flavourDifferences(sizes, name)[0].recipes[1].text, /Grill/)
})

test("untyped quantities follow the first typed one", () => {
  const start = pizzas().map(s => s.group.options)
  let parts = newPart(start, "Pizza", start)
  parts = typeAmount(parts, 2, 2, start)
  assert.deepEqual(parts.map(p => p.amount), [4.5, 3.556, 2])
  parts = typeAmount(parts, 0, 5, start)
  assert.equal(parts[0].amount, 5)
  assert.equal(parts[2].amount, 2, "typed quantities stay")
  const lists = editPart(addPart(start, 0, parts), 0, 0)
  assert.equal(lists[2][0].parts.at(-1)!.amount, 2)
  assert.equal(lists[0][0].parts.length, start[0][0].parts.length)
})

test("several options change at once", () => {
  const start = pizzas().map(s => s.group.options), chosen = new Set([1, 2])
  const add = newPart(start, "Pizza", start).map(p => ({ ...p, name: "Palmito" }))
  const next = changeOptions(start, chosen, { price: { kind: "percent", value: 10 }, sizes: [0], add, remove: ["Cebola"] }, "Pizza")
  assert.deepEqual(next.map(list => list[1].price), [34.65, 26, 18])
  assert.equal(next[0][0], start[0][0], "others are left alone")
  assert.deepEqual(next[2][2].parts.map(p => p.name), ["Mussarela", "Molho", "Orégano", "Calabresa", "Alho", "Palmito"])
  assert.equal(changeOptions([[{ label: "Grátis", price: 0, parts: [] }]], new Set([0]), { price: { kind: "amount", value: 3 } }, "Pizza")[0][0].price, 0)
  assert.equal(changeProblem(next, chosen), null)
  assert.match(changeProblem(changeOptions(start, chosen, { price: { kind: "amount", value: -20 } }, "Pizza"), chosen)!, /negativo/)
  const moved = changeOptions(start, chosen, { station: "Grill" }, "Pizza")[1][1]
  assert.ok(moved.station === "Grill" && moved.parts.every(p => p.station === "Grill"))
})
