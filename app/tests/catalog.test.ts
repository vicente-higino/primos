import assert from "node:assert/strict"
import type { RestaurantOrder } from "../src/domain.ts"
import test from "node:test"
import { halfScale, menuItems, type Group, type Option, type Product } from "../src/catalog.ts"
import { inChannel } from "../src/channelPrices.ts"
import { demand, halfKeys, prepare } from "../src/recipes.ts"

/** The meats, counted by unit under the option's id, as the order form fills them in. */
const meat = (item: Product, choice = 0): Record<string, string> => Object.fromEntries(item.groups.filter(g => g.label === "Carne").map(g => ["#" + g.options[choice].id, String(g.min)]))

test("all 33 products: price in the restaurant and in iFood, routing and choices", () => {
  const prices = [19,19,26,17,17,18,18,12,6,11,63,51,36,10,14,34,3.5,7.5,9,7,3,10,3,3,5,3.5,3.5,2,3.5,45,8,18.99,35]
  const ifood = [10,16,27,15.5,15.5,16,16,11,6,10,70.5,62.5,38.5,11,15,35.5,4,8,18,8,4,10.5,3,3,5,3.5,3.5,2,3.5,45,8,18.99,35]
  const stations = { HotDog: [0], Grill: [1,2,3,4,5,6,7,8,9,31], Pizza: [10,11,12,32], Fryer: [13,14,15,29], Drinks: [16,17,18,19,21,30] }
  assert.equal(new Set(menuItems.map(item => item.name)).size, prices.length)
  for (const [i, item] of menuItems.entries()) {
    const station = Object.entries(stations).find(([, list]) => list.includes(i))?.[0] ?? "Packing"
    assert.equal(prepare(item, {}, true).price, prices[i], item.name)
    assert.equal(prepare(inChannel({ ...item, prices: item.prices ?? {} }, "iFood"), {}, true).price, ifood[i], item.name + " in iFood")
    // A halves group is chosen per half; picking one flavour for both makes a whole pizza. A counted group goes by the option's id.
    const pick = (g: Group, option: Option): Record<string, string> => g.halves ? Object.fromEntries(halfKeys.map(k => [k, option.label])) : (g.max ?? 1) > 1 ? { ["#" + option.id]: String(g.min || 1) } : { [g.label]: option.label }
    const required = item.groups.filter(g => g.min !== 0)
    const choose = (group?: Group, option?: Option): Record<string, string> => Object.assign({}, ...required.filter(g => g !== group).map(g => pick(g, g.options[0])), group && option ? pick(group, option) : {})
    const choices = choose(), base = prepare(item, choices)
    assert.deepEqual(base.stations, [...new Set([station, "Packing"])])
    for (const group of item.groups) {
      for (const option of group.options) {
        const selected = prepare(item, choose(group, option)), units = group.halves ? 2 : group.min || 1
        assert.equal(selected.price, base.price + units * (option.price - (group.min === 0 ? 0 : group.options[0].price)))
        assert.ok(selected.parts.some(part => part.instruction?.includes(option.label)))
      }
    }
    for (const extra of item.extras) {
      const changes = { ...choices, ["+" + extra.label]: station === "Pizza" ? "inteira" : "1" }
      const expected = station === "Pizza" ? 14 : (item.name === "Misto quente" ? 4 : 6) + Number(extra.label === "Catupiry")
      assert.equal(prepare(item, changes).price, Math.round((base.price + expected) * 100) / 100)
    }
    for (const name of item.removable) {
      const removed = prepare(item, { ...choices, ["-" + name]: "remove" })
      assert.ok(!removed.parts.some(p => p.name === name && p.amount && !p.instruction))
    }
    assert.throws(() => prepare(item, { ...choices, "+unknown": "1" }))
  }
})

test("linked products share the same options, and only prices and quantities differ", () => {
  const links = new Map<string, string>()
  const same = (id: string, options: Option[]) => {
    const shape = JSON.stringify(options.map(o => [o.id, o.label, o.parts.map(p => [p.name, p.unit, p.station, p.removable])]))
    assert.equal(links.get(id) ?? shape, shape, id)
    links.set(id, shape)
  }
  for (const item of menuItems) {
    for (const group of item.groups) if (group.linkId) same(group.linkId, group.options)
    if (item.extrasLinkId) same(item.extrasLinkId, item.extras)
  }
  assert.deepEqual([...links.keys()].sort(), ["adicionais-pizzas", "adicionais-sanduiches", "carnes-sanduiches", "refrigerante-pizzas", "sabores-pizzas"])
})

test("all 768 pairs of pizza halves and application limits", () => {
  // Whole pizzas, as printed. Banana is not on the printed menu.
  const matrix = [
    [63,63,66,68,63,65,66,66,64,64,64,67,70,64,67,72.5],
    [51,52,54,57,51,54,54,54,53,53,53,56,58,53,57,63.5],
    [36,36,38,39,36,37,38,38,37,37,37,39,41,37,39,43.5],
  ]
  for (const [i, prices] of matrix.entries()) {
    const pizza = menuItems[10 + i]
    assert.throws(() => prepare(pizza))
    // The drink is optional.
    assert.equal(prepare(pizza, { "1ª metade":"Mussarela", "2ª metade":"Mussarela" }).price, prices[0])
    assert.equal(prepare(pizza, { "1ª metade":"Mussarela", "2ª metade":"Mussarela", "#refrigerante-guarana":"2" }).price, prices[0] + 28)
    // One Sabores group, chosen once per half under the same order-line keys as before.
    const flavours = pizza.groups.filter(g => g.halves)
    assert.equal(flavours.length,1)
    assert.ok(!pizza.groups.some(g => g.label === "1ª metade" || g.label === "2ª metade"))
    const [sabores] = flavours
    assert.equal(sabores.options.length,16)
    for (const [j, first] of sabores.options.entries()) {
      for (const [k, second] of sabores.options.entries()) {
        assert.equal(prepare(pizza, { "1ª metade": first.label, "2ª metade": second.label }).price, (prices[j] + prices[k]) / 2)
      }
    }
    // Kitchen text: one line for a whole pizza, one per half otherwise; a whole pizza uses the flavour's recipe twice.
    const whole = prepare(pizza, { "1ª metade": "Calabresa", "2ª metade": "Calabresa" })
    assert.deepEqual([...new Set(whole.parts.filter(p => p.instruction && !p.instruction.startsWith("Refrigerante")).map(p => p.instruction))], ["Inteira: Calabresa"])
    const size = pizza.name.slice(6) as keyof typeof halfScale
    assert.equal(whole.parts.filter(p => p.name === "Calabresa").reduce((sum, p) => sum + p.amount, 0), 2 * halfScale[size])
    const split = prepare(pizza, { "1ª metade": "Calabresa", "2ª metade": "Atum" })
    assert.deepEqual([...new Set(split.parts.filter(p => p.instruction && !p.instruction.startsWith("Refrigerante")).map(p => p.instruction))], ["1ª metade: Calabresa", "2ª metade: Atum"])
    assert.throws(() => prepare(pizza, { "1ª metade": "Calabresa", "2ª metade": "Inexistente" }), /Seleção inválida/)
    assert.throws(() => prepare(pizza, { "1ª metade": "Calabresa" }), /Seleção obrigatória/)
    const extras = Object.fromEntries(pizza.extras.slice(0,6).map(e => ["+" + e.label,"inteira"]))
    assert.throws(() => prepare(pizza, { "1ª metade":"Banana","2ª metade":"Bacon",...extras }))
  }
})

test("double burgers, extras and completed orders", () => {
  const burger = menuItems.find(item => item.name === "X-duplo")!
  const line = { id:"1", name:burger.name, quantity:7, ...prepare(burger, meat(burger)) }
  const order: RestaurantOrder = { id:"1", number:"1", source:"Counter", customer:"", orderType:"Pickup", status:"new",
    createdAt:"", promisedAt:"", lines:[line], total:126, stationTasks:[] }
  assert.equal(new Map(demand([order])).get("Hambúrguer (un)"),14)
  assert.deepEqual(demand([{ ...order, status:"completed" }]),[])
  assert.equal(prepare(burger,{"#carne-hamburguer":"3"}).price,24)
  assert.equal(prepare(burger,meat(burger,2)).price,28)
  assert.throws(() => prepare(burger,{"#carne-hamburguer":"5"}))
  assert.throws(() => prepare(burger,{...meat(burger),"+Bacon":"7","+Ovo":"1"}))
})
