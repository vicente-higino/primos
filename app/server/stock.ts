import { Prisma, type Ingredient } from "../generated/prisma/client.ts"
import type { OrderLine, Station } from "../src/domain.ts"
import { financialDate } from "../src/finance.ts"
import { neededOf, refTargets, requirements, stockRef, stockRefs, withAvailability, type Expiry, type MovementKind, type Unit } from "../src/stock.ts"
import { currentMenu, MenuInvalid } from "./menu.ts"
import type { IngredientEntry } from "../src/catalog.ts"
import { db } from "./db.ts"

export class InventoryError extends Error {}
export type Tx = Prisma.TransactionClient
export type Audit = { actor?: string; deviceId: string }
type Delta = {
  kind: MovementKind; orderId?: string; purchaseId?: number; productionId?: number; value?: Prisma.Decimal; reason?: string
  delta?: Prisma.Decimal; reservedDelta?: Prisma.Decimal; cost?: Prisma.Decimal; minimum?: Prisma.Decimal; expiresOn?: Date | null
}

/** An optional YYYY-MM-DD typed with what enters the stock. */
export function expiryDate(day: unknown) {
  if (typeof day !== "string" || !day) return null
  if (day < financialDate(Date.now())) throw new InventoryError("Essa validade já passou. Confira a data.")
  return new Date(day + "T00:00:00Z")
}

/**
 * Dated goods still in stock. Nobody says which box was opened, so this takes the oldest as used first: what is left of an
 * entry is the balance beyond everything that entered after it. A loss or a count therefore clears the oldest date.
 */
export async function expiries(tx: Tx): Promise<Expiry[]> {
  const rows = await tx.$queryRaw<(Omit<Expiry, "left"> & { left: Prisma.Decimal })[]>`
    SELECT m.id, m."ingredientId", to_char(m."expiresOn", 'YYYY-MM-DD') AS "on", least(m.delta, i."onHand" - later.total) AS "left"
    FROM "StockMovement" m JOIN "Ingredient" i ON i.id = m."ingredientId" LEFT JOIN "Production" made ON made.id = m."productionId"
    CROSS JOIN LATERAL (SELECT coalesce(sum(l.delta), 0) AS total FROM "StockMovement" l LEFT JOIN "Production" p ON p.id = l."productionId"
      WHERE l."ingredientId" = m."ingredientId" AND l.id > m.id AND l.kind IN ('receipt', 'produce') AND l.delta > 0 AND p."undoneAt" IS NULL) later
    WHERE m."expiresOn" IS NOT NULL AND m.delta > 0 AND made."undoneAt" IS NULL AND i."onHand" > later.total
    ORDER BY m."expiresOn", m.id`
  return rows.map(r => ({ ...r, left: r.left.toNumber() }))
}

/** The menu with what is out of stock. Inside a transaction, pass it: asking for a second connection there could block. */
export function stockMenu(tx?: Tx) {
  return tx ? readStockMenu(tx) : db.$transaction(readStockMenu, { isolationLevel:"RepeatableRead" })
}
async function readStockMenu(tx: Tx) {
  const state = await tx.serviceState.findUniqueOrThrow({ where: {id:1} })
  const menu = await currentMenu(tx)
  const rows = await tx.ingredient.findMany({where:{tracked:true},select:{id:true,key:true,onHand:true,reserved:true}})
  const balances = new Map(rows.flatMap(i => stockRefs(i).map(ref => [ref,i.onHand.minus(i.reserved).toNumber()] as const)))
  return { version:menu.version, stockVersion:state.stockVersion, items:withAvailability(menu.items,balances,await unavailableIngredients(tx)) }
}

/** Ingredients marked Esgotado. */
export async function unavailableIngredients(tx: Tx | typeof db = db) {
  return new Set((await tx.ingredient.findMany({where:{available:false},select:{id:true}})).map(r => r.id))
}

/** The Ingredientes list: names, units, availability and the products using each. No balances or costs. */
export async function ingredientEntries(): Promise<IngredientEntry[]> {
  return db.$transaction(async tx => {
    const {items} = await currentMenu(tx)
    // Merged ingredients leave the list; hidden ones stay for "Ocultos".
    const rows = await tx.ingredient.findMany({where:{mergedIntoId:null},select:{id:true,name:true,unit:true,available:true,tracked:true,archivedAt:true,highlightStations:true},orderBy:{name:"asc"}})
    // Packaging counts as use, but no station prepares it.
    const packed = (id: number) => items.filter(item => item.packaging?.some(p => p.ingredientId === id)).map(item => item.name)
    const portions = items.map(item => ({name:item.name,parts:[...item.parts,
      ...item.groups.flatMap(g => g.options.flatMap(o => o.parts)),...item.extras.flatMap(e => e.parts)]}))
    return rows.map(({archivedAt,highlightStations,...r}) => {
      const uses = portions.map(item => ({...item,parts:item.parts.filter(p => p.ingredientId === r.id)})).filter(item => item.parts.length)
      return {...r,hidden:!!archivedAt,unit:r.unit as Unit,highlight:highlightStations,products:[...new Set([...uses.map(item => item.name),...packed(r.id)])],
        stations:[...new Set(uses.flatMap(item => item.parts.map(p => p.station)))]}
    })
  }, { isolationLevel:"RepeatableRead" })
}

export async function setIngredientAvailability(id: number, available: boolean, audit: Audit) {
  await db.$transaction(async tx => {
    await lockStock(tx)
    const row = await tx.ingredient.findUnique({where:{id}})
    if (!row) throw new MenuInvalid("Ingrediente não encontrado.")
    if (row.available === available) return
    await tx.ingredient.update({where:{id},data:{available,version:{increment:1}}})
    await tx.managementEvent.create({data:{actor:audit.actor ?? "Tela da cozinha",deviceId:audit.deviceId,
      action:available ? "Ingrediente disponível" : "Ingrediente em falta",target:row.name,detail:""}})
    // Screens reload the menu when the stock version moves.
    await bumpStock(tx)
  })
}

/** Show or stop showing an ingredient's queue total in one station's kitchen summary. */
export async function setIngredientHighlight(id: number, station: Station, highlighted: boolean, audit: Audit) {
  await db.$transaction(async tx => {
    await lockStock(tx)
    const row = await tx.ingredient.findUnique({where:{id}})
    if (!row || row.mergedIntoId !== null) throw new MenuInvalid("Ingrediente não encontrado.")
    if (row.highlightStations.includes(station) === highlighted) return
    const info = await tx.station.findUnique({where:{id:station}})
    if (!info || (highlighted && info.archivedAt)) throw new MenuInvalid("Estação arquivada ou inexistente.")
    const highlightStations = highlighted ? [...row.highlightStations,station] : row.highlightStations.filter(s => s !== station)
    await tx.ingredient.update({where:{id},data:{highlightStations,version:{increment:1}}})
    await tx.managementEvent.create({data:{actor:audit.actor ?? "Tela da cozinha",deviceId:audit.deviceId,
      action:highlighted ? "Ingrediente no resumo da fila" : "Ingrediente fora do resumo da fila",target:row.name,detail:info.name}})
    // Not a stock change, but kitchen screens reload their ingredient list when the stock version moves.
    await bumpStock(tx)
  })
}

/** Names and units for the recipe editor. No balances or costs. */
export async function ingredientCatalog() {
  const rows = await db.ingredient.findMany({where:{archivedAt:null},select:{id:true,name:true,unit:true},orderBy:{name:"asc"}})
  return rows.map(r => ({...r,unit:r.unit as Unit}))
}

// All stock writers take the service row first. Cash and order locks must follow it.
export async function lockStock(tx: Tx) {
  await tx.$queryRaw`SELECT id FROM "ServiceState" WHERE id = 1 FOR UPDATE`
}

export async function bumpStock(tx: Tx) {
  await tx.serviceState.update({where:{id:1},data:{stockVersion:{increment:1}}})
}

// Untracked catalog rows never reserve or block a sale until Estoque opens them.
function tracked(need: Map<string,number>): Prisma.IngredientWhereInput {
  const {ids,keys} = refTargets(need)
  return {tracked:true,OR:[{id:{in:ids}},{key:{in:keys}}]}
}

export async function move(tx: Tx, audit: Audit, item: Ingredient, change: Delta) {
  const {kind,orderId,purchaseId,productionId,value,reason="",delta=new Prisma.Decimal(0),reservedDelta=new Prisma.Decimal(0),
    cost=item.unitCost, minimum=item.minimum, expiresOn} = change
  const updated = await tx.ingredient.update({ where:{id:item.id}, data:{
    onHand:{increment:delta}, reserved:{increment:reservedDelta}, unitCost:cost, minimum, version:{increment:1},
  } })
  await tx.stockMovement.create({data:{ ...audit, ingredientId:item.id, kind, orderId, purchaseId, productionId, value, reason,
    before:item.onHand, delta, reservedDelta, unitCost:cost, expiresOn }})
  return updated
}

/** Says which packaging ran out, since the product itself may still be served at a table. */
const shortText = (item: Pick<Ingredient, "id" | "key" | "name">, lines: Pick<OrderLine, "parts">[]) =>
  lines.some(l => l.parts?.some(p => p.packaging && stockRefs(item).includes(stockRef(p)))) ? "Acabou a embalagem: " + item.name + ". Confira o estoque."
    : "Estoque insuficiente. Confira os itens e as quantidades."

/** Preview only. Acceptance still reserves against the locked stock ledger. */
export async function checkDraftStock(tx: Tx, lines: OrderLine[]) {
  const need = requirements(lines)
  for (const item of await tx.ingredient.findMany({ where: tracked(need) })) {
    if (item.onHand.minus(item.reserved).lt(new Prisma.Decimal(neededOf(need, item)).div(1000)))
      throw new MenuInvalid(shortText(item, lines))
  }
}

export async function reserve(tx: Tx, audit: Audit, orderId: string, lines: OrderLine[], revising = false) {
  const need = requirements(lines)
  const existing = await tx.stockReservation.findMany({where:{orderId}})
  // A reopened ticket may have been packed more than once. Never return prepared
  // food to stock or reserve ingredients already consumed by this order.
  const consumed = revising && lines.length ? await tx.stockMovement.groupBy({
    by: ["ingredientId"], where: { orderId, kind: "consume" }, _sum: { delta: true },
  }) : []
  const items = await tx.ingredient.findMany({where:{OR:[tracked(need),{id:{in:existing.map(r => r.ingredientId)}}]}})
  let changed = false
  for (const item of items) {
    const previous = existing.find(r => r.ingredientId === item.id)
    const used = consumed.find(row => row.ingredientId === item.id)?._sum.delta ?? 0
    const quantity = Prisma.Decimal.max(0, new Prisma.Decimal(neededOf(need,item)).div(1000).plus(used))
    const delta = quantity.minus(previous?.quantity ?? 0)
    if (delta.isZero()) continue
    if (delta.gt(0) && item.onHand.minus(item.reserved).lt(delta))
      throw new MenuInvalid(shortText(item, lines))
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
  const items = await tx.ingredient.findMany({ where:tracked(need) })
  let returned = 0
  for (const item of items) {
    const consumed = (net.find(row => row.ingredientId === item.id)?._sum.delta ?? new Prisma.Decimal(0)).negated()
    const delta = Prisma.Decimal.min(new Prisma.Decimal(neededOf(need,item)).div(1000), consumed)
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
    const needed = neededOf(requirements(order.lines.map(l => ({
      quantity:l.quantity,parts:Array.isArray(l.parts) ? l.parts as OrderLine["parts"] : [],
    }))),item)
    if (!needed) continue
    const quantity = new Prisma.Decimal(needed).div(1000)
    await tx.stockReservation.create({data:{orderId:order.id,ingredientId:item.id,quantity}})
    await move(tx,audit,item,{kind:"reserve",orderId:order.id,reservedDelta:quantity,reason:"Pedido anterior ao cadastro"})
  }
}
