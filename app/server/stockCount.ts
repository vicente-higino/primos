import { Prisma } from "../generated/prisma/client.ts"
import type { StockCountView, Unit } from "../src/stock.ts"
import { db } from "./db.ts"
import { repeated } from "./once.ts"
import { bumpStock, InventoryError, lockStock, move, type Audit, type Tx } from "./stock.ts"

/*
 * A count of the whole stock. Each line keeps the balance of the moment it was counted, so orders finished later do not
 * change its difference. Nothing moves until the review is confirmed, and ingredients nobody counted stay as they are.
 */

type Who = Audit & { actor: string }
type Command = { requestId?: string } & ({ action: "start" } | { action: "line"; countId: number; id: number; quantity: string | null }
  | { action: "apply" | "discard"; countId: number; seen: number })

function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new InventoryError(message)
}
const include = { lines: { include: { ingredient: true } } } satisfies Prisma.StockCountInclude

/** Lines whose ingredient got another count after this one. Applying both would correct the same difference twice. */
async function recounted(tx: Tx, lines: { ingredientId: number; countedAt: Date }[]) {
  if (!lines.length) return new Set<number>()
  const later = await tx.stockMovement.findMany({ where: { kind: "count", OR: lines.map(l => ({ ingredientId: l.ingredientId, createdAt: { gt: l.countedAt } })) }, select: { ingredientId: true } })
  return new Set(later.map(m => m.ingredientId))
}

/** The open count, or null, and the latest ones applied. */
export function stockCount(): Promise<StockCountView> {
  return db.$transaction(async tx => {
    const open = await tx.stockCount.findFirst({ where: { closedAt: null }, orderBy: { id: "desc" }, include })
    const latest = await tx.stockCount.findMany({ where: { applied: true }, orderBy: { id: "desc" }, take: 5, include: { _count: { select: { lines: true } } } })
    const again = open ? await recounted(tx, open.lines) : new Set<number>()
    return {
      open: open && { id: open.id, version: open.version, actor: open.actor, createdAt: open.createdAt.toISOString(),
        lines: open.lines.map(l => ({ id: l.ingredientId, name: l.ingredient.name, unit: l.ingredient.unit as Unit, quantity: l.quantity.toNumber(), expected: l.expected.toNumber(),
          cost: l.ingredient.unitCost.toNumber(), actor: l.actor, again: again.has(l.ingredientId) })).sort((a, b) => a.name.localeCompare(b.name, "pt-BR")) },
      latest: latest.map(c => ({ id: c.id, actor: c.closedBy ?? c.actor, closedAt: c.closedAt!.toISOString(), lines: c._count.lines })),
    }
  }, { isolationLevel: "RepeatableRead" })
}

export function changeStockCount({ requestId, ...body }: Command, who: Who) {
  return db.$transaction(async tx => {
    if (await repeated(tx, requestId, who, body)) return
    await lockStock(tx)
    const open = await tx.stockCount.findFirst({ where: { closedAt: null }, orderBy: { id: "desc" }, include })
    if (body.action === "start") {
      // Two people starting together share one count.
      if (!open) await tx.stockCount.create({ data: { actor: who.actor, deviceId: who.deviceId } })
      return
    }
    check(open?.id === body.countId, "Esta contagem já foi encerrada.")
    if (body.action === "line") {
      const key = { countId_ingredientId: { countId: open.id, ingredientId: body.id } }
      if (body.quantity === null) await tx.stockCountLine.deleteMany({ where: { countId: open.id, ingredientId: body.id } })
      else {
        const item = await tx.ingredient.findUnique({ where: { id: body.id } })
        check(item?.tracked && item.mergedIntoId === null, "Ingrediente não encontrado.")
        const line = { quantity: new Prisma.Decimal(body.quantity.replace(",", ".")), expected: item.onHand, actor: who.actor, countedAt: new Date() }
        await tx.stockCountLine.upsert({ where: key, create: { countId: open.id, ingredientId: item.id, ...line }, update: line })
      }
      await tx.stockCount.update({ where: { id: open.id }, data: { version: { increment: 1 } } })
      return
    }
    // Another phone may have counted something after this person reviewed.
    check(open.version === body.seen, "A contagem mudou. Confira de novo.")
    const applied = body.action === "apply"
    if (applied) {
      check(open.lines.length, "Conte pelo menos um ingrediente.")
      const again = await recounted(tx, open.lines), names = open.lines.filter(l => again.has(l.ingredientId)).map(l => l.ingredient.name)
      check(!names.length, "Contado de novo em Saldos: " + names.join(", ") + ". Conte outra vez ou retire da lista.")
      check(open.lines.every(l => l.ingredient.mergedIntoId === null), "Um dos ingredientes foi juntado com outro. Retire-o da lista.")
      for (const line of open.lines) await move(tx, who, line.ingredient, { kind: "count", delta: line.quantity.minus(line.expected), reason: "Contagem geral #" + open.id })
      await bumpStock(tx)
    }
    await tx.stockCount.update({ where: { id: open.id }, data: { closedAt: new Date(), closedBy: who.actor, applied } })
    await tx.managementEvent.create({ data: { ...who, action: applied ? "Contagem geral aplicada" : "Contagem geral descartada", target: "#" + open.id,
      detail: open.lines.length + (open.lines.length === 1 ? " ingrediente" : " ingredientes") } })
  }, { timeout: 30_000 })
}
