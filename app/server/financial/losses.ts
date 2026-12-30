import type { LossReport, LossSlice } from "../../src/financial/reports.ts"
import { movementLabels } from "../../src/stock.ts"
import { stationNames } from "../stations.ts"
import type { Tx } from "./common.ts"
import { bounds } from "./result.ts"

type Row = { id: number; name: string; unit: string; kind: "waste" | "spoilage" | "count" | "add" | "remove"; reason: string; station: string | null; now: boolean; cost: number; quantity: number; count: number }

/**
 * Ingredients recorded as lost, at the average cost of that moment, as the CMV counts them. Consumption by orders and what a batch
 * takes never enter. A loss belongs to an ingredient, never to a product: nobody records which one it was for.
 */
export async function lossReport(tx: Tx, from: string, to: string, before: { from: string; to: string }): Promise<LossReport> {
  const nameOf = await stationNames(tx), rows = await tx.$queryRaw<Row[]>`
    WITH ${bounds(from, to)}, old AS (SELECT ${before.from}::date::timestamp AT TIME ZONE 'America/Sao_Paulo' AS since, (${before.to}::date + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo' AS until)
    SELECT i.id, i.name, i.unit, m.kind, btrim(m.reason) AS reason, d.station, m."createdAt" >= lo AS now, sum(-m.delta * m."unitCost" * 100)::float8 AS cost, sum(-m.delta)::float8 AS quantity, count(*)::int AS count
    FROM "StockMovement" m JOIN "Ingredient" i ON i.id = m."ingredientId" LEFT JOIN "Device" d ON d.id = m."deviceId", bounds, old
    WHERE m.kind IN ('waste', 'spoilage', 'count', 'add', 'remove') AND m.delta <> 0 AND (m."createdAt" >= lo AND m."createdAt" < hi OR m."createdAt" >= since AND m."createdAt" < until) GROUP BY 1, 2, 3, 4, 5, 6, 7`
  const [extra] = await tx.$queryRaw<{ consumed: number; uncosted: number }[]>`WITH ${bounds(from, to)} SELECT round(coalesce(sum(-m.delta * m."unitCost") FILTER (WHERE m.kind IN ('consume', 'return')), 0) * 100)::float8 AS consumed,
    count(*) FILTER (WHERE m.kind IN ('waste', 'spoilage') AND m."unitCost" = 0)::int AS uncosted FROM "StockMovement" m, bounds WHERE m."createdAt" >= lo AND m."createdAt" < hi`
  const largest = await tx.$queryRaw<LossReport["largest"]>`WITH ${bounds(from, to)} SELECT m.id, to_char(m."createdAt" AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD') AS "on", i.name, i.unit, (-m.delta)::float8 AS quantity, m.reason, round(-m.delta * m."unitCost" * 100)::float8 AS cents
    FROM "StockMovement" m JOIN "Ingredient" i ON i.id = m."ingredientId", bounds WHERE m.kind IN ('waste', 'spoilage') AND m."unitCost" > 0 AND m."createdAt" >= lo AND m."createdAt" < hi ORDER BY m.delta * m."unitCost", m.id LIMIT 10`
  /** Rounded once for each ingredient, as in the CMV, and the other cuts share that total. */
  const cut = <T extends object>(list: Row[], key: (row: Row) => string, name: (row: Row) => string, more: (rows: Row[]) => T): (LossSlice & T)[] => {
    const groups = new Map<string, Row[]>()
    for (const row of list) groups.set(key(row), [...groups.get(key(row)) ?? [], row])
    return [...groups].map(([id, own]) => { const now = own.filter(r => r.now), sum = (part: Row[]) => Math.round(part.reduce((total, r) => total + r.cost, 0)); return { key: id, name: name(own[0]), cents: sum(now), previous: sum(own.filter(r => !r.now)), count: now.reduce((total, r) => total + r.count, 0), ...more(now) } })
  }
  const amounts = (own: Row[]) => ({ quantity: Math.round(own.reduce((sum, r) => sum + r.quantity, 0) * 1000) / 1000 }), none = () => ({})
  const lost = rows.filter(r => r.kind === "waste" || r.kind === "spoilage"), other = rows.filter(r => r.kind !== "waste" && r.kind !== "spoilage"), unitOf = new Map(rows.map(r => [String(r.id), r.unit]))
  const listed = (list: Row[]) => cut(list, r => String(r.id), r => r.name, amounts).map(r => ({ ...r, unit: unitOf.get(r.key)! }))
  const ingredients = listed(lost), differences = listed(other).filter(r => r.count), add = (list: LossSlice[], key: "cents" | "previous" | "count") => list.reduce((sum, r) => sum + r[key], 0), size = (a: LossSlice, b: LossSlice) => b.cents - a.cents || b.previous - a.previous || a.name.localeCompare(b.name, "pt-BR")
  return { from, to, before, consumed: extra.consumed, uncosted: extra.uncosted, total: { key: "", name: "Total", cents: add(ingredients, "cents"), previous: add(ingredients, "previous"), count: add(ingredients, "count") }, ingredients: ingredients.sort(size),
    reasons: cut(lost, r => (r.reason || movementLabels[r.kind]).toLocaleLowerCase("pt-BR"), r => r.reason || movementLabels[r.kind], none).sort(size), screens: cut(lost, r => r.station ?? "", r => r.station ? nameOf(r.station) : "Estoque e telas gerais", none).sort(size),
    largest, differences: differences.sort((a, b) => Math.abs(b.cents) - Math.abs(a.cents)), missing: differences.reduce((sum, r) => sum + Math.max(0, r.cents), 0), found: differences.reduce((sum, r) => sum + Math.max(0, -r.cents), 0) }
}
