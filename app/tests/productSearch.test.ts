import assert from "node:assert/strict"
import test from "node:test"
import { menuItems } from "../src/catalog.ts"
import type { MenuItem } from "../src/catalog.ts"
import { countedQuery, findProducts } from "../src/productSearch.ts"

const items: MenuItem[] = menuItems.map(item => ({ ...item, id: item.name, availability: "active", minutes: null, prices: {} }))
const names = (query: string) => findProducts(items, query).map(({ item }) => item.name)
const first = (query: string) => names(query)[0]

test("the order search ignores accents, case, hyphens and spaces", () => {
  assert.equal(first("HAMBURGUER"), "Hambúrguer")
  assert.equal(first("agua"), "Água mineral")
  for (const query of ["x-duplo", "xduplo", "x duplo", "duplo x"]) assert.equal(first(query), "X-duplo")
})

test("partial words, initials and skipped letters find products", () => {
  assert.equal(first("bat gr"), "Batata grande 460g")
  assert.equal(first("pizza 45"), "Pizza Gigante 45cm")
  assert.equal(first("xd"), "X-duplo")
  assert.equal(first("bp"), "Big primo")
  assert.equal(first("chdr"), "Duplo cheddar")
  assert.ok(!names("coca").includes("Chokito 32g"), "skipped letters count only when nothing else matches")
  assert.deepEqual(names("zzz"), [])
  assert.deepEqual(names("- "), [])
})

test("a flavour finds its product, and is chosen only when unambiguous", () => {
  assert.deepEqual(findProducts(items, "coca")[0].choice, { group: "Sabor", label: "Coca", set: true })
  assert.equal(findProducts(items, "fanta")[0].choice, undefined, "two flavours")
  const pizza = findProducts(items, "pizza portuguesa")
  assert.equal(pizza.length, 3)
  assert.equal(pizza[0].choice?.set, false, "a pizza may be whole or half")
  const out = items.map(item => item.name !== "Lata" ? item : { ...item, groups: item.groups.map(g => ({ ...g, options: g.options.map(o => ({ ...o, stockOut: true })) })) })
  assert.equal(findProducts(out, "coca")[0].choice?.set, false, "a sold-out flavour is not chosen")
})

test("a plural or a misspelt word counts only when nothing else matches", () => {
  assert.equal(first("batatas pequenas"), "Batata pequena 145g")
  assert.deepEqual(findProducts(items, "cocas")[0].choice, { group: "Sabor", label: "Coca", set: true })
  const wrong = findProducts(items, "cheder")
  assert.equal(wrong[0].item.name, "Duplo cheddar")
  assert.equal(wrong[0].guess, true, "somebody has to look")
  assert.equal(findProducts(items, "cheddar")[0].guess, undefined)
  assert.equal(first("pizza calabreza"), "Pizza Gigante 45cm")
  assert.equal(first("guaravitta"), "Guaravita")
  for (const query of ["xyzw", "coxa", "suco"]) assert.deepEqual(names(query), [], query + " stands for nothing on the menu")
})

test("a count before the product adds that many", () => {
  assert.deepEqual(countedQuery("2x coca"), { units: 2, text: "coca" })
  assert.deepEqual(countedQuery(" 12 X batata "), { units: 12, text: "batata " })
  for (const query of ["x-duplo", "2 coca", "0x coca", "2x", "45cm"]) assert.deepEqual(countedQuery(query), { units: 1, text: query })
})
