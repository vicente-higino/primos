import assert from "node:assert/strict"
import test from "node:test"
import { menuItems, type MenuItem } from "../src/catalog.ts"
import type { OrderLine, RestaurantOrder } from "../src/domain.ts"
import { initialChoices, previewLine } from "../src/recipes.ts"
import { recentOrders, repeatOrder, usualOrders } from "../src/review.ts"

const items: MenuItem[] = menuItems.map(item => ({ ...item, id: item.name, availability: "active", minutes: null, prices: {} }))
/** The burgers' meat, counted by unit, as the order form fills it in. */
const meat = (name: string) => initialChoices(items.find(item => item.name === name)!, items)
const line = (name: string, changes: Record<string, string> = {}, quantity = 1): OrderLine =>
  ({ id: "old-" + name, productId: name, name, quantity, stations: ["Grill"], changes: { ...meat(name), ...changes } })
const menuWith = (name: string, change: Partial<MenuItem>) => ({ version: 2, canEdit: false, items: items.map(item => item.name === name ? { ...item, ...change } : item) })
let id = 0
const repeat = (lines: OrderLine[], menu = menuWith("", {})) => repeatOrder({ lines }, "Phone", menu, () => "new-" + ++id)

test("a repeated order keeps its choices and notes at today's channel prices", () => {
  const old = { ...line("X-duplo", { "-Cebola": "remove", "+Bacon": "2" }, 3), notes: "Bem passado" }
  const again = repeat([old], menuWith("X-duplo", { prices: { Phone: 30 } }))
  assert.deepEqual([again.flags, again.unavailable], [[], []])
  assert.deepEqual([again.lines[0].changes, again.lines[0].quantity, again.lines[0].notes], [old.changes, 3, "Bem passado"])
  assert.notEqual(again.lines[0].id, old.id)
  assert.equal(again.subtotal, (30 + 12) * 3)
})

test("unavailable products are listed and left out", () => {
  const again = repeat([line("X-duplo", {}, 2), line("X-egg")], menuWith("X-duplo", { availability: "soldOut" }))
  assert.deepEqual(again.unavailable, ["2× X-duplo"])
  assert.deepEqual(again.lines.map(l => l.name), ["X-egg"])
})

test("only the choices that left the menu are dropped, and named", () => {
  const extras = items.find(item => item.name === "X-duplo")!.extras
  const again = repeat([line("X-duplo", { "-Cebola": "remove", "+Bacon": "1", "+Ovo": "1" })],
    menuWith("X-duplo", { extras: extras.filter(extra => extra.label !== "Bacon") }))
  assert.deepEqual(again.lines[0].changes, { ...meat("X-duplo"), "-Cebola": "remove", "+Ovo": "1" })
  assert.equal(again.flags[0].text, "Saiu do cardápio: + Bacon")
  assert.equal(again.flags[0].id, again.lines[0].id)
})

test("a flavour that left the menu is asked for again, never replaced", () => {
  const cola = items.find(item => item.name === "Lata")!
  const groups = cola.groups.map(group => ({ ...group, options: group.options.filter(option => option.label !== "Coca") }))
  const again = repeat([line("Lata", { Sabor: "Coca" })], menuWith("Lata", { groups }))
  assert.match(again.flags[0].text, /Sabor: Coca/)
  assert.deepEqual(previewLine(again.lines[0], again.items).missing, ["Sabor"])
})

test("sold-out choices and missing ingredients are flagged without changing the line", () => {
  const extras = items.find(item => item.name === "X-duplo")!.extras.map(extra => ({ ...extra, stockOut: extra.label === "Bacon" }))
  const again = repeat([line("X-duplo", { "+Bacon": "1" })], menuWith("X-duplo", { extras, missing: ["Tomate"] }))
  assert.equal(again.flags[0].text, "Esgotado: Bacon · Em falta: Tomate")
  assert.deepEqual(again.lines[0].changes, { ...meat("X-duplo"), "+Bacon": "1" })
  const same = repeat([line("X-duplo", { "-Tomate": "remove" })], menuWith("X-duplo", { missing: ["Tomate"] }))
  assert.deepEqual(same.flags, [], "already ordered without it")
})

test("recent orders skip canceled ones and repeats of the same items", () => {
  const order = (number: string, lines: OrderLine[], canceled = false) => ({ id: number, number, lines, canceled }) as RestaurantOrder
  const list = [order("4", [line("X-egg")], true), order("3", [line("X-duplo"), line("Lata")]), order("2", [line("Lata"), line("X-duplo")]), order("1", [line("X-duplo", { "+Ovo": "1" })])]
  assert.deepEqual(recentOrders(list, 2).map(o => o.number), ["3", "1"])
})

test("the order made most often is offered even when it is not among the last ones", () => {
  const order = (number: string, lines: OrderLine[], canceled = false) => ({ id: number, number, lines, canceled }) as RestaurantOrder
  const list = [order("6", [line("X-egg")]), order("5", [line("Lata")]), order("4", [line("X-duplo")]), order("3", [line("X-duplo")], true), order("2", [line("X-duplo")]), order("1", [line("X-tudo")])]
  assert.deepEqual(usualOrders(list, 2).map(({ order, times }) => [order.number, times]), [["6", 1], ["5", 1], ["4", 2]], "canceled ones do not count")
  assert.deepEqual(usualOrders(list.slice(2), 2).map(({ order, times }) => [order.number, times]), [["4", 2], ["1", 1]])
  assert.deepEqual(usualOrders(list.slice(0, 2), 2).map(({ times }) => times), [1, 1])
})
