import assert from "node:assert/strict"
import test from "node:test"
import { menuItems } from "../src/catalog.ts"
import type { MenuItem } from "../src/catalog.ts"
import { changedParts, itemNotes, linkKey, reviewItem, type MarketItem } from "../src/marketplace.ts"
import { prepare } from "../src/recipes.ts"
import { marketDetails } from "../server/ifood/provider.ts"
import { example } from "../server/ifood/simulator.ts"

// The published menu gives products and repeatable options stable ids; do the same to the seed catalog.
const menu: MenuItem[] = menuItems.map((product, i) => ({ ...product, id: "p" + i, availability: "active", minutes: null, prices: {},
  groups: product.groups.map((g, j) => ({ ...g, options: g.options.map((o, k) => ({ ...o, id: `p${i}-${j}-${k}` })) })) }))
const byName = (name: string) => menu.find(i => i.name === name)!
const item = (name: string, extra: Partial<MarketItem> = {}): MarketItem => ({ name, quantity: 1, unitCents: 1000, options: [], ...extra })
const option = (group: string, name: string, quantity = 1) => ({ group, name, quantity, unitCents: 0 })

test("matches products by code, name or a saved link, in that order of trust", () => {
  const code = byName("X-bacon").id
  assert.equal(reviewItem(item("Outro nome", { code }), menu, {}).product?.name, "X-bacon")
  assert.equal(reviewItem(item("x-tudo "), menu, {}).matched, "name")
  const unknown = item("Lanche do app", { code: "APP-1" })
  assert.equal(reviewItem(unknown, menu, {}).product, undefined)
  assert.match(reviewItem(unknown, menu, {}).issue!, /produto/)
  assert.equal(reviewItem(unknown, menu, { [linkKey(unknown)]: code }).matched, "link")
  assert.equal(reviewItem(unknown, menu, { [linkKey(unknown)]: code }, { productId: byName("X-tudo").id, choices: {} }).product?.name, "X-tudo")
})

test("turns known options into recipe choices and keeps the rest as a note", () => {
  const burger = item("X-tudo", { notes: "Bem passado", options: [option("Adicionais", "Bacon", 2), option("Molhos", "Molho verde")] })
  assert.equal(reviewItem(burger, menu, {}).missing[0].label, "Carne")
  const [group] = byName("X-tudo").groups, meat = "#" + group.options[0].id
  const review = reviewItem(burger, menu, {}, { choices: { [meat]: "1" } })
  assert.deepEqual(review.changes, { "+Bacon": "2", [meat]: "1" })
  assert.deepEqual(review.unmatched, ["Molho verde"])
  assert.equal(itemNotes(burger, review), "Bem passado · Molho verde")
  assert.equal(review.issue, undefined)
})

test("asks for a required choice iFood did not send and never replaces one it did", () => {
  const dog = item("Cachorro quente (20cm)")
  const open = reviewItem(dog, menu, {})
  assert.equal(open.missing[0].label, "Recheio")
  assert.ok(open.issue)
  const filled = reviewItem(dog, menu, {}, { choices: open.missing[0].options[1].set })
  assert.equal(filled.changes.Recheio, "Linguiça")
  assert.equal(filled.issue, undefined)
  const chosen = reviewItem({ ...dog, options: [option("Recheio", "Salsicha")] }, menu, {}, { choices: { Recheio: "Linguiça" } })
  assert.equal(chosen.changes.Recheio, "Salsicha")
})

test("fills both halves of every pizza and yields a recipe the server accepts", () => {
  for (const pizza of menu.filter(i => i.groups.some(g => g.options.some(o => o.label === "Calabresa")))) {
    const base = item(pizza.name, { options: [option("1ª metade", "Calabresa"), option("2ª metade", "Bacon")] })
    let review = reviewItem(base, menu, {})
    assert.equal(review.changes["1ª metade"], "Calabresa")
    assert.equal(review.changes["2ª metade"], "Bacon")
    let choices = {}
    for (let step = 0; review.missing.length && step < 10; step++) {
      choices = { ...choices, ...review.missing[0].options[0].set }
      review = reviewItem(base, menu, {}, { choices })
    }
    assert.equal(review.issue, undefined, pizza.name)
    assert.doesNotThrow(() => prepare(pizza, review.changes, false, menu))
  }
})

test("every catalog product can be completed by staff choices alone", () => {
  for (const product of menu) {
    let choices = {}
    let review = reviewItem(item(product.name, { code: product.id }), menu, {})
    for (let step = 0; review.missing.length && step < 20; step++) {
      choices = { ...choices, ...review.missing[0].options[0].set }
      review = reviewItem(item(product.name, { code: product.id }), menu, {}, { choices })
    }
    assert.equal(review.issue, undefined, product.name + ": " + review.issue)
  }
})

test("a sold-out product blocks acceptance", () => {
  const sold = menu.map(i => i.name === "X-tudo" ? { ...i, availability: "soldOut" as const } : i)
  assert.match(reviewItem(item("X-tudo"), sold, {}).issue!, /indisponível/)
})

test("names what an iFood change touched, whatever the key order", () => {
  const before = example("cash")
  const { payment, ...rest } = before
  assert.deepEqual(changedParts(before, { payment: Object.fromEntries(Object.entries(payment).reverse()) as typeof payment, ...rest }), [])
  assert.deepEqual(changedParts(before, { ...before, notes: "Sem talher", delivery: { ...before.delivery!, address: "Rua Nova, 1" } }), ["Observação", "Endereço"])
  assert.deepEqual(changedParts(before, { ...before, deadline: new Date(0).toISOString() }), [])
})

test("provider details must agree with their own total", () => {
  for (const kind of ["paid", "cash", "pickup", "unknown", "scheduled"] as const) assert.ok(marketDetails.safeParse(example(kind)).success, kind)
  const paid = example("paid")
  assert.equal(marketDetails.safeParse({ ...paid, totalCents: paid.totalCents - 1 }).success, false)
  assert.equal(marketDetails.safeParse({ ...paid, delivery: undefined }).success, false)
  assert.equal(marketDetails.safeParse({ ...example("cash"), payment: { online: false, method: "cash", changeForCents: 1 } }).success, false)
})
