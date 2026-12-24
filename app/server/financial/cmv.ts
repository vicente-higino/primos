import { Prisma } from "../../generated/prisma/client.ts"
import type { CmvIngredient, CmvReport, CmvTotals, Slice } from "../../src/financial/reports.ts"
import { estimateCost, type StockItem, type Unit } from "../../src/stock.ts"
import type { Access } from "../../src/permissions.ts"
import { currentMenu } from "../menu.ts"
import { stationNames } from "../stations.ts"
import type { Tx } from "./common.ts"
import { bounds, statement } from "./result.ts"

/** What the stock was worth at the end of a day, from the last movement of each ingredient: its balance at the cost of that moment. */
export async function stockValue(tx: Tx, day: string) {
  const [row] = await tx.$queryRaw<{ cents: number }[]>`SELECT round(coalesce(sum(value), 0) * 100)::float8 AS cents FROM (
    SELECT DISTINCT ON ("ingredientId") (before + delta) * "unitCost" AS value FROM "StockMovement" WHERE "createdAt" < (${day}::date + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo' ORDER BY "ingredientId", id DESC) x`
  return row.cents
}

/**
 * Two readings of the same month. Theoretical: what recipes consumed. Actual: opening + purchases - returns - closing.
 * Batches made in the restaurant only move value between ingredients (`produced`), so they add nothing to either.
 * They differ by losses, count differences and cost corrections, and each has its own column.
 */
export async function cmvReport(from: string, to: string, access: Access, tx: Tx): Promise<CmvReport> {
  const rows = await tx.$queryRaw<(Omit<CmvIngredient, "category" | "before" | "price"> & { category: string | null; before: number | null; price: number | null; returned: number })[]>`
    WITH ${bounds(from, to)},
    first AS (SELECT DISTINCT ON (m."ingredientId") m."ingredientId" AS id, (m.before + m.delta) * m."unitCost" AS value, m."unitCost" AS cost FROM "StockMovement" m, bounds WHERE m."createdAt" < lo ORDER BY m."ingredientId", m.id DESC),
    last AS (SELECT DISTINCT ON (m."ingredientId") m."ingredientId" AS id, (m.before + m.delta) * m."unitCost" AS value, m."unitCost" AS cost FROM "StockMovement" m, bounds WHERE m."createdAt" < hi ORDER BY m."ingredientId", m.id DESC),
    used AS (SELECT m."ingredientId" AS id, sum(CASE WHEN m.kind = 'receipt' THEN m.delta * p.total / p.quantity WHEN m.kind = 'opening' THEN m.delta * m."unitCost" END) AS bought,
        sum(-m.delta * m."unitCost") FILTER (WHERE m.kind IN ('consume', 'return')) AS consumed, sum(-m.delta * m."unitCost") FILTER (WHERE m.kind IN ('waste', 'spoilage')) AS waste, sum(-m.delta * m."unitCost") FILTER (WHERE m.kind IN ('count', 'add', 'remove')) AS adjusted,
        sum(m.value) FILTER (WHERE m.kind IN ('produce', 'use')) AS produced, sum(r.value) AS returned, sum(-m.delta) FILTER (WHERE m.kind IN ('consume', 'return')) AS quantity, sum(-m.delta) FILTER (WHERE m.kind IN ('waste', 'spoilage', 'count', 'add', 'remove')) AS lost, count(*) FILTER (WHERE m."unitCost" = 0 AND m.delta <> 0) AS uncosted
      FROM "StockMovement" m LEFT JOIN "Purchase" p ON p.id = m."purchaseId" LEFT JOIN "SupplierReturn" r ON r."movementId" = m.id, bounds WHERE m."createdAt" >= lo AND m."createdAt" < hi GROUP BY 1)
    SELECT i.id, i.name, i.unit, i."categoryId", c.name AS category, round(coalesce(f.value, 0) * 100)::float8 AS opening, round(coalesce(u.bought, 0) * 100)::float8 AS purchases, round(coalesce(l.value, 0) * 100)::float8 AS closing, round(coalesce(u.consumed, 0) * 100)::float8 AS consumed,
      round(coalesce(u.waste, 0) * 100)::float8 AS waste, round(coalesce(u.adjusted, 0) * 100)::float8 AS adjustments, round(coalesce(u.returned, 0) * 100)::float8 AS returned, round(coalesce(u.produced, 0) * 100)::float8 AS produced, coalesce(u.quantity, 0)::float8 AS quantity, coalesce(u.lost, 0)::float8 AS "lostQuantity",
      (l.cost * 100)::float8 AS price, (f.cost * 100)::float8 AS before, coalesce(u.uncosted, 0)::int AS uncosted
    FROM "Ingredient" i LEFT JOIN first f ON f.id = i.id LEFT JOIN last l ON l.id = i.id LEFT JOIN used u ON u.id = i.id LEFT JOIN "FinanceCategory" c ON c.id = i."categoryId" WHERE l.id IS NOT NULL ORDER BY u.consumed DESC NULLS LAST, i.name`
  const add = (key: "opening" | "purchases" | "closing" | "consumed" | "waste" | "adjustments" | "returned") => rows.reduce((sum, r) => sum + r[key], 0)
  const totals: CmvTotals = { opening: add("opening"), purchases: add("purchases"), returns: add("returned"), closing: add("closing"), consumed: add("consumed"), waste: add("waste"), adjustments: add("adjustments"), revaluation: 0, actual: 0 }
  totals.actual = totals.opening + totals.purchases - totals.returns - totals.closing
  totals.revaluation = totals.actual - totals.consumed - totals.waste - totals.adjustments
  const suppliers = await tx.$queryRaw<Slice[]>`WITH ${bounds(from, to)} SELECT s.id::text AS key, s.name, round(sum(m.delta * p.total / p.quantity) * 100)::float8 AS cents FROM "StockMovement" m JOIN "Purchase" p ON p.id = m."purchaseId" JOIN "Supplier" s ON s.id = p."supplierId", bounds
    WHERE m.kind = 'receipt' AND m."createdAt" >= lo AND m."createdAt" < hi GROUP BY s.id ORDER BY cents DESC`
  // Recorded cost of each order, shared among the recipe parts that asked for that ingredient.
  const parts = await tx.$queryRaw<{ station: string; change: string; cents: number }[]>`
    WITH ${bounds(from, to)}, used AS (SELECT m."orderId", m."ingredientId", sum(-m.delta * m."unitCost") AS cost FROM "StockMovement" m, bounds WHERE m.kind IN ('consume', 'return') AND m."createdAt" >= lo AND m."createdAt" < hi AND m."orderId" IS NOT NULL GROUP BY 1, 2),
    part AS (SELECT l."orderId", (p->>'ingredientId')::int AS id, coalesce(p->>'station', l.stations[1], '') AS station, CASE WHEN p->>'change' = 'extra' THEN 'add' ELSE coalesce(p->>'change', '') END AS change, (p->>'amount')::numeric * l.quantity AS amount
      FROM "OrderLine" l CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(l.parts) = 'array' THEN l.parts ELSE '[]'::jsonb END) p WHERE l."orderId" IN (SELECT "orderId" FROM used) AND p->>'ingredientId' IS NOT NULL AND coalesce(p->>'change', '') <> 'remove' AND (p->>'amount')::numeric > 0),
    whole AS (SELECT "orderId", id, sum(amount) AS amount FROM part GROUP BY 1, 2)
    SELECT p.station, p.change, round(sum(u.cost * p.amount / w.amount) * 100)::float8 AS cents FROM part p JOIN whole w USING ("orderId", id) JOIN used u ON u."orderId" = p."orderId" AND u."ingredientId" = p.id GROUP BY 1, 2`
  const nameOf = await stationNames(), sum = (key: (p: typeof parts[number]) => string) => [...parts.reduce((map, p) => map.set(key(p), (map.get(key(p)) ?? 0) + p.cents), new Map<string, number>())]
  const stations = sum(p => p.station).map(([key, cents]) => ({ key, name: key ? nameOf(key) : "Sem estação", cents })).sort((a, b) => b.cents - a.cents)
  const changes = sum(p => p.change).map(([key, cents]) => ({ key: key || "recipe", name: key ? "Adicionais pedidos" : "Receita e opções escolhidas", cents }))

  const { items } = await currentMenu(tx)
  const catalog = await tx.ingredient.findMany({ select: { id: true, key: true, name: true, unit: true, unitCost: true } })
  const priced = new Map(rows.map(r => [r.id, r]))
  const at = (key: "price" | "before"): StockItem[] => catalog.map(i => ({ id: i.id, key: i.key, name: i.name, unit: i.unit as Unit, version: 0, onHand: 0, reserved: 0, minimum: 0, unitCost: (priced.get(i.id)?.[key] ?? priced.get(i.id)?.price ?? i.unitCost.toNumber() * 100) / 100 }))
  const [now, before] = [at("price"), at("before")]
  const recipes = items.filter(i => i.availability !== "archived").flatMap(item => {
    try { const a = estimateCost(item, items, now), b = estimateCost(item, items, before); return [{ id: item.id, name: item.name, before: Math.round(b.cost * 100), now: Math.round(a.cost * 100), price: Math.round(a.price * 100), missing: a.missing.length > 0 }] } catch { return [] }
  }).filter(r => r.now !== r.before).sort((a, b) => b.now - b.before - (a.now - a.before))
  const prices = await tx.$queryRaw<CmvReport["prices"]>`WITH ${bounds(from, to)} SELECT p."ingredientId", to_char(m."createdAt" AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD') AS "on", (p.total / p.quantity * 100)::float8 AS price, s.name AS supplier FROM "StockMovement" m JOIN "Purchase" p ON p.id = m."purchaseId" JOIN "Supplier" s ON s.id = p."supplierId", bounds
    WHERE m.kind = 'receipt' AND m."createdAt" < hi AND m."createdAt" >= lo - interval '365 days' ORDER BY m.id`
  const { totals: result, gaps, rows: lines } = await statement(from, to, access, null, tx)
  const direct = lines.find(l => l.key === "cmv")?.children?.filter(c => c.link?.view === "bills").reduce((total, c) => total - c.cents, 0) ?? 0
  return { from, to, totals, revenue: result.net, directCost: direct, suppliers, stations, changes, recipes, prices, gaps,
    ingredients: rows.map(({ returned: _r, category, ...r }) => ({ ...r, category: category ?? "Sem categoria" })) }
}
export { Prisma }
