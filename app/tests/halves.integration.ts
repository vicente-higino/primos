import assert from "node:assert/strict"
import test from "node:test"
import { randomUUID } from "node:crypto"
import { audit, isolated, setup } from "./operations.ts"
import { db } from "../server/db.ts"
import { currentMenu, ensurePizzaFlavours, publish } from "../server/menu.ts"
import { saveOrder } from "../server/orders.ts"
import type { Group, MenuItem } from "../src/catalog.ts"

// Milestone 50: one Sabores group for pizza halves. Run against a fresh, migrated verify_ database with PRIMOS_TEST=1.

async function order(item: MenuItem, changes: Record<string, string>) {
  const menu = await currentMenu()
  const now = new Date().toISOString()
  return saveOrder({ id: randomUUID(), menuVersion: menu.version, customer: "Teste", orderType: "Pickup", createdAt: now, promisedAt: now,
    status: "new", source: "Counter", total: 0,
    lines: [{ productId: item.id, name: item.name, id: randomUUID(), quantity: 1, stations: [item.station], changes }] }, audit, false)
}
const byName = async (name: string) => (await currentMenu()).items.find(item => item.name === name)!
const save = async (product: MenuItem) => publish({ version: (await currentMenu()).version, product }, "test")

test("pizza halves: seed, rules, one-time upgrade of legacy menus and unchanged orders", { skip: !isolated }, async () => {
  await setup()
  const seeded = await currentMenu()
  const pizzas = seeded.items.filter(item => item.name !== "Pizza doce Média 30cm" && item.station === "Pizza")
  assert.equal(pizzas.length, 3)
  for (const pizza of pizzas) {
    assert.deepEqual(pizza.groups.map(g => g.label), ["Sabores", "Refrigerante"], pizza.name)
    assert.equal(pizza.groups[0].halves, true)
  }

  // Rules on publish.
  const gigante = await byName("Pizza Gigante 45cm")
  const sabores = gigante.groups[0]
  await assert.rejects(save({ ...gigante, groups: [...gigante.groups, { ...sabores, label: "Outros", options: sabores.options.map(({ id: _id, ...o }) => o) }] }),
    /Use um só grupo meio a meio/)
  await assert.rejects(save({ ...gigante, groups: [...gigante.groups, { label: "1ª metade", min: 0, max: 1, options: [{ label: "x", price: 0, parts: [] }] }] }),
    /ficam reservados/)
  await save({ ...gigante, groups: gigante.groups.map(g => g.halves ? { ...g, min: 0, max: 5 } : g) })
  assert.deepEqual([(await byName(gigante.name)).groups[0].min, (await byName(gigante.name)).groups[0].max], [1, 1], "one choice per half")

  // A menu published before this milestone: two identical half groups per pizza, Média's second half priced differently.
  const legacy = (await currentMenu()).items.map(item => !item.groups.some(g => g.label === "Sabores") ? item : {
    ...item, halfExtras: undefined, groups: item.groups.flatMap((g): Group[] => {
      if (!g.halves) return [g]
      const { halves: _h, linkId: _l, ...plain } = g
      const second = plain.options.map((o, i) => ({ ...o, id: randomUUID(), price: item.name === "Pizza Média 30cm" && i === 0 ? o.price + 1 : o.price }))
      return [{ ...plain, label: "1ª metade" }, { ...plain, label: "2ª metade", options: second }]
    }),
  })
  const before = await currentMenu()
  await db.menuRevision.create({ data: { version: before.version + 1, deviceId: "test", items: legacy } })
  const oldGigante = await byName("Pizza Gigante 45cm")
  const oldIds = oldGigante.groups[0].options.map(o => o.id)
  const split = { "1ª metade": "Calabresa", "2ª metade": "Atum" }
  const placed = await order(oldGigante, split)
  assert.ok("lines" in placed)
  const placedTotal = placed.total

  await ensurePizzaFlavours()
  const upgraded = await currentMenu()
  assert.equal(upgraded.version, before.version + 2, "one revision")
  const g = upgraded.items.find(i => i.name === "Pizza Gigante 45cm")!
  const f = upgraded.items.find(i => i.name === "Pizza Família 40cm")!
  const m = upgraded.items.find(i => i.name === "Pizza Média 30cm")!
  for (const pizza of [g, f]) {
    assert.deepEqual(pizza.groups.map(x => x.label), ["Sabores", "Refrigerante"], pizza.name)
    assert.equal(pizza.groups[0].halves, true)
    assert.equal(pizza.halfExtras, true, "add-ons stay per half")
  }
  assert.deepEqual(g.groups[0].options.map(o => o.id), oldIds, "1ª metade option IDs kept")
  assert.deepEqual(m.groups.map(x => x.label), ["1ª metade", "2ª metade", "Refrigerante"], "differing halves left alone")
  for (const item of upgraded.items.filter(i => ![g, f, m].includes(i))) {
    assert.deepEqual(item, legacy.find(l => l.id === item.id), "other products unchanged")
  }

  // A second start changes nothing.
  await ensurePizzaFlavours()
  assert.equal((await currentMenu()).version, upgraded.version)

  // The same choices cost the same after the upgrade, the earlier order is untouched, and the legacy Média still sells.
  const again = await order(g, split)
  assert.ok("lines" in again)
  assert.equal(again.total, placedTotal)
  assert.equal((await db.order.findUniqueOrThrow({ where: { id: placed.id } })).total.toNumber(), placedTotal)
  const whole = await order(g, { "1ª metade": "Calabresa", "2ª metade": "Calabresa", "+Cheddar": "inteira" })
  assert.ok("lines" in whole)
  const calabresa = g.groups[0].options.find(o => o.label === "Calabresa")!.price
  assert.equal(whole.total, Math.round((2 * calabresa + 2 * g.extras.find(e => e.label === "Cheddar")!.price) * 100) / 100)
  assert.ok("lines" in await order(m, split))
})
