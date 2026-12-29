import assert from "node:assert/strict"
import test from "node:test"
import { isolated, setup, unlinked } from "./operations.ts"
import { currentMenu, publish } from "../server/menu.ts"
import type { MenuItem, Option } from "../src/catalog.ts"
import { joinFlavours, published, sizeValues } from "../src/flavours.ts"

// Pizza flavours shared by every size, with prices and quantities per size. Fresh, migrated verify_ database, PRIMOS_TEST=1.

const names = ["Pizza Gigante 45cm", "Pizza Família 40cm", "Pizza Média 30cm"], linkId = "test-sabores-01"
const load = async () => { const { items } = await currentMenu(); return names.map(name => items.find(i => i.name === name)!) }
const halves = (item: MenuItem) => item.groups.find(g => g.halves)!
const flavour = (item: MenuItem, label: string) => halves(item).options.find(o => o.label === label)!
const save = async (product: Record<string, unknown>) => publish({ version: (await currentMenu()).version, product }, "test")
const withOptions = (item: MenuItem, options: Option[]) => ({ ...item, groups: item.groups.map(g => g.halves ? { ...g, linkId, options } : g) })
const amount = (item: MenuItem, label: string, name: string) => flavour(item, label).parts.find(p => p.name === name)?.amount

test("sizes share flavours and keep their prices and quantities", { skip: !isolated }, async () => {
  await setup(unlinked)
  const start = await load(), version = (await currentMenu()).version
  const lists = joinFlavours(start.map(item => ({ item, group: halves(item) })), new Map()).map(published)
  const sizes = (all: Option[][]) => all.slice(1).map((list, i) => ({ productId: start[i + 1].id, linkId, options: sizeValues(list) }))
  await save({ ...withOptions(start[0], lists[0]), groupSizes: sizes(lists) })
  let [big, family, medium] = await load()
  assert.equal((await currentMenu()).version, version + 1, "one revision")
  for (const [i, item] of [big, family, medium].entries()) {
    assert.equal(halves(item).linkId, linkId)
    assert.deepEqual(halves(item).options.map(o => o.id), halves(start[0]).options.map(o => o.id))
    assert.deepEqual(halves(item).options.map(o => [o.label, o.price, o.parts]), halves(start[i]).options.map(o => [o.label, o.price, o.parts]))
    assert.deepEqual(item.groups.find(g => !g.halves)!.options, start[i].groups.find(g => !g.halves)!.options, "other groups stay apart")
  }

  // From one product: a name, an ingredient and a quantity. The others follow the first two, in proportion.
  await save(withOptions(medium, halves(medium).options.map(o => o.label === "Atum" ? { ...o, label: "Atum especial", price: 25,
    parts: [...o.parts.map(p => p.name === "Atum" ? { ...p, amount: 1.5 } : p), { name: "Palmito", amount: 2, unit: "porção" as const, station: "Pizza" }] } : o)))
  ;[big, family, medium] = await load()
  assert.deepEqual([big, family, medium].map(i => flavour(i, "Atum especial").price), [32, 26.5, 25])
  assert.deepEqual([big, family, medium].map(i => amount(i, "Atum especial", "Atum")), [2.25, 1.778, 1.5])
  assert.deepEqual([big, family, medium].map(i => amount(i, "Atum especial", "Palmito")), [4.5, 3.556, 2])

  // A new flavour needs every price.
  const fresh = (price: number, quantity: number): Option => ({ label: "Rúcula", price, parts: [{ name: "Rúcula", amount: quantity, unit: "porção", station: "Pizza" }] })
  const added = [big, family, medium].map((item, i) => [...halves(item).options, fresh([40, 35, 24][i], [2.25, 1.8, 1][i])])
  await assert.rejects(save(withOptions(big, added[0])), /Informe o preço de Rúcula em cada tamanho/)
  await save({ ...withOptions(big, added[0]), groupSizes: sizes(added) })
  ;[big, family, medium] = await load()
  assert.deepEqual([big, family, medium].map(i => [flavour(i, "Rúcula").price, amount(i, "Rúcula", "Rúcula")]), [[40, 2.25], [35, 1.8], [24, 1]])
  assert.equal(new Set([big, family, medium].map(i => flavour(i, "Rúcula").id)).size, 1)

  // Removed in one, removed in all.
  await save(withOptions(family, halves(family).options.filter(o => o.label !== "Banana")))
  assert.ok((await load()).every(i => !flavour(i, "Banana")))

  // Refusals leave the menu as it was.
  const before = await currentMenu(), all = (await load()).map(i => halves(i).options), edits = sizes(all), base = withOptions((await load())[0], all[0])
  const refused = (groupSizes: unknown, message: RegExp) => assert.rejects(save({ ...base, groupSizes }), message)
  await refused([{ ...edits[0], productId: "nope" }], /compartilham/)
  await refused([edits[0], edits[0]], /compartilham/)
  await refused([{ ...edits[0], linkId: "test-sabores-02" }], /compartilham/)
  await refused([{ ...edits[0], options: edits[0].options.slice(1) }], /Confira os sabores/)
  await refused([{ ...edits[0], options: edits[0].options.map((o, i) => i ? o : { ...o, price: -1 }) }], /Preço inválido/)
  await refused([{ ...edits[0], options: edits[0].options.map((o, i) => i ? o : { ...o, amounts: o.amounts.map(() => 0) }) }], /Quantidade inválida/)
  assert.deepEqual(await currentMenu(), before)
})
