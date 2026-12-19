import assert from "node:assert/strict"
import test from "node:test"
import { randomUUID } from "node:crypto"
import { audit, isolated, setup } from "./operations.ts"
import { db } from "../server/db.ts"
import { currentMenu, ensureIngredientCatalog } from "../server/menu.ts"
import { changeOrder, saveOrder } from "../server/orders.ts"
import { changeInventory, inventory } from "../server/inventory.ts"
import { stockMenu } from "../server/stock.ts"
import type { MenuItem, Portion } from "../src/catalog.ts"

// Milestone 42: ingredient catalog and pizza toppings merged across sizes.
// Run against a fresh, migrated verify_ database with PRIMOS_TEST=1.

const portions = (item: MenuItem) =>
  [...item.parts, ...item.groups.flatMap(g => g.options.flatMap(o => o.parts)), ...item.extras.flatMap(e => e.parts)]

// The menu as it was before the catalog: no IDs, one topping name per pizza size.
function legacy(item: MenuItem): MenuItem {
  const size = item.name.startsWith("Pizza ") ? item.name.slice(6) : ""
  const strip = (portion: Portion): Portion => {
    const p = { ...portion }
    delete p.ingredientId
    return size && p.station === "Pizza" && !p.name.startsWith("Disco ") ? { ...p, name: p.name + " · ½ " + size, amount: 1 } : p
  }
  return { ...item, parts: item.parts.map(strip), extras: item.extras.map(o => ({ ...o, parts: o.parts.map(strip) })),
    groups: item.groups.map(g => ({ ...g, options: g.options.map(o => ({ ...o, parts: o.parts.map(strip) })) })) }
}

async function pizza(second: string) {
  const menu = await currentMenu()
  const item = menu.items.find(i => i.name === "Pizza Gigante 45cm")!
  const now = new Date().toISOString()
  return { id: randomUUID(), menuVersion: menu.version, customer: "Teste", orderType: "Pickup" as const,
    createdAt: now, promisedAt: now, status: "new" as const, source: "Counter" as const, total: 0,
    lines: [{ productId: item.id, name: item.name, id: randomUUID(), quantity: 1, stations: [item.station],
      changes: { "1ª metade": "Calabresa", "2ª metade": second, "Refrigerante": "Sem refrigerante" } }] }
}

test("catalog IDs, one-time upgrade of per-size toppings and stock across the upgrade", { skip: !isolated }, async () => {
  try {
    await setup()
    const seeded = await currentMenu()
    assert.equal(seeded.version, 1, "the seed links ingredients without an upgrade revision")
    assert.ok(seeded.items.flatMap(portions).every(p => p.ingredientId !== undefined))
    assert.ok(!seeded.items.flatMap(portions).some(p => p.name.includes(" · ½ ")))

    // Recreate a menu published before the catalog.
    await db.menuRevision.create({ data: { version: 2, items: seeded.items.map(legacy) } })
    const command = async (body: Record<string, unknown>) => changeInventory({ version: (await inventory()).version, ...body }, audit)
    await command({ action: "opening", name: "Calabresa · ½ Gigante 45cm", unit: "porção", quantity: "10", minimum: "0", cost: "1" })
    const old = await saveOrder(await pizza("Calabresa"), audit, false)
    const row = async (name: string) => (await inventory()).items.find(i => i.name === name)!
    assert.equal((await row("Calabresa · ½ Gigante 45cm")).reserved, 2)

    await ensureIngredientCatalog()
    const upgraded = await currentMenu()
    assert.equal(upgraded.version, 3, "exactly one upgrade revision")
    assert.ok(upgraded.items.flatMap(portions).every(p => p.ingredientId !== undefined))
    assert.ok(!upgraded.items.flatMap(portions).some(p => p.name.includes(" · ½ ")))
    const gigante = upgraded.items.find(i => i.name === "Pizza Gigante 45cm")!
    const calabresa = gigante.groups[0].options.find(o => o.label === "Calabresa")!.parts.find(p => p.name === "Calabresa")!
    assert.equal(calabresa.amount, 2.25)
    const media = upgraded.items.find(i => i.name === "Pizza Média 30cm")!
    assert.equal(media.groups[0].options.find(o => o.label === "Calabresa")!.parts.find(p => p.name === "Calabresa")!.ingredientId,
      calabresa.ingredientId, "every size uses the same ingredient")
    await ensureIngredientCatalog()
    assert.equal((await currentMenu()).version, 3, "the upgrade runs once")
    assert.equal(await db.menuRevision.count({ where: { version: 2 } }), 1, "earlier revisions are kept")

    // Opening by name adopts the untracked catalog row the menu created.
    assert.ok((await inventory()).catalog.some(c => c.id === calabresa.ingredientId))
    await command({ action: "opening", name: "Calabresa", unit: "porção", quantity: "10", minimum: "0", cost: "1" })
    const merged = await row("Calabresa")
    assert.equal(merged.id, calabresa.ingredientId)
    // Active demo orders priced on the linked menu reserve the merged row; the pre-upgrade order stays on the old one.
    const baseline = merged.reserved
    assert.equal((await row("Calabresa · ½ Gigante 45cm")).reserved, 2)
    await assert.rejects(command({ action: "opening", name: "calabresa", unit: "porção", quantity: "1", minimum: "0", cost: "1" }))

    // Mussarela stays untracked, so it never blocks the sale.
    await saveOrder(await pizza("Mussarela"), audit, false)
    assert.equal(Math.round(((await row("Calabresa")).reserved - baseline) * 1000) / 1000, 2.25)
    assert.equal((await stockMenu()).items.find(i => i.name === "Pizza Gigante 45cm")!.stockOut, false)

    // The order from before the upgrade consumes from the row it reserved.
    for (const { station } of old.stationTasks)
      for (const status of ["preparing", "ready"] as const)
        assert.ok("order" in await changeOrder(old.id, { station, status }, audit))
    const before = await row("Calabresa · ½ Gigante 45cm")
    assert.equal(before.onHand, 8)
    assert.equal(before.reserved, 0)
    assert.equal((await row("Calabresa")).onHand, 10)
  } finally {
    await db.$disconnect()
  }
})
