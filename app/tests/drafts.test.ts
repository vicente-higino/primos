import assert from "node:assert/strict"
import test from "node:test"
import { menuItems, type MenuItem } from "../src/catalog.ts"
import { initialPlan } from "../src/areas.ts"
import { restoreSale, savedSale, type OpenedDraft } from "../src/drafts.ts"
import { initialChoices } from "../src/recipes.ts"
import { blankDelivery, blankSale, type Sale } from "../src/sale.ts"

const items: MenuItem[] = menuItems.map(item => ({ ...item, id: item.name, availability: "active", minutes: null, prices: {} }))
const menuWith = (name: string, change: Partial<MenuItem>) => ({ version: 2, canEdit: false, items: items.map(item => item.name === name ? { ...item, ...change } : item) })
const menu = { ...menuWith("", {}), version: 1 }
let id = 0
const newId = () => "new-" + ++id
const line = (name: string, changes: Record<string, string> = {}, quantity = 1, notes?: string) => ({ id: newId(), productId: name, name, quantity, changes: { ...initialChoices(items.find(item => item.name === name)!, items), ...changes }, notes })
const typed = (change: Partial<Sale>): Sale => ({ ...blankSale, cartMenu: menu, ...change })
const store = (sale: Sale): OpenedDraft => ({ seq: 1, sale: JSON.parse(JSON.stringify(savedSale(sale, menu))), customer: null, chat: null })
const restore = (saved: OpenedDraft, now: Parameters<typeof restoreSale>[1] = menu, plan = initialPlan) => restoreSale(saved, now, plan, null, newId)
const burger = items.find(item => item.name === "X-duplo")!

test("an empty form is not a draft", () => {
  assert.equal(savedSale(blankSale, menu), null)
  assert.equal(savedSale({ ...blankSale, source: "Phone", orderType: "Delivery" }, menu), null)
})

test("everything keyed in comes back unchanged, half-made choices included", () => {
  const sale = typed({ source: "Phone", orderType: "Delivery", customer: "Ana Fictícia", notes: "Sem pressa",
    delivery: { ...blankDelivery, phone: "(21) 97", address: "Rua Fic", reference: "Portão", collection: "cash", tendered: "100" },
    draft: [line("X-duplo", { "-Cebola": "remove", "+Bacon": "2" }, 3, "Bem passado"), line("Pizza Gigante 45cm", { "1ª metade": "Calabresa" })] })
  const back = restore(store(sale))
  assert.equal(back.repeated, undefined)
  const plain = (lines: Sale["draft"]) => lines.map(({ productId, quantity, changes, notes }) => ({ productId, quantity, changes, notes }))
  assert.deepEqual(plain(back.draft), plain(sale.draft))
  for (const key of ["source", "orderType", "customer", "notes", "remember"] as const) assert.deepEqual(back[key], sale[key])
  assert.deepEqual({ ...back.delivery, areaVersion: undefined }, { ...sale.delivery, areaVersion: undefined })
  assert.equal(back.cartMenu, menu)
})

test("a price change, a removed option and an unavailable product are all pointed out", () => {
  const saved = store(typed({ draft: [line("X-duplo", { "+Bacon": "1" }, 2), line("X-egg")] }))
  const now = { ...menuWith("X-duplo", { base: burger.base + 2, extras: burger.extras.filter(extra => extra.label !== "Bacon") }) }
  now.items = now.items.map(item => item.name === "X-egg" ? { ...item, availability: "soldOut" } : item)
  const back = restore(saved, now)
  assert.deepEqual(back.repeated?.unavailable, ["1× X-egg"])
  assert.match(back.repeated!.flags[0].text, /Saiu do cardápio: \+ Bacon · Preço: R\$/)
  assert.deepEqual(back.draft.map(l => l.changes), [{ "#carne-hamburguer": "2" }])
  assert.equal(back.cartMenu?.version, 2)
  // Warnings the operator has not settled survive a second refresh.
  const again = restore({ ...saved, sale: JSON.parse(JSON.stringify(savedSale(back, now))) }, now)
  assert.deepEqual(again.repeated?.unavailable, ["1× X-egg"])
  assert.equal(again.repeated?.flags[0].text, back.repeated!.flags[0].text)
})

test("a changed default choice is flagged even at the same price", () => {
  const cola = items.find(item => item.name === "Lata")!
  const other = cola.groups[0].options.find(option => option.label !== "Coca")!.label
  const withDefault = (label: string) => menuWith("Lata", { groups: cola.groups.map(group => ({ ...group, defaultLabel: label })) })
  const sale = { ...typed({ draft: [line("Lata")] }), cartMenu: withDefault("Coca") }
  assert.equal(restore(store(sale), withDefault("Coca")).repeated, undefined)
  assert.equal(restore(store(sale), withDefault(other)).repeated?.flags[0].text, "Opções do produto mudaram")
})

test("a linked customer is stored by id and returns as registered now", () => {
  const profile = { id: 7, version: 1, name: "Beto Fictício", phone: "21977770000", addresses: [] }
  const sale = typed({ orderType: "Delivery", customer: profile.name, profile, delivery: { ...blankDelivery, phone: profile.phone, address: "Rua Fictícia, 10" } })
  const saved = store(sale)
  assert.doesNotMatch(JSON.stringify(saved.sale), /Beto|21977770000/)
  const back = restore({ ...saved, customer: { ...profile, version: 2, name: "Beto Novo" } })
  assert.deepEqual([back.customer, back.profile?.version, back.delivery.phone], ["Beto Novo", 2, profile.phone])
  assert.match(restore(saved).repeated!.warnings![0], /Cadastro do cliente não encontrado/)
})

test("an address left over from another order type is not stored", () => {
  const saved = savedSale(typed({ orderType: "Pickup", customer: "Ana", delivery: { ...blankDelivery, phone: "21977770000", address: "Rua Fictícia, 10" } }), menu)
  assert.equal(saved?.delivery, undefined)
})

test("a new delivery fee is applied and shown", () => {
  const saved = store(typed({ orderType: "Delivery", delivery: { ...blankDelivery, phone: "21977770000", address: "Rua Fictícia, 10", fee: "5.00", areaVersion: 1, areaId: "default" } }))
  const back = restore(saved, menu, { version: 2, feeCents: 700, minutes: 30, areas: [] })
  assert.deepEqual([back.delivery.fee, back.delivery.minutes, back.delivery.areaVersion], ["7.00", 30, 2])
  assert.match(back.repeated!.warnings![0], /Taxa de entrega/)
})
