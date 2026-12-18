import { Prisma, type Ingredient } from "../generated/prisma/client.ts"
import type { OrderLine } from "../src/domain.ts"
import { requirements, withAvailability, type MovementKind } from "../src/stock.ts"
import { currentMenu, MenuInvalid } from "./menu.ts"
import { db } from "./db.ts"

export type Tx = Prisma.TransactionClient
export type Audit = { actor?: string; deviceId: string }
type Delta = {
  kind: MovementKind; orderId?: string; purchaseId?: number; reason?: string
  delta?: Prisma.Decimal; reservedDelta?: Prisma.Decimal; cost?: Prisma.Decimal; minimum?: Prisma.Decimal
}

export async function stockMenu() {
  return db.$transaction(async tx => {
    const state = await tx.serviceState.findUniqueOrThrow({ where: {id:1} })
    const menu = await currentMenu(tx)
    const rows = await tx.ingredient.findMany({select:{key:true,onHand:true,reserved:true}})
    const balances = new Map(rows.map(i => [i.key,i.onHand.minus(i.reserved).toNumber()]))
    return { version:menu.version, stockVersion:state.stockVersion, items:withAvailability(menu.items,balances) }
  }, { isolationLevel:"RepeatableRead" })
}

// All stock writers take the service row first. Cash and order locks must follow it.
export async function lockStock(tx: Tx) {
  await tx.$queryRaw`SELECT id FROM "ServiceState" WHERE id = 1 FOR UPDATE`
}

export async function bumpStock(tx: Tx) {
  await tx.serviceState.update({where:{id:1},data:{stockVersion:{increment:1}}})
}

export async function move(tx: Tx, audit: Audit, item: Ingredient, change: Delta) {
  const {kind,orderId,purchaseId,reason="",delta=new Prisma.Decimal(0),reservedDelta=new Prisma.Decimal(0),
    cost=item.unitCost, minimum=item.minimum} = change
  const updated = await tx.ingredient.update({ where:{id:item.id}, data:{
    onHand:{increment:delta}, reserved:{increment:reservedDelta}, unitCost:cost, minimum, version:{increment:1},
  } })
  await tx.stockMovement.create({data:{ ...audit, ingredientId:item.id, kind, orderId, purchaseId, reason,
    before:item.onHand, delta, reservedDelta, unitCost:cost }})
  return updated
}

export async function reserve(tx: Tx, audit: Audit, orderId: string, lines: OrderLine[], revising = false) {
  const need = requirements(lines)
  const existing = await tx.stockReservation.findMany({where:{orderId}})
  // A reopened ticket may have been packed more than once. Never return prepared
  // food to stock or reserve ingredients already consumed by this order.
  const consumed = revising && lines.length ? await tx.stockMovement.groupBy({
    by: ["ingredientId"], where: { orderId, kind: "consume" }, _sum: { delta: true },
  }) : []
  const items = await tx.ingredient.findMany({where:{OR:[
    {key:{in:[...need.keys()]}},{id:{in:existing.map(r => r.ingredientId)}},
  ]}})
  let changed = false
  for (const item of items) {
    const previous = existing.find(r => r.ingredientId === item.id)
    const used = consumed.find(row => row.ingredientId === item.id)?._sum.delta ?? 0
    const quantity = Prisma.Decimal.max(0, new Prisma.Decimal(need.get(item.key) ?? 0).div(1000).plus(used))
    const delta = quantity.minus(previous?.quantity ?? 0)
    if (delta.isZero()) continue
    if (delta.gt(0) && item.onHand.minus(item.reserved).lt(delta))
      throw new MenuInvalid("Estoque insuficiente. Confira os itens e as quantidades.")
    changed = true
    const key = {orderId,ingredientId:item.id}
    if (quantity.isZero()) await tx.stockReservation.delete({where:{orderId_ingredientId:key}})
    else await tx.stockReservation.upsert({where:{orderId_ingredientId:key},create:{...key,quantity},update:{quantity}})
    await move(tx,audit,item,{kind:delta.gt(0) ? "reserve" : "release", orderId, reservedDelta:delta})
  }
  if (changed) await bumpStock(tx)
}

export async function consume(tx: Tx, audit: Audit, orderId: string) {
  const rows = await tx.stockReservation.findMany({where:{orderId},include:{ingredient:true}})
  if (!rows.length) return
  for (const {quantity,ingredient} of rows) {
    const delta = quantity.negated()
    await move(tx,audit,ingredient,{kind:"consume",orderId,delta,reservedDelta:delta})
  }
  await tx.stockReservation.deleteMany({where:{orderId}})
  await bumpStock(tx)
}

/**
 * Put back the ingredients of cancelled units that returned to stock unused, such as closed drinks.
 * Never returns more than this order's net consumption, so repeated or oversized returns cannot inflate stock.
 */
export async function returnConsumed(tx: Tx, audit: Audit, orderId: string, lines: Pick<OrderLine,"quantity"|"parts">[], reason: string) {
  const need = requirements(lines)
  if (!need.size) return 0
  const net = await tx.stockMovement.groupBy({ by:["ingredientId"], where:{ orderId, kind:{ in:["consume","return"] } }, _sum:{ delta:true } })
  const items = await tx.ingredient.findMany({ where:{ key:{ in:[...need.keys()] } } })
  let returned = 0
  for (const item of items) {
    const consumed = (net.find(row => row.ingredientId === item.id)?._sum.delta ?? new Prisma.Decimal(0)).negated()
    const delta = Prisma.Decimal.min(new Prisma.Decimal(need.get(item.key)!).div(1000), consumed)
    if (delta.lte(0)) continue
    await move(tx,audit,item,{ kind:"return", orderId, delta, reason })
    returned++
  }
  if (returned) await bumpStock(tx)
  return returned
}

// Start tracking accepted, still-unpacked tickets when the manager enters the opening count.
export async function openingReservations(tx: Tx, audit: Audit, item: Ingredient) {
  const orders = await tx.order.findMany({where:{canceledAt:null,status:{in:["new","preparing"]}},
    select:{id:true,lines:{select:{parts:true,quantity:true}}}})
  for (const order of orders) {
    const needed = requirements(order.lines.map(l => ({
      quantity:l.quantity,parts:Array.isArray(l.parts) ? l.parts as OrderLine["parts"] : [],
    }))).get(item.key)
    if (!needed) continue
    const quantity = new Prisma.Decimal(needed).div(1000)
    await tx.stockReservation.create({data:{orderId:order.id,ingredientId:item.id,quantity}})
    await move(tx,audit,item,{kind:"reserve",orderId:order.id,reservedDelta:quantity,reason:"Pedido anterior ao cadastro"})
  }
}
