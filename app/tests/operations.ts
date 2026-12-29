import { db } from "../server/db.ts"
import { manage, roleByName } from "../server/manager.ts"
import { permissionList } from "../src/permissions.ts"
import type { Employee } from "../src/staff.ts"
import type { Station } from "../src/domain.ts"
import type { Terminal } from "../src/terminals.ts"
import { menuItems, type MenuItem, type SeedProduct } from "../src/catalog.ts"
import { initialChoices } from "../src/recipes.ts"
import { ensureMenu, currentMenu } from "../server/menu.ts"
import { restoreDemoOrders, saveOrder, changeOrder } from "../server/orders.ts"
import { recordCash } from "../server/cash.ts"
import { createHash, randomBytes, randomUUID } from "node:crypto"
import assert from "node:assert/strict"

export const isolated = process.env.PRIMOS_TEST === "1" && /^\/verify_\w+$/.test(new URL(process.env.DATABASE_URL ?? "file:///").pathname)
export const audit = { actor: "gerente", deviceId: "test" }
// Gerente is the locked system role seeded by the custom roles migration.
export const manager: Employee = { login: audit.actor, role: { id: 1, name: "Gerente" }, permissions: [...permissionList] }

/** The seed menu before any list was linked or had a price by channel, for the tests that do that themselves. */
export const unlinked = menuItems.map(({ extrasLinkId: _, ...product }): SeedProduct => ({ ...product,
  groups: product.groups.map(({ linkId: _, ...group }) => ({ ...group, options: group.options.map(({ id: _, prices: _p, ...option }) => option) })) }))

export async function setup(seed?: SeedProduct[]) {
  assert.ok(isolated, "Use a disposable verify_ database")
  assert.equal(await db.serviceState.count(), 0, "Use an empty migrated database")
  await ensureMenu(seed)
  await restoreDemoOrders()
  const { secret } = await manage({ action: "add", login: manager.login, roleId: await roleByName("Gerente") }, "terminal")
  await recordCash({ action: "open", opening: "100" }, manager, audit.deviceId)
  return secret!
}

/** Registers a screen, optionally dedicated, and returns its credential header. */
export async function enroll(assignment: { station?: Station; otherStations?: Station[]; terminal?: Terminal } = {}) {
  assert.ok(isolated, "Use a disposable verify_ database")
  const token = randomBytes(32).toString("base64url")
  await db.device.create({ data: { id: randomUUID(), name: "Teste", tokenHash: createHash("sha256").update(token).digest("hex"), ...assignment } })
  return { authorization: "Bearer " + token }
}

/** Sold without asking anything: no choices, or only meats, which start with those that come in the price. */
export const plain = (item: Pick<MenuItem, "groups">) => item.groups.every(g => g.extraPrice !== undefined && !!g.defaultLabel)
/** The choices the order form fills in by itself, such as the meat of a burger. */
export const filled = (item: MenuItem) => initialChoices(item, [])

export async function sale(quantity = 1) {
  const menu = await currentMenu()
  const item = menu.items.find(p => p.station === "Grill" && plain(p))!
  const now = new Date().toISOString()
  return { id: randomUUID(), menuVersion: menu.version, customer: "Teste", orderType: "Pickup" as const,
    createdAt: now, promisedAt: now, status: "new" as const, source: "Counter" as const, total: item.base * quantity,
    lines: [{ productId: item.id, name: item.name, id: randomUUID(), quantity, stations: [item.station], changes: filled(item) }] }
}

export async function checkout(shiftId = 1) {
  const order = await saveOrder(await sale(), audit, false)
  await recordCash({ action: "pay", shiftId, method: "pix", orderId: order.id }, manager, audit.deviceId)
  for (const { station } of order.stationTasks) {
    for (const status of ["preparing", "ready"] as const)
      assert.ok("order" in await changeOrder(order.id, { station, status }, audit))
  }
  assert.ok("order" in await changeOrder(order.id, { status: "completed" }, audit))
  return order
}
