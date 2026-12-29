import assert from "node:assert/strict"
import test from "node:test"
import { randomUUID } from "node:crypto"
import { audit, isolated, plain as simple, setup } from "./operations.ts"
import { currentMenu, publish } from "../server/menu.ts"
import { saveOrder } from "../server/orders.ts"
import type { Group, MenuItem } from "../src/catalog.ts"

// Milestone 49: linked option groups. Run against a fresh, migrated verify_ database with PRIMOS_TEST=1.

const byName = async (name: string) => (await currentMenu()).items.find(item => item.name === name)!
const groupOf = (item: MenuItem, label: string) => item.groups.find(g => g.label === label)!
async function save(product: Partial<MenuItem> & Record<string, unknown>) {
  return publish({ version: (await currentMenu()).version, product }, "test")
}
async function refused(product: Partial<MenuItem> & Record<string, unknown>, message: RegExp) {
  await assert.rejects(save(product), message)
}
async function order(item: MenuItem, changes: Record<string, string>) {
  const menu = await currentMenu()
  const now = new Date().toISOString()
  return saveOrder({ id: randomUUID(), menuVersion: menu.version, customer: "Teste", orderType: "Pickup", createdAt: now, promisedAt: now,
    status: "new", source: "Counter", total: 0,
    lines: [{ productId: item.id, name: item.name, id: randomUUID(), quantity: 1, stations: [item.station], changes }] }, audit, false)
}

test("linked option groups share structure, keep prices per product and unlink cleanly", { skip: !isolated }, async () => {
  await setup()
  const start = await currentMenu()
  // Source: a product with a single-choice group of several options. Target: a grill product without groups.
  const source = start.items.find(p => p.groups.some(g => (g.max ?? 1) === 1 && g.options.length >= 2))!
  const shared = source.groups.find(g => (g.max ?? 1) === 1 && g.options.length >= 2)!
  const target = start.items.find(p => p.station === "Grill" && simple(p) && !p.components?.length && p.id !== source.id)!
  const third = start.items.find(p => p.station === "Grill" && simple(p) && !p.components?.length && p.id !== target.id && p.id !== source.id)!
  assert.ok(source && target && third, "fixture products")
  const linkId = "test-link-0001"
  const [first, second] = shared.options

  // Linking: the target reuses the source's option IDs under a new link and sets its own price for the first option.
  const linked: Group = { ...shared, linkId, options: shared.options.map(o => o.id === first.id ? { ...o, price: first.price + 5 } : o) }
  await save({ ...target, groups: [linked] })
  let a = await byName(source.name), b = await byName(target.name)
  assert.equal(groupOf(a, shared.label).linkId, linkId, "the source group joins the link")
  assert.deepEqual(groupOf(b, shared.label).options.map(o => o.id), shared.options.map(o => o.id), "same option IDs")
  assert.equal(groupOf(a, shared.label).options[0].price, first.price, "source keeps its price")
  assert.equal(groupOf(b, shared.label).options[0].price, first.price + 5, "target has its own price")
  assert.equal((await currentMenu()).version, start.version + 1, "one revision")

  // Editing in the target: rename an option, raise the minimum, add an option. Structure reaches the source; prices stay apart.
  const edited: Group = { ...groupOf(b, shared.label), min: 0, defaultLabel: undefined,
    options: [...groupOf(b, shared.label).options.map(o => o.id === second.id ? { ...o, label: second.label + " especial", price: 1 } : o),
      { label: "Opção vinculada nova", price: 2.5, parts: [] }] }
  await save({ ...b, groups: [edited] })
  a = await byName(source.name); b = await byName(target.name)
  const ga = groupOf(a, shared.label), gb = groupOf(b, shared.label)
  assert.deepEqual(ga.options.map(o => o.label), gb.options.map(o => o.label), "options follow the edit")
  assert.deepEqual(ga.options.map(o => o.id), gb.options.map(o => o.id), "new option shares its ID")
  assert.equal(ga.min, 0)
  assert.equal(ga.options.find(o => o.id === second.id)!.price, second.price, "source keeps its price for a renamed option")
  assert.equal(gb.options.find(o => o.id === second.id)!.price, 1)
  assert.equal(ga.options.at(-1)!.price, 2.5, "a new option starts at the published price")
  assert.equal(ga.options.at(-1)!.station ?? undefined, gb.options.at(-1)!.station ?? undefined)

  // A price change in the source stays in the source.
  await save({ ...a, groups: a.groups.map(g => g.linkId === linkId ? { ...g, options: g.options.map(o => o.id === first.id ? { ...o, price: 9 } : o) } : g) })
  a = await byName(source.name); b = await byName(target.name)
  assert.equal(groupOf(a, shared.label).options[0].price, 9)
  assert.equal(groupOf(b, shared.label).options[0].price, first.price + 5, "target price unchanged")

  // Orders charge each product's own price for the same linked option.
  const firstLabel = groupOf(a, shared.label).options[0].label
  const soldA = await order(a, { [shared.label]: firstLabel }), soldB = await order(b, { [shared.label]: firstLabel })
  assert.ok("lines" in soldA && "lines" in soldB)
  assert.equal(Math.round(soldB.total * 100) - Math.round(b.base * 100), Math.round((first.price + 5) * 100), "target order uses the target price")
  assert.equal(Math.round(soldA.total * 100) - Math.round(a.base * 100), 900, "source order uses the source price")

  // A third product joins the same link (as Duplicar produto does) without changing the others' prices.
  await save({ ...third, groups: [{ ...groupOf(b, shared.label), options: groupOf(b, shared.label).options.map(o => ({ ...o, price: 0.5 })) }] })
  assert.equal(groupOf(await byName(third.name), shared.label).linkId, linkId)
  assert.equal(groupOf(await byName(source.name), shared.label).options[0].price, 9)

  // Mesmo preço em todos: the publishing product's prices reach every product in the link, and the flag is not stored.
  const prices = (item: MenuItem) => groupOf(item, shared.label).options.map(o => o.price)
  a = await byName(source.name)
  const before = (await currentMenu()).version
  await save({ ...a, groups: a.groups.map(g => g.linkId === linkId ? { ...g, samePrices: true } : g) })
  a = await byName(source.name); b = await byName(target.name)
  assert.equal((await currentMenu()).version, before + 1, "one revision")
  assert.deepEqual(prices(b), prices(a), "target takes the source's prices")
  assert.deepEqual(prices(await byName(third.name)), prices(a), "third product too")
  for (const item of [a, b, await byName(third.name)]) assert.equal(groupOf(item, shared.label).samePrices, undefined, "flag not stored")
  // Without the flag, prices are per product again.
  await save({ ...b, groups: b.groups.map(g => g.linkId === linkId ? { ...g, options: g.options.map(o => ({ ...o, price: o.price + 1 })) } : g) })
  assert.deepEqual(prices(await byName(source.name)), prices(a), "source keeps its prices")
  assert.deepEqual(prices(await byName(target.name)), prices(a).map(n => n + 1))

  // Refusals.
  const other = (await currentMenu()).items.find(p => p.groups.some(g => !g.linkId) && ![source.id, target.id, third.id].includes(p.id))!
  const loose = other.groups.find(g => !g.linkId)!
  await refused({ ...b, groups: [...b.groups, loose] }, /Identificador de opção inválido/) // borrowing IDs needs a link
  await refused({ ...b, groups: [...b.groups, { ...loose, label: "Outro", linkId }] }, /Há nomes ou itens repetidos/) // one group per link
  await refused({ ...b, groups: [...b.groups, { ...loose, label: "Outro", linkId: "test-link-0002", options: [...loose.options, loose.options[0]] }] },
    /Identificador de opção inválido/) // an option ID once per product
  await refused({ ...b, groups: [{ ...groupOf(b, shared.label), linkId: "bad id" }] }, /Vínculo de grupo inválido/)
  const clash = (await byName(third.name))
  await save({ ...clash, groups: [...clash.groups, { label: "Conflito", min: 0, max: 1, options: [{ label: "x", price: 0, parts: [] }] }] })
  await refused({ ...b, groups: [{ ...groupOf(b, shared.label), label: "Conflito" }] }, new RegExp(third.name.replace(/[()]/g, ".") + " já tem outro grupo"))

  // Unlinking: the editor sends an independent copy with new option IDs; later edits elsewhere leave it alone.
  b = await byName(target.name)
  const { linkId: _drop, ...plain } = groupOf(b, shared.label)
  await save({ ...b, groups: [{ ...plain, options: plain.options.map(({ id: _id, ...o }) => o) }] })
  a = await byName(source.name)
  await save({ ...a, groups: a.groups.map(g => g.linkId === linkId ? { ...g, options: g.options.slice(0, 2), min: 1 } : g) })
  b = await byName(target.name)
  assert.equal(groupOf(b, shared.label).linkId, undefined)
  assert.equal(groupOf(b, shared.label).options.length, gb.options.length, "unlinked group untouched")
  assert.equal(groupOf(await byName(third.name), shared.label).options.length, 2, "remaining link member follows")
  assert.equal(groupOf(await byName(third.name), shared.label).options[0].price, prices(a)[0], "and keeps its prices")

  // A linked quantity group can repeat one recipe more times than it has options.
  a = await byName(source.name)
  const c = await byName(third.name)
  const regular = groupOf(a, shared.label)
  const double = { ...groupOf(c, shared.label), min: 2, max: 4, extraPrice: 6.5, defaultLabel: undefined,
    options: groupOf(c, shared.label).options.map(o => ({ ...o, price: 2 })) }
  await save({ ...c, groups: c.groups.map(g => g.linkId === linkId ? double : g) })
  assert.deepEqual(groupOf(await byName(source.name), shared.label), regular)
  // Without the sync flag, the sibling keeps its own serving size, fee and prices.
  const renamed = { ...regular, options: regular.options.map(o => ({ ...o, label: o.label + " nova", price: 2 })) }
  const publication = { ...a, groups: a.groups.map(g => g.linkId === linkId ? renamed : g) }
  await save(publication)
  const after = await byName(third.name)
  const retained = groupOf(after, shared.label)
  assert.deepEqual([retained.min, retained.max, retained.extraPrice], [2, 4, 6.5])
  assert.deepEqual(retained.options, renamed.options)
  const key = "#" + retained.options[0].id
  assert.equal((await order(after, { [key]: "3" })).total, after.base + 6 + 6.5)
  await assert.rejects(order(after, { [key]: "5" }))
  await assert.rejects(order(after, { [key]: "1" }))
  const edit = { linkId, productId: c.id, min: 2, max: 3, extraPrice: 0 }
  const revision = (await currentMenu()).version
  await refused({ ...publication, groupQuantities: [{ ...edit, productId: b.id }] }, /vinculados/)
  await refused({ ...publication, groupQuantities: [{ ...edit, max: 1 }] }, /quantidade/)
  await refused({ ...publication, groupQuantities: [{ ...edit, extraPrice: -1 }] }, /Preço/)
  await refused({ ...publication, groupQuantities: [edit, edit] }, /vinculados/)
  await refused({ ...publication, groups: [{ ...renamed, halves: true, extraPrice: 0 }] }, /Meio a meio/)
  assert.equal((await currentMenu()).version, revision)
  await save({ ...publication, groupQuantities: [edit] })
  const free = await byName(third.name)
  assert.equal((await order(free, { [key]: "3" })).total, free.base + 6)
  assert.ok(!("groupQuantities" in await byName(source.name)))

  // A linked default belongs to one product and follows its option ID through a rename.
  const firstChoice = renamed.options[0].label
  const secondChoice = renamed.options[1].label
  const choices = { ...publication, groups: [{ ...renamed, min: 1, max: 3, extraPrice: 6, defaultLabel: firstChoice }] }
  await refused({ ...choices, groupQuantities: [{ ...edit, defaultLabel: "Desconhecida" }] }, /padrão/)
  await refused({ ...choices, groups: [{ ...choices.groups[0], defaultLabel: "Desconhecida" }] }, /padrão/)
  await refused({ ...choices, groups: [{ ...choices.groups[0], min: 0 }] }, /padrão/)
  await save({ ...choices, groupQuantities: [{ ...edit, defaultLabel: secondChoice }] })
  assert.equal(groupOf(await byName(source.name), shared.label).defaultLabel, firstChoice)
  assert.equal(groupOf(await byName(third.name), shared.label).defaultLabel, secondChoice)
  const updated = { ...choices, groups: [{ ...choices.groups[0], options: renamed.options.map((o, i) => i === 1 ? { ...o, label: "Nova opção" } : o) }] }
  await save(updated)
  assert.equal(groupOf(await byName(third.name), shared.label).defaultLabel, "Nova opção")
  await save({ ...updated, groupQuantities: [{ ...edit, defaultLabel: null }] })
  assert.equal(groupOf(await byName(third.name), shared.label).defaultLabel, undefined)
  assert.equal(groupOf(await byName(source.name), shared.label).defaultLabel, firstChoice)

  // Mesmos preços e quantidades em todos: a quantity group's limits, fee, default and prices reach every product in the link.
  const owner = await byName(source.name)
  await save({ ...owner, groups: owner.groups.map(g => g.linkId === linkId ? { ...g, samePrices: true, options: g.options.map(o => ({ ...o, price: 3 })) } : g) })
  const own = groupOf(await byName(source.name), shared.label), synced = groupOf(await byName(third.name), shared.label)
  assert.deepEqual([synced.min, synced.max, synced.extraPrice, synced.defaultLabel], [1, 3, 6, firstChoice])
  assert.deepEqual(synced, own, "same rules and prices")
  assert.equal(synced.samePrices, undefined, "flag not stored")
})
