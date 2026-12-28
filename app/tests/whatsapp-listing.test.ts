// Only what the customer asked for: no add-on they never mentioned, and a list of ingredients means those alone.
import assert from "node:assert/strict"
import test from "node:test"
import type { MenuItem } from "../src/catalog.ts"

process.env.DATABASE_URL ??= "postgresql://none@127.0.0.1:1/none"
const { menuItems } = await import("../src/catalog.ts")
const { applyDecision, emptyCart } = await import("../server/messaging/live/cart.ts")
const { choicesOff, listed, mentioned, onlyTakesOff, parts, relishOf, removals, takenOff } = await import("../server/messaging/live/listing.ts")
type Decision = Parameters<typeof applyDecision>[1]

const ids = (options: MenuItem["extras"]) => options.map((o, i) => ({ ...o, id: "o" + i }))
const items = menuItems.map((p, i): MenuItem => ({ ...p, id: "p" + i, availability: "active", minutes: null, prices: {}, extras: ids(p.extras), groups: p.groups.map(g => ({ ...g, options: ids(g.options) })) }))
const of = (name: string) => items.find(i => i.name === name)!, dog = of("Cachorro quente (20cm)")
type Edit = Partial<Decision["edits"][number]>
const order = (text: string, ...edits: ({ name: string; extras?: string[] } & Omit<Edit, "extras">)[]) => {
  const d = { intent: "order", type: null, address: null, payment: null, change: null, name: null, doubt: null, category: null, edits: edits.map(({ name, extras = [], ...more }) => ({ op: "add", line: null, product: items.indexOf(of(name)) + 1, quantity: 1, without: [], choices: [], note: null, ...more,
    extras: extras.map(label => ({ extra: of(name).extras.findIndex(e => e.label === label) + 1, quantity: 1, half: "both" })) })) } as Decision
  return applyDecision(emptyCart(), d, text, { products: items, categories: [], menu: { items, version: 1, stockVersion: 0 } }, [])
}
const off = (changes: Record<string, string>) => Object.keys(changes).filter(k => k.startsWith("-")).map(k => k.slice(1)).sort(), plus = (changes: Record<string, string>) => Object.keys(changes).filter(k => k.startsWith("+")).map(k => k.slice(1))

test("the order that went wrong: three add-ons nobody asked for, and the whole recipe", () => {
  const { cart, answer, lead } = order("1 linguiça com milho maio batata pagar no crédito rua padre boss 672", { name: dog.name, extras: ["Queijo prato", "Catupiry", "Bacon"] })
  assert.equal(answer, undefined); assert.deepEqual(plus(cart.lines[0].changes), [])
  assert.deepEqual(off(cart.lines[0].changes), dog.removable.filter(n => !["Milho", "Maionese", "Batata palha"].includes(n)).sort())
  assert.equal(lead, 'Cachorro quente (20cm) só com maionese, milho e batata palha. Se quiser completo, escreva "completo".')
})

test("no product takes an add-on, or loses an ingredient, that the customer never mentioned", () => {
  let checked = 0
  for (const item of items) for (const { label } of item.extras) {
    assert.deepEqual(plus(order("quero um " + item.name + ", pago no crédito, rua padre boss 672", { name: item.name, extras: [label] }).cart.lines[0].changes).filter(l => !item.name.includes(l)), [], item.name + " + " + label)
    assert.ok(mentioned(item, label, `um ${item.name} com ${label} extra`), label)
    const asked = order(`um ${item.name} com ${label} extra`, { name: item.name, extras: [label] }).cart.lines[0]
    assert.deepEqual(plus(asked.changes), [label], item.name + " + " + label); assert.deepEqual(off(asked.changes), [])
    checked++
  }
  assert.ok(checked > 80)
  for (const item of items.filter(i => i.removable.length)) {
    assert.deepEqual(off(order("um " + item.name, { name: item.name, without: [item.removable[0]] }).cart.lines[0].changes), [])
    assert.deepEqual(off(order(`um ${item.name} sem ${item.removable[0]}`, { name: item.name, without: [item.removable[0]] }).cart.lines[0].changes), [item.removable[0]])
  }
})

test("a list means only those, in every product that has ingredients to take off", () => {
  const some = items.filter(i => i.removable.length > 3); assert.ok(some.length > 6)
  for (const item of some) {
    const { cart, answer } = order(`um ${item.name} com milho, maionese e batata palha`, { name: item.name }), gone = off(cart.lines[0].changes)
    assert.equal(answer, undefined)
    for (const name of ["Milho", "Maionese", "Batata palha"]) assert.ok(!gone.includes(name))
    for (const name of ["Ketchup", "Ervilha", "Cebola crua", "Queijo ralado"]) assert.ok(gone.includes(name), item.name + " " + name)
    // What is sold as an add-on is what the sandwich is made of.
    for (const { label } of item.extras) assert.ok(!gone.includes(label), item.name + " lost " + label)
  }
})

test("what is not a list leaves the recipe whole", () => {
  for (const text of ["um x-tudo com bacon", "um x-tudo com bacon e ovo", "um x-tudo sem milho e sem ervilha", "um x-tudo completo com milho e batata", "um x-tudo com tudo", "um x-tudo com mais milho e batata", "um x-tudo", "um x-tudo pra rua do milho 12, perto da batata"])
    assert.equal(listed(of("X-tudo"), parts(text, 1)![0]), null, text)
  assert.equal(listed(dog, "um cachorro quente com queijo prato"), null)
  assert.deepEqual(listed(dog, "um cachorro quente com queijo ralado e milho")!.keep, ["Milho", "Queijo ralado"])
  // One alone may only be praise for what comes, so it is asked.
  const one = order("um cachorro quente com milho", { name: dog.name })
  assert.equal(one.answer?.asked, "only"); assert.match(one.answer!.body, /só com milho ou completo\?/); assert.deepEqual(off(one.cart.lines[0].changes), [])
  assert.ok(one.cart.only!.remove.includes("Ketchup"))
  assert.equal(order("um cachorro quente só com milho", { name: dog.name }).answer, undefined)
})

test("several items keep their own lists, and in doubt nothing is taken off", () => {
  const { cart } = order("um cachorro quente com milho e maionese, um x-tudo e 2 guaravitas", { name: dog.name }, { name: "X-tudo" }, { name: "Guaravita", quantity: 2 })
  assert.ok(off(cart.lines[0].changes).includes("Ketchup")); assert.deepEqual(off(cart.lines[1].changes), [])
  assert.deepEqual(parts("dois x-tudo, um sem cebola", 2), ["dois x tudo", "um sem cebola"])
  assert.equal(parts("x-tudo e x-bacon com milho e batata", 2), null)
})

test("short and misspelt names count, and a shared word does not charge", () => {
  for (const [label, text] of [["Cheddar", "com chedar"], ["Catupiry", "com catupiri"], ["Bacon", "com bacom"], ["Queijo prato", "com queijo prato"], ["Queijo prato", "queijo extra"]]) assert.ok(mentioned(dog, label, text), text)
  for (const [label, text] of [["Queijo prato", "com queijo"], ["Bacon", "rua padre boss"], ["Catupiry", "que tal"], ["Presunto", "qual o preço"]]) assert.ok(!mentioned(dog, label, text), text)
})

const pizza = of("Pizza Gigante 45cm"), soda = pizza.groups.find(g => g.label === "Refrigerante")!.options[1].label, withSoda = { "1ª metade": "Portuguesa", "2ª metade": "Portuguesa", Refrigerante: soda }
const lineOf = (item: MenuItem, changes: Record<string, string> = {}, quantity = 1) => ({ id: "l-" + item.id, productId: item.id, quantity, changes })
test("a choice such as the drink of a pizza is taken off like anything else", () => {
  let checked = 0
  for (const item of items) for (const group of item.groups) {
    const none = group.options.find(o => o.label.startsWith("Sem ")), other = group.options.find(o => !o.label.startsWith("Sem "))
    if (!none || !other || none.label.includes(" ou ")) continue
    for (const text of ["Tira o refri", "sem refrigerante", "não quero o refri", "pode tirar o refrigerante por favor", "tira o guaraná"]) {
      assert.deepEqual(onlyTakesOff([lineOf(item, { [group.label]: other.label })], items, text), { line: "l-" + item.id, set: { [group.label]: none.label } }, item.name + ": " + text)
      checked++
    }
  }
  assert.equal(checked, 15)
  // Of two things in one choice, only what was named goes, and that is for the model or a person.
  const fries = of("Batata grande 465g")
  assert.deepEqual(choicesOff(fries, { Cobertura: "Com cheddar e Catupiry" }, "tira o cheddar"), [])
  assert.equal(choicesOff(fries, { Cobertura: "Com cheddar" }, "tira o cheddar").length, 1)
  assert.equal(choicesOff(fries, { Cobertura: "Com cheddar e Catupiry" }, "sem cheddar e sem catupiry").length, 1)
})
test("in any doubt the message is read whole", () => {
  const cart = [lineOf(pizza, withSoda)]
  for (const text of ["troca o refri por coca", "tira o refri e paga no pix", "tira a cebola", "tira o tomate e o refri", "com refri", "mais um refri", "tira tudo", "um x-tudo sem refri"]) assert.equal(onlyTakesOff(cart, items, text), null, text)
  assert.equal(onlyTakesOff([...cart, lineOf(of("Pizza Família 40cm"), withSoda)], items, "tira o refri"), null, "two pizzas with one each")
  assert.equal(onlyTakesOff([...cart, lineOf(of("Refrigerante 2l ou 1,5l"))], items, "tira o refri"), null, "or the bottle on its own")
  assert.equal(onlyTakesOff([lineOf(pizza, { ...withSoda, Refrigerante: "Sem refrigerante" })], items, "tira o refri"), null)
  // A whole item of its own.
  assert.deepEqual(onlyTakesOff([...cart, lineOf(of("Guaravita"))], items, "tira a guaravita"), { line: "l-" + of("Guaravita").id })
  assert.equal(onlyTakesOff([lineOf(of("Guaravita"), {}, 3)], items, "tira a guaravita"), null, "how many of the three is not said")
  assert.deepEqual(takenOff("sem cebola com bacon, e tira o ovo"), ["cebola", "e", "o", "ovo"].filter(w => w !== "e"))
})
test("whoever takes something off is never offered things to add", () => {
  const { cart, answer } = order("tira o refri", { name: pizza.name, choices: [{ group: 1, option: pizza.groups[0].options.findIndex(o => o.label === "Portuguesa") + 1, quantity: 1, half: "both" }, { group: 2, option: 2, quantity: 1, half: "both" }], note: "sem refri" })
  assert.equal(answer, undefined); assert.equal(cart.lines[0].changes.Refrigerante, "Sem refrigerante")
  const asked = order("tira o abacaxi", { name: pizza.name, note: "sem abacaxi" }).answer; assert.doesNotMatch(asked!.body, /acrescentar/)
  assert.deepEqual(removals(pizza, withSoda).slice(0, 1), ["refrigerante"])
})

const relish = ["Cebola crua", "Pimentão cru", "Tomate cru"]
test("molho is the tomato, onion and pepper of every burger and hot dog, and the sauce of a pizza", () => {
  const with3 = items.filter(i => relish.every(name => i.removable.includes(name))); assert.ok(with3.length >= 9)
  for (const item of with3) {
    assert.deepEqual(relishOf(item).sort(), relish, item.name)
    // As the model answered: the two it knew, and a doubt. Or the word itself, or nothing at all about it.
    for (const more of [{ without: ["Milho", "Ervilha"] }, { without: ["Milho", "Ervilha", "Molho"] }]) {
      const { cart } = order(`quero 1 ${item.name} sem milho ervilha molho, vou retirar`, { name: item.name, ...more })
      assert.deepEqual(off(cart.lines[0].changes), [...relish, "Ervilha", "Milho"].sort(), item.name)
    }
    assert.deepEqual(Object.keys(onlyTakesOff([lineOf(item)], items, "tira o molho")!.set!).sort(), relish.map(n => "-" + n))
    // Asked for, it stays with whatever else was.
    assert.deepEqual(off(order(`um ${item.name} com milho e molho`, { name: item.name }).cart.lines[0].changes).filter(n => [...relish, "Milho"].includes(n)), [])
    assert.ok(off(order(`um ${item.name} com milho e molho`, { name: item.name }).cart.lines[0].changes).includes("Ketchup"))
    assert.deepEqual(off(order("um " + item.name, { name: item.name }).cart.lines[0].changes), [])
  }
  // One letter away from milho, and another thing.
  const kept = order("um x-duplo com molho e batata palha", { name: "X-duplo" }).cart.lines[0].changes; assert.ok("-Milho" in kept); assert.ok(!("-Tomate cru" in kept) && !("-Batata palha" in kept))
  assert.deepEqual(off(order("um x-duplo sem molho", { name: "X-duplo" }).cart.lines[0].changes), relish)
  for (const item of items.filter(i => i.name.startsWith("Pizza"))) { assert.deepEqual(relishOf(item), []); assert.equal(onlyTakesOff([lineOf(item)], items, "tira o molho"), null) }
  // Beside a pizza it may be either, unless each item can be told apart.
  const burger = of("X-duplo"); assert.equal(onlyTakesOff([lineOf(burger), lineOf(pizza, withSoda)], items, "tira o molho"), null)
  const two = order("uma gigante sem molho e um x-duplo", { name: pizza.name }, { name: burger.name }).cart.lines; assert.deepEqual(off(two[1].changes), [])
  assert.deepEqual(off(order("uma gigante e um x-duplo sem molho", { name: pizza.name }, { name: burger.name }).cart.lines[1].changes), relish)
})
