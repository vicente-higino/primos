import { Prisma } from "../../generated/prisma/client.ts"
import { lifeGroups, type LifeCount } from "../../src/crm/groups.ts"
import { secondReport, secondRules, type FirstPurchase, type SecondReport } from "../../src/crm/second.ts"
import { bandOf, valueBands, type ValueBand, type ValueReport, type ValueRow, type ValueSum } from "../../src/crm/value.ts"
import type { Access } from "../../src/permissions.ts"
import { sourceLabels } from "../../src/ticketLabels.ts"
import { db } from "../db.ts"
import { currentMenu } from "../menu.ts"
import { buys, config, inSnapshot, today, type Tx } from "./common.ts"
import { countMembers } from "./segments.ts"

/** How many customers are at each moment now, by the rules in groups.ts. Someone may be in several. */
export async function lifeCounts(tx: Tx | typeof db): Promise<LifeCount[]> {
  const groups = lifeGroups(await config(tx)), counts = await countMembers(tx, groups.map(g => g.rules))
  return groups.map(({ key, label, why }, i) => ({ key, label, why, customers: counts[i] }))
}

export const second = (from: string, to: string): Promise<SecondReport> => inSnapshot(async tx => {
  const day = today(), { items } = await currentMenu(tx), names = new Map(items.map(i => [i.id, i.name]))
  const rows = await tx.$queryRaw<(FirstPurchase & { lines: { id: string; name: string }[] | null })[]>`WITH ${buys(null)}, firsts AS (SELECT DISTINCT ON (customer) customer, id, day, source FROM buys ORDER BY customer, at, id),
      mine AS (SELECT * FROM firsts WHERE day BETWEEN ${from}::date AND ${to}::date), again AS (SELECT m.customer, min(b.day) AS day FROM mine m JOIN buys b ON b.customer = m.customer AND b.day > m.day GROUP BY 1),
      began AS (SELECT min(day) AS day FROM (SELECT ("createdAt" AT TIME ZONE 'America/Sao_Paulo')::date AS day FROM "Order" ORDER BY "createdAt" LIMIT 1) o)
    SELECT m.customer, (${day}::date - m.day)::int AS age, (a.day - m.day)::int AS after, m.source, c."registeredAt" IS NULL OR m.day < began.day + ${secondRules.startDays}::int OR EXISTS (SELECT FROM "WalletEntry" w WHERE w."customerId" = m.customer AND w.kind = 'opening') AS unsure,
      (SELECT jsonb_agg(jsonb_build_object('id', l."productId", 'name', l.name)) FROM "OrderLine" l WHERE l."orderId" = m.id AND l."productId" IS NOT NULL) AS lines
    FROM mine m JOIN "Customer" c ON c.id = m.customer LEFT JOIN again a ON a.customer = m.customer CROSS JOIN began`
  // A product that left the menu keeps the name it was sold with.
  for (const row of rows) for (const line of row.lines ?? []) if (!names.has(line.id)) names.set(line.id, line.name)
  return secondReport(rows.map(({ lines, ...row }) => ({ ...row, products: (lines ?? []).map(l => l.id) })), { from, to }, id => names.get(id), source => sourceLabels[source])
})

const page = 50
type Read = ValueRow & { known: number }
/** What each customer left in the period, by how much and how often. Contribution only for whoever sees results, and names for whoever opens customers. */
export const customerValue = (from: string, to: string, band: ValueBand | null, offset: number, access: Access): Promise<ValueReport> => inSnapshot(async tx => {
  const { rfm: limits } = await config(tx), day = today(), money = access["finance.results"]
  // A missing cost or fee is not zero: those orders leave the contribution and are counted beside it.
  const costs = money ? Prisma.sql`, used AS (SELECT "orderId", sum(-delta * "unitCost") AS cost, bool_or("unitCost" = 0) AS uncosted FROM "StockMovement" WHERE kind IN ('consume', 'return') AND delta <> 0 AND "orderId" IN (SELECT id FROM mine) GROUP BY 1),
      fees AS (SELECT p."orderId", sum(coalesce(p.fee, 0) - coalesce(c.back, 0)) AS fee, bool_or(p.fee IS NULL AND p.category NOT IN ('cash', 'customerCredit')) AS unknown FROM "Payment" p LEFT JOIN (SELECT "paymentId", sum("feeRefund") AS back FROM "OrderCorrection" WHERE "paymentId" IS NOT NULL GROUP BY 1) c ON c."paymentId" = p.id WHERE p."reversedAt" IS NULL AND p."orderId" IN (SELECT id FROM mine) GROUP BY 1),
      priced AS (SELECT m.id, u.cost IS NULL OR u.uncosted OR coalesce(f.unknown, false) OR coalesce(d.state = 'delivered' AND d."courierPay" IS NULL, false) AS incomplete, m.net - round((coalesce(u.cost, 0) + coalesce(f.fee, 0) + CASE WHEN d.state = 'delivered' THEN coalesce(d."courierPay", 0) ELSE 0 END) * 100) AS rest FROM mine m LEFT JOIN used u ON u."orderId" = m.id LEFT JOIN fees f ON f."orderId" = m.id LEFT JOIN "Delivery" d ON d."orderId" = m.id)`
    : Prisma.sql`, priced AS (SELECT id, true AS incomplete, 0 AS rest FROM mine WHERE false)`
  const all = await tx.$queryRaw<Read[]>`WITH ${buys(null)}, mine AS (SELECT * FROM buys WHERE day BETWEEN ${from}::date AND ${to}::date) ${costs},
      sums AS (SELECT m.customer, count(*)::int AS orders, sum(m.net)::float8 AS net, round(sum(m.discount + m."feeDiscount") * 100)::float8 AS off, count(*) FILTER (WHERE p.incomplete)::int AS incomplete, count(*) FILTER (WHERE NOT p.incomplete)::int AS known, coalesce(sum(p.rest) FILTER (WHERE NOT p.incomplete), 0)::float8 AS rest FROM mine m LEFT JOIN priced p ON p.id = m.id GROUP BY 1),
      life AS (SELECT customer, min(day) AS first, max(day) AS last, count(DISTINCT day) AS days, coalesce(sum(net) FILTER (WHERE day > ${day}::date - 30), 0)::float8 AS l30, coalesce(sum(net) FILTER (WHERE day > ${day}::date - 90), 0)::float8 AS l90, coalesce(sum(net) FILTER (WHERE day > ${day}::date - 365), 0)::float8 AS l365 FROM buys GROUP BY 1)
    SELECT c.id, c.name, s.orders, s.net AS "netCents", s.off AS "discountCents", s.incomplete, s.known, s.rest AS "contributionCents", CASE WHEN l.days >= 3 THEN round((l.last - l.first)::numeric / (l.days - 1))::int END AS "daysBetween",
      to_char(l.first, 'YYYY-MM-DD') AS "firstOn", to_char(l.last, 'YYYY-MM-DD') AS "lastOn", (l.last - l.first)::int AS "relationDays", l.l30 AS last30, l.l90 AS last90, l.l365 AS last365
    FROM sums s JOIN life l USING (customer) JOIN "Customer" c ON c.id = s.customer ORDER BY s.net DESC, c.id`
  const rows = all.map(r => ({ ...r, band: bandOf(r.orders, r.netCents, limits) }))
  const sum = (list: typeof rows): ValueSum => ({ customers: list.length, orders: list.reduce((n, r) => n + r.orders, 0), netCents: list.reduce((n, r) => n + r.netCents, 0), contributionCents: money && list.some(r => r.known) ? list.reduce((n, r) => n + (r.contributionCents ?? 0), 0) : null, incomplete: list.reduce((n, r) => n + r.incomplete, 0) })
  const shown = band ? rows.filter(r => r.band === band) : rows
  return { from, to, limits: { often: limits.often, spentCents: limits.spentCents }, total: sum(rows), bands: valueBands.map(b => ({ band: b, ...sum(rows.filter(r => r.band === b)) })).filter(b => b.customers), band, more: shown.length > offset + page,
    rows: access["customers.view"] ? shown.slice(offset, offset + page).map(({ known, contributionCents, ...r }) => ({ ...r, contributionCents: money && known ? contributionCents : null })) : null }
})
