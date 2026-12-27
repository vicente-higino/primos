import assert from "node:assert/strict"
import test from "node:test"
import { namedIn, quoted } from "../server/messaging/live/prices.ts"
import { menuItems, type MenuItem } from "../src/catalog.ts"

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
  for (const text of ["quanto é o x-tudo com bacon?", "x tudo com bacon extra ta quanto"]) assert.deepEqual(said(text), [["X-tudo com Bacon", base + extra, false, false]], text)
  assert.deepEqual(said("quanto é o x-tudo sem bacon?"), [["X-tudo", base, false, false]])
  assert.deepEqual(said("quanto é o x-tudo?"), [["X-tudo", base, false, false]])
  assert.deepEqual(said("quanto é o x-bacon?").map(r => r[0]), ["X-bacon"], "its own name is not an add-on")
  assert.deepEqual(said("x-tudo e x-egg com bacon quanto é?").map(r => r[0]).sort(), ["X-egg", "X-tudo"], "whose bacon is not known")
  assert.deepEqual(said("qual o valor da pizza média de calabresa"), [["Pizza Média 30cm, Calabresa", flavour("Calabresa") * 2, false, false]])
  assert.deepEqual(said("pizza média meia calabresa meia portuguesa quanto fica"), [["Pizza Média 30cm, Calabresa e Portuguesa", flavour("Calabresa") + flavour("Portuguesa"), false, false]])
  assert.equal(said("quanto tá a pizza de calabresa?").length, 3, "each size with its own price")
  const without = demo.map(i => i !== tudo ? i : { ...i, extras: i.extras.map(e => e.label === "Bacon" ? { ...e, stockOut: true } : e) })
  assert.deepEqual(said("quanto é o x-tudo com bacon?", without as MenuItem[]).map(r => [r[0], r[3]]), [["X-tudo", false], ["X-tudo com Bacon", true]])
})
test("a question about the menu names none", () => {
  for (const text of ["quanto custam os lanches?", "me passa os preços", "tem promoção?", "qual o valor da entrega?", "o que tem de grande?", ""]) assert.deepEqual(names(text), [], text)
  assert.deepEqual(names("quanto custa o suco?", Array.from({ length: 7 }, (_, i) => ({ ...items[7], id: "s" + i, name: "Suco " + i }))), [], "too many to list")
  assert.deepEqual(names("quanto custa o x-tudo?", [{ ...items[0], availability: "archived" }]), [])
})
