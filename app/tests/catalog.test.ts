import assert from "node:assert/strict"
import type { RestaurantOrder } from "../src/domain.ts"
import test from "node:test"
import { halfScale, menuItems, type Group } from "../src/catalog.ts"
import { demand, halfKeys, prepare } from "../src/recipes.ts"

test("all 29 listing prices, routing and choices", () => {
  const prices = [21,21,32,20.5,20.5,21,21,16,11,15,70.5,62.5,38.5,11,15,35.5,4,8,18,8,4,14.5,3,3,5,3.5,3.5,2,3.5]
  assert.equal(new Set(menuItems.map(item => item.name)).size, prices.length)
  for (const [i, item] of menuItems.entries()) {
    const station = i === 0 ? "HotDog" : i < 10 ? "Grill" : i < 13 ? "Pizza" : i < 16 ? "Fryer" : i < 22 ? "Drinks" : "Packing"
    assert.equal(prepare(item, {}, true).price, prices[i], item.name)
    // A Sabores group is chosen per half; picking one flavour for both makes a whole pizza.
    const pick = (g: Group, label: string): Record<string, string> => g.halves ? Object.fromEntries(halfKeys.map(k => [k, label])) : { [g.label]: label }
    const choices: Record<string, string> = Object.assign({}, ...item.groups.map(g => pick(g, g.options[0].label)))
    const base = prepare(item, choices)
    assert.deepEqual(base.stations, [...new Set([station, "Packing"])])
    for (const group of item.groups) {
      for (const option of group.options) {
        const selected = prepare(item, { ...choices, ...pick(group, option.label) })
        const halves = group.halves ? 2 : 1
        assert.equal(selected.price, base.price - halves * group.options[0].price + halves * option.price)
        assert.ok(selected.parts.some(part => part.instruction?.includes(option.label)))
      }
    }
    for (const extra of item.extras) {
      const changes = { ...choices, ["+" + extra.label]: station === "Pizza" ? "inteira" : "1" }
      const expected = station === "Pizza" ? 14 : (i === 8 ? 4 : 6) + Number(extra.label === "Catupiry")
      assert.equal(prepare(item, changes).price, base.price + expected)
    }
    for (const name of item.removable) {
      const removed = prepare(item, { ...choices, ["-" + name]: "remove" })
      assert.ok(!removed.parts.some(p => p.name === name && p.amount))
    }
    assert.throws(() => prepare(item, { ...choices, "+unknown": "1" }))
  }
})

test("all 768 pairs of pizza halves and application limits", () => {
  const matrix = [
    [35.25,35.25,37.75,39.25,35.25,37.75,38.25,37.75,37.75,35.25,38.25,39.25,39.25,36.25,39.25,36.25],
    [31.25,31.25,31.25,33.75,31.25,32.75,33.25,31.75,32.75,31.75,32.75,33.75,33.75,31.75,33.75,31.75],
    [19.25,19.25,22.75,26.25,19.25,21.75,22.75,22.75,21.75,19.25,21.75,26.25,26.25,21.75,26.25,21.75],
  ]
  for (const [i, prices] of matrix.entries()) {
    const pizza = menuItems[10 + i]
    assert.throws(() => prepare(pizza))
    const plain = { "1ª metade":"Mussarela", "2ª metade":"Mussarela" }
    if (i === 2) assert.equal(prepare(pizza, plain).price, 38.5)
    else assert.throws(() => prepare(pizza, plain))
    // One Sabores group, chosen once per half under the same order-line keys as before.
    const flavours = pizza.groups.filter(g => g.halves)
    assert.equal(flavours.length,1)
    assert.ok(!pizza.groups.some(g => g.label === "1ª metade" || g.label === "2ª metade"))
    const [sabores] = flavours
    assert.equal(sabores.options.length,16)
    for (const [j, first] of sabores.options.entries()) {
      for (const [k, second] of sabores.options.entries()) {
        const choices = { "1ª metade": first.label, "2ª metade": second.label, Refrigerante: "Sem refrigerante" }
        assert.equal(prepare(pizza, choices).price, prices[j] + prices[k])
      }
    }
    // Kitchen text: one line for a whole pizza, one per half otherwise; a whole pizza uses the flavour's recipe twice.
    const soda = { Refrigerante: "Sem refrigerante" }
    const whole = prepare(pizza, { "1ª metade": "Calabresa", "2ª metade": "Calabresa", ...soda })
    assert.deepEqual([...new Set(whole.parts.filter(p => p.instruction && !p.instruction.startsWith("Refrigerante")).map(p => p.instruction))], ["Inteira: Calabresa"])
    const size = pizza.name.slice(6) as keyof typeof halfScale
    assert.equal(whole.parts.filter(p => p.name === "Calabresa").reduce((sum, p) => sum + p.amount, 0), 2 * halfScale[size])
    const split = prepare(pizza, { "1ª metade": "Calabresa", "2ª metade": "Atum", ...soda })
    assert.deepEqual([...new Set(split.parts.filter(p => p.instruction && !p.instruction.startsWith("Refrigerante")).map(p => p.instruction))], ["1ª metade: Calabresa", "2ª metade: Atum"])
    assert.throws(() => prepare(pizza, { "1ª metade": "Calabresa", "2ª metade": "Inexistente", ...soda }), /Seleção inválida/)
    assert.throws(() => prepare(pizza, { "1ª metade": "Calabresa", ...soda }), /Seleção obrigatória/)
    const extras = Object.fromEntries(pizza.extras.slice(0,6).map(e => ["+" + e.label,"inteira"]))
    assert.throws(() => prepare(pizza, { "1ª metade":"Banana","2ª metade":"Bacon",Refrigerante:"Sem refrigerante",...extras }))
  }
})

test("double burgers, extras and completed orders", () => {
  const burger = menuItems.find(item => item.name === "X-duplo")!
  const line = { id:"1", name:burger.name, quantity:7, ...prepare(burger) }
  const order: RestaurantOrder = { id:"1", number:"1", source:"Counter", customer:"", orderType:"Pickup", status:"new",
    createdAt:"", promisedAt:"", lines:[line], total:147, stationTasks:[] }
  assert.equal(new Map(demand([order])).get("Hambúrguer (un)"),14)
  assert.deepEqual(demand([{ ...order, status:"completed" }]),[])
  assert.equal(prepare(burger,{"+Carne":"1"}).price,27)
  assert.throws(() => prepare(burger,{"+Carne":"7","+Ovo":"1"}))
})
