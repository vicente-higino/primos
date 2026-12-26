import { Prisma } from "../generated/prisma/client.ts"
import { packagingFor } from "../src/recipes.ts"
import { availableQuantity, type LeftoverBoard } from "../src/stock.ts"
import { db } from "./db.ts"
import { currentMenu } from "./menu.ts"
import { repeated } from "./once.ts"
import { bumpStock, InventoryError, lockStock, move, type Audit, type Tx } from "./stock.ts"

export const leftoverReason = "Sobras para viagem"

/** Tracked packaging of the published menu, with that of the order's own products first. Whole units only. */
async function choices(tx: Tx, order: { lines: { productId: string | null }[] }) {
  const { items } = await currentMenu(tx), ordered = new Set(order.lines.map(l => l.productId))
  const ids = (list: typeof items) => list.flatMap(item => packagingFor(item, items).flatMap(p => p.ingredientId ?? []))
  const ranked = [...new Set([...ids(items.filter(i => ordered.has(i.id))), ...ids(items.filter(i => i.availability !== "archived"))])]
  const rows = await tx.ingredient.findMany({ where: { id: { in: ranked }, tracked: true, unit: "un" } })
  return rows.sort((a, b) => ranked.indexOf(a.id) - ranked.indexOf(b.id))
}

async function table(tx: Tx, orderId: string) {
  const order = await tx.order.findUnique({ where: { id: orderId }, select: { orderType: true, canceledAt: true, lines: { select: { productId: true }, orderBy: { position: "asc" } } } })
  if (!order) throw new InventoryError("Pedido não encontrado.")
  // Pickups and deliveries already took theirs.
  if (order.orderType !== "Dine in" || order.canceledAt) throw new InventoryError("Só para pedidos servidos no restaurante.")
  return order
}

export function leftoverBoard(orderId: string): Promise<LeftoverBoard> {
  return db.$transaction(async tx => {
    const rows = await choices(tx, await table(tx, orderId))
    const used = await tx.stockMovement.findMany({ where: { orderId, kind: "consume", reason: leftoverReason }, orderBy: { id: "asc" }, include: { ingredient: { select: { name: true } } } })
    return { items: rows.map(r => ({ id: r.id, name: r.name, free: availableQuantity({ onHand: r.onHand.toNumber(), reserved: r.reserved.toNumber() }) })),
      used: used.map(m => ({ name: m.ingredient.name, quantity: -m.delta.toNumber() })) }
  }, { isolationLevel: "RepeatableRead" })
}

/** One box given to a table, recorded once however often the request arrives. Its cost belongs to the order. */
export function recordLeftover(orderId: string, { requestId, ...box }: { requestId: string; id: number; quantity: number }, who: Audit & { actor: string }) {
  return db.$transaction(async tx => {
    if (await repeated(tx, requestId, who, { orderId, ...box })) return
    await lockStock(tx)
    const item = (await choices(tx, await table(tx, orderId))).find(i => i.id === box.id)
    if (!item) throw new InventoryError("Embalagem não encontrada. Feche e abra de novo.")
    const delta = new Prisma.Decimal(box.quantity)
    // What is reserved belongs to orders already accepted.
    if (delta.gt(item.onHand.minus(item.reserved))) throw new InventoryError("Não há " + item.name + " livre. Avise quem cuida do estoque.")
    await move(tx, who, item, { kind: "consume", orderId, delta: delta.negated(), reason: leftoverReason })
    await bumpStock(tx)
  })
}
