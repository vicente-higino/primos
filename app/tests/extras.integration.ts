import assert from "node:assert/strict"
import test from "node:test"
import { randomUUID } from "node:crypto"
import { audit, isolated, setup, unlinked } from "./operations.ts"
import { currentMenu, publish } from "../server/menu.ts"
import { saveOrder } from "../server/orders.ts"
import { setIngredientAvailability, stockMenu } from "../server/stock.ts"
import type { MenuItem, Option } from "../src/catalog.ts"
import { copyOptions, linkExtras } from "../src/menuGroups.ts"

// Linked add-ons (owner decision: quantities per product) and Milestone 51, removable option ingredients.
// Run against a fresh, migrated verify_ database with PRIMOS_TEST=1.

const byName = async (name: string) => (await currentMenu()).items.find(item => item.name === name)!
const save = async (product: Partial<MenuItem> & Record<string, unknown>) => publish({ version: (await currentMenu()).version, product }, "test")
const extra = (item: MenuItem, label: string) => item.extras.find(o => o.label === label)!
const amount = (option: Option, name: string) => option.parts.find(p => p.name === name)!.amount
async function order(item: MenuItem, changes: Record<string, string>) {
  const menu = await currentMenu()
  const now = new Date().toISOString()
  return saveOrder({ id: randomUUID(), menuVersion: menu.version, customer: "Teste", orderType: "Pickup", createdAt: now, promisedAt: now,
    status: "new", source: "Counter", total: 0,
    lines: [{ productId: item.id, name: item.name, id: randomUUID(), quantity: 1, stations: [item.station], changes }] }, audit, false)
}

test("linked add-ons keep prices and quantities per product; removable option ingredients", { skip: !isolated }, async () => {
  await setup(unlinked)
  const G = "Pizza Gigante 45cm", F = "Pizza Família 40cm", M = "Pizza Média 30cm"
  let g = await byName(G), f = await byName(F)
  assert.equal(amount(extra(g, "Cheddar"), "Cheddar"), 2.25)
  assert.equal(amount(extra(f, "Cheddar"), "Cheddar"), 1.778)

  // Família links to Gigante's add-ons: same IDs, each size keeps its quantities and prices.
  const linkId = "test-extras-01"
  await save({ ...f, extras: linkExtras(f, g), limit: g.limit, halfExtras: true, extrasLinkId: linkId })
  g = await byName(G); f = await byName(F)
  assert.equal(g.extrasLinkId, linkId, "Gigante joins the link")
  assert.deepEqual(f.extras.map(o => o.id), g.extras.map(o => o.id))
  assert.equal(amount(extra(f, "Cheddar"), "Cheddar"), 1.778)
  assert.equal(amount(extra(g, "Cheddar"), "Cheddar"), 2.25)

  // Editing in Família: own price, a rename, a new add-on, a removable part and a new limit.
  const palmito: Option = { label: "Palmito", price: 9, parts: [{ name: "Palmito", amount: 1.778, unit: "porção", station: "Pizza" }] }
  await save({ ...f, limit: 12, extras: [...f.extras.map(o => o.label === "Cheddar" ? { ...o, price: 8 }
    : o.label === "Milho" ? { ...o, label: "Milho verde" }
    : o.label === "Bacon" ? { ...o, parts: o.parts.map(p => ({ ...p, removable: true })) } : o), palmito] })
  g = await byName(G); f = await byName(F)
  assert.deepEqual(g.extras.map(o => o.label), f.extras.map(o => o.label), "names and order follow")
  assert.equal(extra(g, "Cheddar").price, 7, "Gigante keeps its price")
  assert.equal(extra(f, "Cheddar").price, 8)
  assert.equal(amount(extra(g, "Cheddar"), "Cheddar"), 2.25, "Gigante keeps its quantity")
  assert.equal(amount(extra(g, "Palmito"), "Palmito"), 1.778, "a new add-on starts with the published quantity")
  assert.equal(extra(g, "Palmito").price, 9)
  assert.equal(g.limit, 12)
  assert.equal(extra(g, "Bacon").parts[0].removable, true, "removable flag follows the link")

  // Mesmos preços e quantidades em todos: Família's prices and ingredient quantities reach Gigante once; the flag is not stored.
  await save({ ...f, extrasSamePrices: true })
  g = await byName(G); f = await byName(F)
  assert.equal(extra(g, "Cheddar").price, 8)
  assert.equal(amount(extra(g, "Cheddar"), "Cheddar"), 1.778, "quantities follow too")
  assert.deepEqual(g.extras, f.extras, "same add-ons, prices and quantities")
  assert.equal(g.extrasSamePrices, undefined)
  assert.equal(f.extrasSamePrices, undefined)

  // Refusals: borrowing add-on IDs without a link, and a malformed link.
  const m = await byName(M)
  await assert.rejects(save({ ...m, extras: g.extras }), /Identificador de opção inválido/)
  await assert.rejects(save({ ...m, extrasLinkId: "bad id" }), /Vínculo de adicionais inválido/)

  // Unlinking Família (new IDs, no link): later edits to Gigante leave it alone.
  await save({ ...f, extrasLinkId: undefined, extras: copyOptions(f.extras, f.station, f.station) })
  g = await byName(G)
  await save({ ...g, extras: g.extras.map(o => o.label === "Alho" ? { ...o, label: "Alho frito" } : o) })
  f = await byName(F)
  assert.equal(f.extrasLinkId, undefined)
  assert.ok(f.extras.some(o => o.label === "Alho") && !f.extras.some(o => o.label === "Alho frito"))

  // Removable option ingredient: Cebola on Média's Calabresa. Base parts cannot carry the flag.
  const media = await byName(M)
  await save({ ...media, parts: media.parts.map(p => ({ ...p, removable: true })),
    groups: media.groups.map(gr => !gr.halves ? gr : { ...gr, options: gr.options.map(o => ({ ...o,
      parts: o.parts.map(p => ({ ...p, removable: o.label === "Calabresa" && p.name === "Cebola" })) })) }) })
  const stored = await byName(M)
  assert.equal(stored.groups[0].options.find(o => o.label === "Calabresa")!.parts.find(p => p.name === "Cebola")!.removable, true)
  assert.ok(stored.parts.every(p => p.removable === undefined), "base recipe keeps the product list")
  const whole = { "1ª metade": "Calabresa", "2ª metade": "Calabresa" }
  const sold = await order(stored, { ...whole, "-Cebola": "remove" })
  assert.ok("lines" in sold)
  assert.ok(!sold.lines[0].parts!.some(p => p.name === "Cebola" && p.amount > 0), "no onion on the ticket")
  assert.ok(sold.lines[0].parts!.some(p => p.instruction === "Sem cebola"))
  await assert.rejects(order(stored, { ...whole, "-Orégano": "remove" }), /Remoção inválida|inválid/)

  // Esgotado Cebola: Calabresa stays on sale and goes out without it; Atum, where Cebola is required, does not.
  const cebolaId = stored.groups[0].options.find(o => o.label === "Calabresa")!.parts.find(p => p.name === "Cebola")!.ingredientId!
  await setIngredientAvailability(cebolaId, false, audit)
  const shown = (await stockMenu()).items.find(i => i.name === M)!
  assert.equal(shown.groups[0].options.find(o => o.label === "Calabresa")!.stockOut, false)
  assert.equal(shown.groups[0].options.find(o => o.label === "Atum")!.stockOut, true)
  const auto = await order(stored, whole)
  assert.ok("lines" in auto)
  assert.equal(auto.lines[0].changes?.["-Cebola"], "remove", "left out automatically")
  await assert.rejects(order(stored, { "1ª metade": "Atum", "2ª metade": "Atum" }))
})
