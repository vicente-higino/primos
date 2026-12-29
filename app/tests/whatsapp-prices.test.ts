import assert from "node:assert/strict"
import test from "node:test"
import type { Sale } from "../server/messaging/live/cart.ts"
import { namedIn, paidExtra, quoted } from "../server/messaging/live/prices.ts"
import { prepare, usesHalves } from "../src/recipes.ts"
import type { MenuItem } from "../src/catalog.ts"
import { menuItems } from "./whatsapp-menu.ts"

// Nothing here reads the database, but the cart imports it.
process.env.DATABASE_URL ??= "postgresql://none@127.0.0.1:1/none"
const { applyDecision, emptyCart } = await import("../server/messaging/live/cart.ts")

const items = ["X-tudo", "X-tudo duplo", "X-bacon", "Pizza média", "Pizza grande", "Coca-Cola lata", "Coca-Cola 2 L", "Suco de laranja", "Batata frita"].map((name, i) => ({ id: "p" + i, name, availability: "active" }) as MenuItem)
const names = (text: string, menu = items) => namedIn(text, menu).map(i => i.name)

test("the products a price question names", () => {
  for (const text of ["quanto custa o X-tudo?", "xtudo quanto é", "preço dos x tudos"]) assert.deepEqual(names(text), ["X-tudo"], text)
  assert.deepEqual(names("quanto é o x-tudo duplo?"), ["X-tudo duplo"], "never the shorter name inside it")
  assert.deepEqual(names("x-tudo duplo e x-tudo, quanto fica?"), ["X-tudo", "X-tudo duplo"])
  assert.deepEqual(names("quanto tá a pizza?"), ["Pizza média", "Pizza grande"])
  assert.deepEqual(names("quanto custa a pizza grande de calabresa"), ["Pizza grande"])
  const long = ["Pizza Gigante 45cm", "Pizza Média 30cm"].map((name, i) => ({ ...items[0], id: "l" + i, name }))
  assert.deepEqual(names("quanto é a pizza média?", long), ["Pizza Média 30cm"]); assert.deepEqual(names("quanto é a gigante?", long), [])
  assert.deepEqual(names("quanto é a coca?"), ["Coca-Cola lata", "Coca-Cola 2 L"])
  assert.deepEqual(names("valor da batata"), ["Batata frita"])
})
const options = (list: MenuItem["extras"]) => list.map((o, i) => ({ ...o, id: "o" + i }))
const demo = menuItems.map((p, i): MenuItem => ({ ...p, id: "d" + i, availability: "active", minutes: null, prices: {}, extras: options(p.extras), groups: p.groups.map(g => ({ ...g, options: options(g.options) })) }))
const said = (text: string, menu = demo) => quoted(text, menu).map(r => [r.name, r.cents, r.from, r.out])
test("what is asked beside the product counts in its price", () => {
  const tudo = demo.find(i => i.name === "X-tudo")!, bacon = tudo.extras.find(e => e.label === "Bacon")!, pizza = demo.find(i => i.name === "Pizza Média 30cm")!, halves = pizza.groups.find(g => g.halves)!
  const flavour = (label: string) => Math.round(halves.options.find(o => o.label === label)!.price * 100), base = Math.round(tudo.base * 100), extra = Math.round(bacon.price * 100)
  assert.ok(extra > 0)
  for (const text of ["quanto é o x-tudo com bacon extra?", "x tudo com mais bacon ta quanto", "quanto fica o x-tudo com 2 bacons"]) assert.deepEqual(said(text), [["X-tudo com Bacon", base + extra, false, false]], text)
  // The recipe has bacon already.
  assert.deepEqual(quoted("quanto é o x-tudo com bacon?", demo).map(r => [r.name, r.cents, r.included]), [["X-tudo", base, ["Bacon"]]])
  const paid = (text: string, asked = 1, extra = bacon, item = tudo) => paidExtra(item, extra, {}, text, asked).paid
  for (const text of ["um x-tudo com bacon", "mais um x-tudo com bacon", "2 x-tudo com bacon", "quero mais xtudo com bacon", "x-tudo com 1 bacon"]) assert.equal(paid(text), 0, text)
  for (const text of ["x-tudo com bacon extra", "x-tudo com extra de bacon", "bacon em dobro", "coloca mais um bacon", "Bacon a mais", "um x-tudo com bacon, mais bacon"]) assert.equal(paid(text), 1, text)
  assert.equal(paid("x-tudo com dois bacons", 2), 1, "it has one already"); assert.equal(paid("x-tudo com mais 2 bacons", 2), 2)
  const duplo = demo.find(i => i.name === "X-duplo")!, meat = duplo.extras.find(e => e.label === "Carne")!
  assert.equal(paid("x-duplo com 2 carnes", 2, meat, duplo), 0, "as it comes"); assert.equal(paid("x-duplo com 3 carnes", 3, meat, duplo), 1)
  assert.deepEqual(said("quanto é o x-tudo com mais 2 bacons?")[0].slice(0, 2), ["X-tudo com 2× Bacon", base + 2 * extra])
  assert.deepEqual(said("quanto é o x-tudo com cheddar?")[0].slice(0, 2), ["X-tudo com Cheddar", base + Math.round(tudo.extras.find(e => e.label === "Cheddar")!.price * 100)])
  assert.deepEqual(said("quanto é o x-tudo sem bacon?"), [["X-tudo", base, false, false]])
  assert.deepEqual(said("quanto é o x-tudo?"), [["X-tudo", base, false, false]])
  assert.deepEqual(said("quanto é o x-bacon?").map(r => r[0]), ["X-bacon"], "its own name is not an add-on")
  assert.deepEqual(said("x-tudo e x-egg com bacon quanto é?").map(r => r[0]).sort(), ["X-egg", "X-tudo"], "whose bacon is not known")
  assert.deepEqual(said("qual o valor da pizza média de calabresa"), [["Pizza Média 30cm, Calabresa", flavour("Calabresa") * 2, false, false]])
  assert.deepEqual(said("pizza média meia calabresa meia portuguesa quanto fica"), [["Pizza Média 30cm, Calabresa e Portuguesa", flavour("Calabresa") + flavour("Portuguesa"), false, false]])
  assert.equal(said("quanto tá a pizza de calabresa?").length, 3, "each size with its own price")
  const without = demo.map(i => i !== tudo ? i : { ...i, extras: i.extras.map(e => e.label === "Bacon" ? { ...e, stockOut: true } : e) })
  assert.deepEqual(said("quanto é o x-tudo com bacon extra?", without as MenuItem[]).map(r => [r[0], r[3]]), [["X-tudo", false], ["X-tudo com Bacon", true]])
})
test("a question about the menu names none", () => {
  for (const text of ["quanto custam os lanches?", "me passa os preços", "tem promoção?", "qual o valor da entrega?", "o que tem de grande?", ""]) assert.deepEqual(names(text), [], text)
  assert.deepEqual(names("quanto custa o suco?", Array.from({ length: 7 }, (_, i) => ({ ...items[7], id: "s" + i, name: "Suco " + i }))), [], "too many to list")
  assert.deepEqual(names("quanto custa o x-tudo?", [{ ...items[0], availability: "archived" }]), [])
})

test("every product and flavour: included is never charged, more is, and what is taken out leaves", () => {
  let included = 0, charged = 0, removed = 0
  const swapped: string[] = []
  const order = (item: MenuItem, more: object, text: string) => applyDecision(emptyCart(), { intent: "order", type: null, address: null, payment: null, change: null, name: null, doubt: null, category: null,
    edits: [{ op: "add", line: null, product: demo.indexOf(item) + 1, quantity: 1, without: [], choices: [], extras: [], note: null, ...more }] }, text, { products: demo, categories: [], menu: { items: demo, version: 1, stockVersion: 0 } } as unknown as Sale, [])
  for (const item of demo) {
    const g = item.groups.findIndex(g => g.halves)
    for (const flavour of g < 0 ? [null] : item.groups[g].options) {
      const choices = flavour ? [{ group: g + 1, option: item.groups[g].options.indexOf(flavour) + 1, quantity: 1, half: "both" }] : [], called = item.name + (flavour ? " de " + flavour.label : "")
      const own = [...item.parts, ...flavour?.parts ?? []], plain = prepare(item, order(item, { choices }, called).cart.lines[0].changes, true, demo).price
      item.extras.forEach((extra, e) => {
        const has = extra.parts.every(p => own.some(o => o.name === p.name || o.name.startsWith(p.name + " ") || p.name.startsWith(o.name + " "))), one = Math.round(extra.price * 100) * (usesHalves(item) ? 2 : 1), beside = called + " com " + extra.label
        const costs = (text: string) => { const { cart, answer } = order(item, { choices, extras: [{ extra: e + 1, quantity: 1, half: "both" }] }, text); assert.equal(answer, undefined, text)
          // The sandwich that already comes with it, and nothing charged on top.
          const line = cart.lines[0]; if (line.productId !== item.id) { swapped.push(text + " → " + line.name); assert.ok(!Object.keys(line.changes).some(k => k.startsWith("+")), text); return one }
          return Math.round((prepare(item, cart.lines[0].changes, true, demo).price - plain) * 100) }
        assert.equal(costs(beside), has ? 0 : one, beside)
        assert.equal(costs(beside + " extra"), one, beside + " extra")
        if (has) included++; else charged++
      })
      for (const name of new Set([...item.removable, ...(flavour?.parts ?? []).filter(p => p.removable).map(p => p.name)])) {
        const { changes } = order(item, { choices, without: [name] }, called + " sem " + name).cart.lines[0], made = prepare(item, changes, true, demo), said = called + " sem " + name
        assert.equal(changes["-" + name], "remove", said); assert.equal(made.price, plain, said)
        assert.ok(!made.parts.some(p => p.name === name && p.amount > 0), said)
        removed++
      }
    }
  }
  assert.deepEqual(swapped.sort(), ["Hambúrguer com Queijo prato → X-burguer", "X-bacon com Ovo → X-tudo", "X-egg com Bacon → X-tudo"], "the same recipe, whole")
  assert.ok(included > 30 && charged > 100 && removed > 100, [included, charged, removed].join())
})
