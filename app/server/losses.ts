import { Prisma } from "../generated/prisma/client.ts"
import type { LossBoard, Unit } from "../src/stock.ts"
import { db } from "./db.ts"
import { repeated } from "./once.ts"
import { bumpStock, InventoryError, lockStock, move, type Audit } from "./stock.ts"

const kinds = ["waste", "spoilage"] as const
export type LossKind = typeof kinds[number]

/** Ingredients the kitchen can record a loss of, and the latest ones. Quantities only, never costs. */
export async function lossBoard(): Promise<LossBoard> {
  const [items, latest] = await db.$transaction([
    db.ingredient.findMany({ where: { tracked: true, archivedAt: null, onHand: { gt: 0 } }, orderBy: { name: "asc" }, select: { id: true, name: true, unit: true, onHand: true } }),
    db.stockMovement.findMany({ where: { kind: { in: [...kinds] } }, orderBy: { id: "desc" }, take: 5, include: { ingredient: { select: { name: true, unit: true } } } }),
  ])
  return { items: items.map(i => ({ ...i, unit: i.unit as Unit, onHand: i.onHand.toNumber() })),
    latest: latest.map(m => ({ id: m.id, name: m.ingredient.name, unit: m.ingredient.unit as Unit, quantity: -m.delta.toNumber(), reason: m.reason, actor: m.actor ?? "", createdAt: m.createdAt.toISOString() })) }
}

/** One loss, recorded once however often the request arrives. */
export function recordLoss({ requestId, ...loss }: { requestId: string; id: number; kind: LossKind; quantity: string; reason: string }, who: Audit & { actor: string }) {
  return db.$transaction(async tx => {
    if (await repeated(tx, requestId, who, loss)) return
    await lockStock(tx)
    const item = await tx.ingredient.findUnique({ where: { id: loss.id } }), quantity = new Prisma.Decimal(loss.quantity.replace(",", "."))
    if (!item?.tracked || item.archivedAt) throw new InventoryError("Ingrediente não encontrado.")
    if (!loss.reason.trim()) throw new InventoryError("Escolha o motivo.")
    if (quantity.lte(0)) throw new InventoryError("Informe uma quantidade maior que zero.")
    if (quantity.gt(item.onHand)) throw new InventoryError("Quantidade maior que o saldo. Avise quem cuida do estoque.")
    await move(tx, who, item, { kind: loss.kind, delta: quantity.negated(), reason: loss.reason.trim() })
    await bumpStock(tx)
  })
}
