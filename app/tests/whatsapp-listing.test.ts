// Only what the customer asked for: no add-on they never mentioned, and a list of ingredients means those alone.
import assert from "node:assert/strict"
import test from "node:test"
import type { MenuItem } from "../src/catalog.ts"

process.env.DATABASE_URL ??= "postgresql://none@127.0.0.1:1/none"
const { menuItems } = await import("../src/catalog.ts")
const { applyDecision, emptyCart } = await import("../server/messaging/live/cart.ts")
const { listed, mentioned, parts } = await import("../server/messaging/live/listing.ts")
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
