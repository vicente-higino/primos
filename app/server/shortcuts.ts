import type { Prisma } from "../generated/prisma/client.ts"
import type { MenuItem } from "../src/catalog.ts"
import { prepare, type Choices } from "../src/recipes.ts"
import { combinationKey, pinLimit, pinLines, suggestionLimit, suggestionOrders, tapsSaved, type Shortcut, type ShortcutCommand, type ShortcutLine } from "../src/shortcuts.ts"
import { db } from "./db.ts"
import { ManagementError } from "./manager.ts"
import { currentMenu } from "./menu.ts"

type Tx = Prisma.TransactionClient
const sorted = { orderBy: [{ position: "asc" }, { id: "asc" }] } satisfies Prisma.MenuShortcutFindManyArgs

async function pinned(tx: Tx | typeof db = db): Promise<(Shortcut & { id: number })[]> {
  return (await tx.menuShortcut.findMany(sorted)).map(({ id, name, lines }) => ({ id, name, lines: lines as unknown as ShortcutLine[] }))
}

/**
 * Exact combinations found in enough orders of the last 30 days: whole orders of two or more items, and single items with
 * choices inside any order. Canceled orders do not count. Items with a note are left out: a note may name a customer.
 */
async function suggestions(items: MenuItem[], now: Date): Promise<Shortcut[]> {
  const rows = await db.$queryRaw<{ basket: [string, number, Choices][]; orders: number }[]>`
    WITH line AS (
      SELECT o.id, l."productId", l.quantity, l.choices, coalesce(trim(l.notes), '') = '' AS plain
      FROM "OrderLine" l JOIN "Order" o ON o.id = l."orderId"
      WHERE o."canceledAt" IS NULL AND o."createdAt" >= ${new Date(now.getTime() - 30 * 86_400_000)}
    ), basket AS (
      SELECT id, jsonb_agg(jsonb_build_array("productId", quantity, choices) ORDER BY "productId", choices::text, quantity) AS basket
      FROM line GROUP BY id
      HAVING bool_and(plain AND "productId" IS NOT NULL AND choices IS NOT NULL) AND count(*) BETWEEN 2 AND ${pinLines}
      UNION
      SELECT id, jsonb_build_array(jsonb_build_array("productId", 1, choices)) FROM line
      WHERE plain AND "productId" IS NOT NULL AND choices IS NOT NULL AND choices <> '{}'::jsonb
    )
    SELECT basket, count(*)::int AS orders FROM basket GROUP BY basket HAVING count(*) >= ${suggestionOrders}
    ORDER BY orders DESC, basket::text LIMIT 100`
  return rows.flatMap(({ basket, orders }) => {
    const lines = basket.map(([productId, quantity, changes]) => ({ productId, quantity, changes, name: items.find(i => i.id === productId)?.name ?? "" }))
    const saved = tapsSaved(lines, items)
    // A combination that is already one tap needs no shortcut.
    return saved > 0 && lines.every(line => line.name) ? [{ name: lines.map(line => line.name).join(" + "), lines, orders, worth: saved * orders }] : []
  }).sort((a, b) => b.worth - a.worth).map(({ name, lines, orders }) => ({ name, lines, orders }))
}

/** Pins in their order, then the suggestions that spare the most taps and are not pinned already. */
export async function menuShortcuts(now = new Date()): Promise<Shortcut[]> {
  const pins = await pinned()
  const { items } = await currentMenu()
  const known = new Set(pins.map(pin => combinationKey(pin.lines)))
  const room = Math.min(suggestionLimit, pinLimit - pins.length)
  return [...pins, ...(room > 0 ? (await suggestions(items, now)).filter(s => !known.has(combinationKey(s.lines))).slice(0, room) : [])]
}

/** Checked against the menu in use, as an order would be. Names follow the menu; nothing about price is kept. */
function checked(lines: ShortcutLine[], items: MenuItem[]): ShortcutLine[] {
  return lines.map(({ productId, quantity, changes, notes }) => {
    const item = items.find(i => i.id === productId)
    if (!item || item.availability === "archived") throw new ManagementError("Um dos itens saiu do cardápio.")
    try { prepare(item, changes, false, items) }
    catch { throw new ManagementError("Confira as opções de " + item.name + ".") }
    return { productId, name: item.name, quantity, changes, ...(notes ? { notes } : {}) }
  })
}

export async function changeShortcuts(command: ShortcutCommand, audit: { actor: string; deviceId: string }) {
  await db.$transaction(async tx => {
    // The row that menu publication locks: the menu and the list cannot change under these checks.
    await tx.$queryRaw`SELECT id FROM "ServiceState" WHERE id = 1 FOR UPDATE`
    const pins = await pinned(tx)
    const record = (action: string, target: string, detail = "") => tx.managementEvent.create({ data: { ...audit, action, target, detail } })
    const free = (name: string, id?: number) => {
      if (pins.some(pin => pin.id !== id && pin.name.toLowerCase() === name.toLowerCase())) throw new ManagementError("Já existe uma combinação com este nome.")
    }
    const find = (id: number) => {
      const pin = pins.find(pin => pin.id === id)
      if (!pin) throw new ManagementError("Esta combinação não existe mais.")
      return pin
    }
    if (command.action === "pin") {
      if (pins.length >= pinLimit) throw new ManagementError(`Limite de ${pinLimit} combinações fixadas.`)
      free(command.name)
      const lines = checked(command.lines, (await currentMenu(tx)).items)
      const key = combinationKey(lines)
      const same = pins.find(pin => combinationKey(pin.lines) === key)
      if (same) throw new ManagementError("Estes itens já estão fixados em " + same.name + ".")
      await tx.menuShortcut.create({ data: { name: command.name, lines, position: Math.max(0, ...(await tx.menuShortcut.findMany()).map(p => p.position)) + 1 } })
      await record("Combinação fixada", command.name, lines.map(line => line.quantity + "× " + line.name).join(", "))
    } else if (command.action === "rename") {
      const pin = find(command.id)
      free(command.name, pin.id)
      await tx.menuShortcut.update({ where: { id: pin.id }, data: { name: command.name } })
      await record("Combinação renomeada", command.name, "Antes: " + pin.name)
    } else if (command.action === "reorder") {
      if (command.ids.length !== pins.length || new Set(command.ids).size !== pins.length || !pins.every(pin => command.ids.includes(pin.id)))
        throw new ManagementError("As combinações mudaram. Confira a lista.")
      for (const [index, id] of command.ids.entries()) await tx.menuShortcut.update({ where: { id }, data: { position: index + 1 } })
      await record("Ordem das combinações", command.ids.map(id => find(id).name).join(", "))
    } else {
      const pin = find(command.id)
      await tx.menuShortcut.delete({ where: { id: pin.id } })
      await record("Combinação desafixada", pin.name)
    }
  })
  return menuShortcuts()
}
