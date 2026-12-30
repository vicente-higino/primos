import { attentionRules, addUse, boughtUse, mayUse, priceDelta, type AffectedProduct, type PriceChange, type PriceReport, type PurchasePoint } from "../../src/financial/profitability.ts"
import { addDays } from "../../src/payments.ts"
import { estimateCost, type CostItem, type Unit } from "../../src/stock.ts"
import { currentMenu } from "../menu.ts"
import { settings, today, type Tx } from "./common.ts"
import { bounds } from "./result.ts"

/** Today's average cost of every ingredient, in reais, with what is made here and from what. Merged names are left out. */
export async function costItems(tx: Tx): Promise<{ stock: CostItem[]; root: (id: number) => number }> {
  const rows = await tx.ingredient.findMany({ orderBy: { name: "asc" }, include: { recipe: { orderBy: { position: "asc" } } } }), byId = new Map(rows.map(row => [row.id, row]))
  const root = (id: number) => { for (let depth = 0; depth < 10; depth++) { const next = byId.get(id)?.mergedIntoId; if (next == null) break; id = next } return id }
  return { root, stock: rows.filter(row => row.mergedIntoId === null).map(row => ({ id: row.id, name: row.name, key: row.key, unit: row.unit as Unit, unitCost: row.unitCost.toNumber(),
    recipe: row.recipeYield && { yield: row.recipeYield.toNumber(), parts: row.recipe.map(part => ({ id: part.ingredientId, quantity: part.quantity.toNumber() })) } })) }
}

const kept = 6
/**
 * What each ingredient cost in the period, the newest first, and the last price before it. One purchase is one price, however many deliveries it took,
 * and it includes the shared freight and discounts. A purchase given back whole says nothing about the price. What is made here has its batches.
 */
async function history(tx: Tx, from: string, to: string, root: (id: number) => number) {
  const points = new Map<number, { made: boolean; list: (PurchasePoint & { at: number })[] }>()
  const rows = await tx.$queryRaw<{ ingredientId: number; made: boolean; on: string; at: number; price: number; supplier: string }[]>`
    WITH ${bounds(from, to)}, back AS (SELECT "purchaseId", sum(quantity) AS quantity FROM "SupplierReturn" GROUP BY 1),
    bought AS (
      SELECT p."ingredientId", false AS made, min(m."createdAt") AS at, (p.total / p.quantity * 100)::float8 AS price, s.name AS supplier
      FROM "Purchase" p JOIN "StockMovement" m ON m."purchaseId" = p.id AND m.kind = 'receipt' JOIN "Supplier" s ON s.id = p."supplierId" LEFT JOIN back b ON b."purchaseId" = p.id, bounds
      WHERE m."createdAt" < hi GROUP BY p.id, s.name, b.quantity HAVING sum(m.delta) > coalesce(b.quantity, 0)
      UNION ALL
      SELECT p."ingredientId", true, p."createdAt", (p.cost / p.quantity * 100)::float8, '' FROM "Production" p, bounds WHERE p."undoneAt" IS NULL AND p."createdAt" < hi AND p.quantity > 0
    ), ranked AS (SELECT b.*, b.at < lo AS earlier, row_number() OVER (PARTITION BY "ingredientId", made, b.at < lo ORDER BY at DESC) AS place FROM bought b, bounds)
    SELECT "ingredientId", made, extract(epoch FROM at)::float8 AS at, to_char(at AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD') AS "on", price, supplier FROM ranked WHERE NOT earlier OR place = 1 ORDER BY at DESC`
  for (const { ingredientId, made, ...point } of rows) {
    // An ingredient with both keeps what was bought, which is the price somebody can negotiate.
    const id = root(ingredientId), old = points.get(id)
    if (!old || old.made && !made) points.set(id, { made, list: [point] })
    else if (old.made === made) old.list.push(point)
  }
  for (const row of points.values()) row.list.sort((a, b) => b.at - a.at)
  return points
}

/** What accepted orders asked for, by product, with what is made here opened into what is bought. Taken from the orders, so no ingredient counts twice. */
async function salesUse(tx: Tx, from: string, to: string, stock: CostItem[], root: (id: number) => number) {
  const byId = new Map(stock.map(item => [item.id, item])), use = new Map<string, Map<number, number>>()
  const rows = await tx.$queryRaw<{ product: string; id: number; quantity: number }[]>`
    WITH ${bounds(from, to)} SELECT l."productId" AS product, (p->>'ingredientId')::int AS id, sum((p->>'amount')::numeric * l.quantity)::float8 AS quantity
    FROM "Order" o JOIN "OrderLine" l ON l."orderId" = o.id CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(l.parts) = 'array' THEN l.parts ELSE '[]'::jsonb END) p, bounds
    WHERE o."createdAt" >= lo AND o."createdAt" < hi AND o."canceledAt" IS NULL AND l."productId" IS NOT NULL AND p->>'ingredientId' IS NOT NULL AND coalesce(p->>'change', '') <> 'remove' AND (p->>'amount')::numeric > 0 GROUP BY 1, 2`
  for (const row of rows) {
    const item = byId.get(root(row.id)), own = use.get(row.product) ?? new Map<number, number>()
    if (item) addUse(own, item, row.quantity, stock)
    use.set(row.product, own)
  }
  const units = await tx.$queryRaw<{ product: string; units: number }[]>`WITH ${bounds(from, to)} SELECT l."productId" AS product, sum(l.quantity)::int AS units FROM "Order" o JOIN "OrderLine" l ON l."orderId" = o.id, bounds
    WHERE o."createdAt" >= lo AND o."createdAt" < hi AND o."canceledAt" IS NULL AND l."productId" IS NOT NULL GROUP BY 1`
  return { use, units: new Map(units.map(row => [row.product, row.units])) }
}

/**
 * Purchase prices up to a day, against the purchase before, and what the last change costs a month. The estimate takes the 30 days
 * of accepted orders that end there, today's recipes for what is made here, and the whole quantity at the new price.
 */
export async function priceReport(tx: Tx, from: string, to: string): Promise<PriceReport> {
  const end = [to, today()].sort()[0], window = { from: addDays(end, -(attentionRules.days - 1)), to: end }, { costRise } = await settings(tx)
  const { stock, root } = await costItems(tx), points = await history(tx, from, end, root), { use, units } = await salesUse(tx, window.from, window.to, stock, root), { items } = await currentMenu(tx)
  const active = items.filter(item => item.availability !== "archived").map(item => {
    let recipe = new Map<number, number>()
    try { recipe = boughtUse(estimateCost(item, items, stock).parts, stock) } catch { /* A combo with an item off sale. */ }
    return { item, may: mayUse(item, items, stock), recipe }
  })
  const ingredients = stock.flatMap((entry): PriceChange[] => {
    const found = points.get(entry.id)
    // Only what moved in the period: older prices are not news.
    if (!found || found.list[0].on < from) return []
    const all = found.list.map(({ at: _, ...point }) => point), latest = all[0], previous = all.length > 1 ? all.find(point => point.on < from) ?? all.at(-1)! : null
    const change = previous && previous.price > 0 ? latest.price / previous.price - 1 : null, delta = priceDelta({ latest, previous })
    const row = { id: entry.id, name: entry.name, unit: entry.unit, history: all.slice(0, kept), latest, previous, made: found.made, average: entry.unitCost ? entry.unitCost * 100 : null, change, relevant: !found.made && change !== null && Math.abs(change) >= costRise / 100 }
    // The ingredients of a batch already carry their own change.
    if (found.made) return [{ ...row, products: [], monthly: 0 }]
    const products = active.filter(p => p.may.has(entry.id)).map(({ item, recipe }): AffectedProduct => ({ id: item.id, name: item.name, perUnit: recipe.has(entry.id) ? recipe.get(entry.id)! * delta : null,
      units: units.get(item.id) ?? 0, monthly: Math.round((use.get(item.id)?.get(entry.id) ?? 0) * delta) })).sort((a, b) => Math.abs(b.monthly) - Math.abs(a.monthly) || Math.abs(b.perUnit ?? 0) - Math.abs(a.perUnit ?? 0) || a.name.localeCompare(b.name, "pt-BR"))
    return [{ ...row, products, monthly: products.reduce((sum, p) => sum + p.monthly, 0) }]
  }).sort((a, b) => Number(a.made) - Number(b.made) || b.monthly - a.monthly || (b.change ?? -9) - (a.change ?? -9))
  return { from, to, window, threshold: costRise, ingredients, monthly: ingredients.reduce((sum, row) => sum + row.monthly, 0) }
}

/** Ingredients on the menu, still in use, whose cost nobody updated for a long time. */
export async function staleCosts(tx: Tx, used: Set<number>) {
  const limit = addDays(today(), -attentionRules.staleDays)
  return tx.$queryRaw<{ id: number; name: string; on: string }[]>`SELECT i.id, i.name, to_char(m.at AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD') AS "on" FROM "Ingredient" i
    JOIN LATERAL (SELECT max("createdAt") AS at FROM "StockMovement" WHERE "ingredientId" = i.id AND kind IN ('opening', 'configure', 'receipt', 'produce')) m ON true
    WHERE i.id = ANY(${[...used]}) AND i."unitCost" > 0 AND i."mergedIntoId" IS NULL AND m.at < ${limit}::date::timestamp AT TIME ZONE 'America/Sao_Paulo' ORDER BY m.at`
}
