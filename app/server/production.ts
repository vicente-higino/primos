import { Prisma, type Ingredient } from "../generated/prisma/client.ts"
import type { ProductionBoard, Recipe, Unit } from "../src/stock.ts"
import { db } from "./db.ts"
import { repeated } from "./once.ts"
import { bumpStock, expiryDate, InventoryError, lockStock, move, type Audit, type Tx } from "./stock.ts"

/*
 * Ingredients made in the restaurant, such as pizza dough. A recipe says what one batch takes and yields.
 * Recording a batch moves value inside the stock, from what it took to what came out, so it is never an expense:
 * orders consume the finished ingredient as before, at its average cost. The caller holds the stock lock.
 */

type Who = Audit & { actor: string }
const zero = new Prisma.Decimal(0)
const text = (n: Prisma.Decimal) => n.toNumber().toLocaleString("pt-BR", { maximumFractionDigits: 3 })

function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new InventoryError(message)
}

/** Average cost after a quantity worth `value` enters. An empty or negative balance takes the new price whole. */
function mixed(item: Ingredient, delta: Prisma.Decimal, value: Prisma.Decimal) {
  const cost = item.onHand.lte(0) ? value.div(delta) : item.onHand.mul(item.unitCost).plus(value).div(item.onHand.plus(delta))
  check(cost.lt(1e9), "Custo unitário acima do limite.")
  return cost.toDecimalPlaces(6)
}

/** Whether making `from` takes `target`, directly or through other recipes. */
export async function madeWith(tx: Tx, from: number[], target: number) {
  const parts = await tx.recipePart.findMany({ select: { madeId: true, ingredientId: true } })
  const seen = new Set<number>(), next = [...from]
  while (next.length) {
    const id = next.pop()!
    if (id === target) return true
    if (seen.has(id)) continue
    seen.add(id)
    next.push(...parts.filter(p => p.madeId === id).map(p => p.ingredientId))
  }
  return false
}

/** Save what one batch takes and yields, or remove the recipe. Batches already made keep what they took. */
export async function setRecipe(tx: Tx, who: Who, id: number, made: Prisma.Decimal | null, parts: { id: number; quantity: Prisma.Decimal }[]) {
  const item = await tx.ingredient.findUnique({ where: { id } })
  check(item?.tracked && !item.mergedIntoId, "Ingrediente não encontrado.")
  if (made) {
    check(made.gt(0) && parts.length && parts.every(p => p.quantity.gt(0)), "Informe o rendimento e a quantidade de cada ingrediente.")
    check(new Set(parts.map(p => p.id)).size === parts.length, "Ingrediente repetido.")
    const known = await tx.ingredient.count({ where: { id: { in: parts.map(p => p.id) }, tracked: true, archivedAt: null } })
    check(known === parts.length, "Cadastre no estoque todos os ingredientes da receita.")
    check(!await madeWith(tx, parts.map(p => p.id), id), item.name + " não pode entrar na própria receita, nem por outra receita.")
  }
  await tx.recipePart.deleteMany({ where: { madeId: id } })
  if (made) await tx.recipePart.createMany({ data: parts.map((p, position) => ({ madeId: id, ingredientId: p.id, quantity: p.quantity, position })) })
  await tx.ingredient.update({ where: { id }, data: { recipeYield: made, version: { increment: 1 } } })
  await tx.managementEvent.create({ data: { ...who, action: made ? "Receita de produção" : "Receita de produção retirada", target: item.name,
    detail: made ? "Rende " + text(made) + " " + item.unit + " · " + parts.length + (parts.length === 1 ? " ingrediente" : " ingredientes") : "" } })
}

/** What is made here and its balances, for whoever records batches. Never costs. */
export async function productionBoard(): Promise<ProductionBoard> {
  const [items, latest] = await db.$transaction([
    db.ingredient.findMany({ where: { recipeYield: { not: null }, archivedAt: null }, orderBy: { name: "asc" }, include: { recipe: { orderBy: { position: "asc" }, include: { ingredient: true } } } }),
    db.production.findMany({ orderBy: { id: "desc" }, take: 5, include: { ingredient: true } }),
  ])
  const shown = (i: Ingredient) => ({ id: i.id, name: i.name, unit: i.unit as Unit, onHand: i.onHand.toNumber() })
  return {
    items: items.map(i => ({ ...shown(i), yield: i.recipeYield!.toNumber(), parts: i.recipe.map(p => ({ ...shown(p.ingredient), quantity: p.quantity.toNumber() })) })),
    latest: latest.map(p => ({ id: p.id, name: p.ingredient.name, unit: p.ingredient.unit as Unit, quantity: p.quantity.toNumber(), actor: p.actor, createdAt: p.createdAt.toISOString(), undone: !!p.undoneAt })),
  }
}

/** Whether the recipe is still the one a person saw. Null means none. */
export const sameRecipe = (item: Ingredient & { recipe: { ingredientId: number; quantity: Prisma.Decimal }[] }, seen: Recipe | null) => seen === null ? item.recipeYield === null
  : !!item.recipeYield?.eq(seen.yield) && item.recipe.length === seen.parts.length && item.recipe.every(p => seen.parts.some(q => q.id === p.ingredientId && p.quantity.eq(q.quantity)))

type Batch = { requestId: string; id: number; batches: string; quantity: string; recipe: Recipe; expiresOn?: string }
/**
 * Record a batch once, however often the request arrives. Orders move the stock all the time, so this checks the recipe
 * the person saw instead of the stock version; balances are checked again under the lock.
 */
export function recordProduction({ requestId, ...batch }: Batch, who: Who) {
  return db.$transaction(async tx => {
    if (await repeated(tx, requestId, who, batch)) return
    await lockStock(tx)
    const item = await tx.ingredient.findUnique({ where: { id: batch.id }, include: { recipe: true } })
    check(item && sameRecipe(item, batch.recipe), "A receita mudou. Volte e confira as quantidades.")
    const amount = (value: string) => new Prisma.Decimal(value.replace(",", "."))
    await produce(tx, who, batch.id, amount(batch.batches), amount(batch.quantity), expiryDate(batch.expiresOn))
    await bumpStock(tx)
  }, { timeout: 15000 })
}

/** Record a batch: takes its ingredients at their average cost and adds what really came out, worth the same total. */
async function produce(tx: Tx, who: Who, id: number, batches: Prisma.Decimal, quantity: Prisma.Decimal, expiresOn: Date | null) {
  const item = await tx.ingredient.findUnique({ where: { id }, include: { recipe: { orderBy: { position: "asc" }, include: { ingredient: true } } } })
  check(item?.tracked && item.recipeYield && item.recipe.length, "Cadastre a receita antes de produzir.")
  check(batches.gt(0) && quantity.gt(0), "Informe uma quantidade maior que zero.")
  const takes = item.recipe.map(p => {
    const amount = p.quantity.mul(batches).toDecimalPlaces(3)
    return { item: p.ingredient, amount, value: amount.mul(p.ingredient.unitCost).toDecimalPlaces(6) }
  })
  check(takes.every(t => t.amount.gt(0)), "Quantidade pequena demais para a receita.")
  const short = takes.filter(t => t.amount.gt(t.item.onHand))
  check(!short.length, "Saldo insuficiente: " + short.map(t => `${t.item.name} (precisa de ${text(t.amount)} ${t.item.unit}, há ${text(t.item.onHand)})`).join("; ") + ". Confira as quantidades ou conte o estoque.")
  const cost = takes.reduce((sum, t) => sum.plus(t.value), zero)
  const expected = item.recipeYield.mul(batches).toDecimalPlaces(3)
  check(expected.gt(0), "Quantidade pequena demais para a receita.")
  const { id: productionId } = await tx.production.create({ data: { ingredientId: id, batches, expected, quantity, cost, actor: who.actor } })
  for (const t of takes) await move(tx, who, t.item, { kind: "use", productionId, delta: t.amount.negated(), value: t.value.negated(), reason: item.name })
  await move(tx, who, item, { kind: "produce", productionId, delta: quantity, expiresOn, value: cost, cost: mixed(item, quantity, cost) })
}

/** Undo a batch recorded by mistake, while all of it is still there. Opposite movements return each ingredient at the cost it left with. */
export async function undoProduction(tx: Tx, who: Who, id: number, reason: string) {
  const row = await tx.production.findUnique({ where: { id }, include: { ingredient: true, movements: { where: { kind: "use" }, orderBy: { id: "asc" }, include: { ingredient: true } } } })
  check(row && !row.undoneAt, "Produção já desfeita ou inexistente.")
  const item = row.ingredient
  check(item.onHand.minus(item.reserved).gte(row.quantity), "Parte de " + item.name + " já foi usada ou está reservada para pedidos. Corrija pela contagem.")
  check([item, ...row.movements.map(m => m.ingredient)].every(i => i.mergedIntoId === null), "Um dos ingredientes foi juntado com outro. Corrija pela contagem.")
  const left = item.onHand.minus(row.quantity), worth = item.onHand.mul(item.unitCost).minus(row.cost)
  // Counts or a typed cost since then can leave no value for the rest, which then keeps its current cost.
  const cost = left.gt(0) && worth.gt(0) ? worth.div(left).toDecimalPlaces(6) : item.unitCost
  await tx.production.update({ where: { id }, data: { undoneAt: new Date(), undoneBy: who.actor, undoReason: reason } })
  await move(tx, who, item, { kind: "produce", productionId: id, delta: row.quantity.negated(), value: row.cost.negated(), cost, reason })
  for (const m of row.movements) {
    const delta = m.delta.negated(), value = (m.value ?? zero).negated()
    await move(tx, who, m.ingredient, { kind: "use", productionId: id, delta, value, cost: mixed(m.ingredient, delta, value), reason })
  }
}
