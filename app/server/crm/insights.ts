import { Prisma } from "../../generated/prisma/client.ts"
import type { Counted } from "../../src/crm/model.ts"
import { lifeGroups, type GroupKey } from "../../src/crm/groups.ts"
import { rfmGroup, rfmGroups, type Cohort, type Insights, type OfferResult, type Overview, type Results, type RfmGroup, type RfmReport, type Totals } from "../../src/crm/reports.ts"
import type { Access } from "../../src/permissions.ts"
import { db } from "../db.ts"
import { buys, config, inSnapshot, liveOffers, plusDays, today, type Tx } from "./common.ts"
import { ideas } from "./baskets.ts"
import { countMembers, segmentMembers } from "./segments.ts"

const rate = (part: number, whole: number, least = 5) => whole >= least ? part / whole : null

async function totals(tx: Tx, from: string, to: string): Promise<Totals> {
  const { activeDays, recoveredDays } = await config(tx)
  const [r] = await tx.$queryRaw<{ identified: number; fresh: number; back: number; active: number; inactive: number; recovered: number; orders: number; net: number; newnet: number; gap: number | null; middle: number | null; gaps: number; buyers: number; repeaters: number; seconds: number; firsts: number; before: number; kept: number; top: number; participants: number; aorders: number; anet: number }[]>`
    WITH ${buys(null)}, span AS (SELECT ${from}::date AS lo, ${to}::date AS hi, ${to}::date - ${from}::date + 1 AS days),
      firsts AS (SELECT customer, min(day) AS first, max(day) FILTER (WHERE day <= ${to}::date) AS last FROM buys GROUP BY 1),
      steps AS (SELECT customer, day, net, lag(day) OVER w AS prev, row_number() OVER w AS n FROM buys WINDOW w AS (PARTITION BY customer ORDER BY at, id)),
      mine AS (SELECT s.customer, count(*) AS orders, sum(s.net) AS net, bool_or(s.day - s.prev >= ${recoveredDays}) AS recovered FROM steps s, span WHERE s.day BETWEEN lo AND hi GROUP BY 1),
      seconds AS (SELECT customer, min(day) FILTER (WHERE n = 2) AS second FROM steps GROUP BY 1),
      earlier AS (SELECT DISTINCT b.customer FROM buys b, span WHERE b.day BETWEEN lo - days AND lo - 1),
      anonymous AS (SELECT count(*)::int AS orders, coalesce(round(sum(m.net) * 100), 0)::float8 AS net FROM "Order" o JOIN (SELECT p."orderId", sum(p.amount - coalesce((SELECT sum(c.refund) FROM "OrderCorrection" c WHERE c."paymentId" = p.id), 0)) AS net FROM "Payment" p WHERE p."reversedAt" IS NULL AND p."orderId" IS NOT NULL GROUP BY 1) m ON m."orderId" = o.id, span
        WHERE o."customerId" IS NULL AND o.status = 'completed' AND o."canceledAt" IS NULL AND (o."createdAt" AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN lo AND hi),
      ranked AS (SELECT net, row_number() OVER (ORDER BY net DESC) AS place, count(*) OVER () AS n FROM mine)
    SELECT (SELECT count(*)::int FROM "Customer" WHERE "mergedIntoId" IS NULL AND "anonymizedAt" IS NULL AND ("registeredAt" IS NULL OR ("registeredAt" AT TIME ZONE 'America/Sao_Paulo')::date <= ${to}::date)) AS identified,
      (SELECT count(*)::int FROM firsts, span WHERE first BETWEEN lo AND hi) AS fresh, (SELECT count(*)::int FROM mine JOIN firsts USING (customer), span WHERE first < lo) AS back,
      (SELECT count(*)::int FROM firsts WHERE last > ${to}::date - ${activeDays}::int) AS active, (SELECT count(*)::int FROM firsts WHERE last <= ${to}::date - ${activeDays}::int) AS inactive, (SELECT count(*)::int FROM mine WHERE recovered) AS recovered,
      (SELECT coalesce(sum(orders), 0)::int FROM mine) AS orders, (SELECT coalesce(sum(net), 0)::float8 FROM mine) AS net, (SELECT coalesce(sum(m.net), 0)::float8 FROM mine m JOIN firsts USING (customer), span WHERE first BETWEEN lo AND hi) AS newnet,
      (SELECT avg(day - prev)::float8 FROM steps, span WHERE day BETWEEN lo AND hi AND day > prev) AS gap, (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY day - prev)::float8 FROM steps, span WHERE day BETWEEN lo AND hi AND day > prev) AS middle, (SELECT count(*)::int FROM steps, span WHERE day BETWEEN lo AND hi AND day > prev) AS gaps, (SELECT count(*)::int FROM mine) AS buyers, (SELECT count(*)::int FROM mine WHERE orders > 1) AS repeaters,
      (SELECT count(*)::int FROM firsts, span WHERE first BETWEEN lo AND hi) AS firsts, (SELECT count(*)::int FROM firsts JOIN seconds USING (customer), span WHERE first BETWEEN lo AND hi AND second <= ${today()}::date) AS seconds,
      (SELECT count(*)::int FROM earlier) AS before, (SELECT count(*)::int FROM earlier JOIN mine USING (customer)) AS kept, (SELECT coalesce(sum(net), 0)::float8 FROM ranked WHERE place <= greatest(1, ceil(n * 0.1))) AS top,
      (SELECT count(DISTINCT m.customer)::int FROM mine m WHERE EXISTS (SELECT FROM "WalletEntry" w JOIN "Order" o ON o.id = w."orderId", span WHERE w."customerId" = m.customer AND (o."createdAt" AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN lo AND hi)) AS participants, a.orders AS aorders, a.net AS anet FROM anonymous a`
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1
  return { identified: r.identified, newCustomers: r.fresh, returning: r.back, active: r.active, inactive: r.inactive, recovered: r.recovered, orders: r.orders, netCents: r.net, ticketCents: r.orders ? Math.round(r.net / r.orders) : null, frequency: r.buyers ? r.orders / r.buyers : null, daysBetween: r.gap === null ? null : Math.round(r.gap), medianDays: r.middle === null || r.gaps < 5 ? null : Math.round(r.middle), monthlyCents: r.buyers && days >= 28 ? Math.round(r.net / r.buyers / days * 30) : null, backAgain: r.seconds,
    newCents: r.newnet, returningCents: r.net - r.newnet, anonymousOrders: r.aorders, anonymousCents: r.anet, repeatRate: rate(r.repeaters, r.buyers), secondRate: rate(r.seconds, r.firsts), retention: rate(r.kept, r.before), topShare: r.net > 0 ? rate(r.top, r.net, 0) : null, participation: rate(r.participants, r.buyers) }
}
async function cohorts(tx: Tx): Promise<Cohort[]> {
  const now = today(), month = now.slice(0, 7), start = new Date(Date.UTC(Number(now.slice(0, 4)), Number(now.slice(5, 7)) - 12, 1)).toISOString().slice(0, 10)
  const rows = await tx.$queryRaw<{ first: string; step: number; customers: number }[]>`WITH ${buys(null)}, f AS (SELECT customer, date_trunc('month', min(day)::timestamp) AS first FROM buys GROUP BY 1)
    SELECT to_char(f.first, 'YYYY-MM') AS first, ((extract(year FROM b.day) - extract(year FROM f.first)) * 12 + extract(month FROM b.day) - extract(month FROM f.first))::int AS step, count(DISTINCT b.customer)::int AS customers
    FROM f JOIN buys b USING (customer) WHERE f.first >= ${start}::date GROUP BY 1, 2 ORDER BY 1, 2`
  const months = [...new Set(rows.map(r => r.first))], index = (m: string) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7))
  return months.map(m => {
    const size = rows.find(r => r.first === m && r.step === 0)?.customers ?? 0, last = index(month) - index(m)
    // The current month is still going, for the cohort itself too.
    return { month: m, customers: size, months: Array.from({ length: last }, (_, i) => i + 1 === last ? null : size ? (rows.find(r => r.first === m && r.step === i + 1)?.customers ?? 0) / size : null) }
  })
}
export const insights = (from: string, to: string, compare: { from: string; to: string } | null): Promise<Insights> => inSnapshot(async tx => {
  const span = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1, step = span > 200 ? "month" : span > 45 ? "week" : "day"
  const series = await tx.$queryRaw<Insights["series"]>`WITH ${buys(null)}, f AS (SELECT customer, min(day) AS first FROM buys GROUP BY 1)
    SELECT to_char(date_trunc(${step}, b.day::timestamp), 'YYYY-MM-DD') AS day, count(DISTINCT b.customer) FILTER (WHERE f.first BETWEEN ${from}::date AND ${to}::date AND b.day = f.first)::int AS "newCustomers", count(DISTINCT b.customer) FILTER (WHERE b.day > f.first)::int AS returning, sum(b.net)::float8 AS "netCents"
    FROM buys b JOIN f USING (customer) WHERE b.day BETWEEN ${from}::date AND ${to}::date GROUP BY 1 ORDER BY 1`
  const origins = await tx.$queryRaw<Counted[]>`WITH ${buys(null)}, f AS (SELECT customer, min(day) AS first FROM buys GROUP BY 1) SELECT coalesce(c.origin, 'Não informado') AS name, count(*)::int AS count FROM f JOIN "Customer" c ON c.id = f.customer WHERE f.first BETWEEN ${from}::date AND ${to}::date GROUP BY 1 ORDER BY 2 DESC, 1`
  const segments: Insights["segments"] = []
  for (const s of await tx.segment.findMany({ where: { archivedAt: null }, orderBy: { nameKey: "asc" }, take: 20 })) {
    const ids = await segmentMembers(tx, s.id), [row] = await tx.$queryRaw<{ net: number }[]>`WITH ${buys(null)} SELECT coalesce(sum(net), 0)::float8 AS net FROM buys WHERE customer = ANY(${ids}) AND day BETWEEN ${from}::date AND ${to}::date`
    segments.push({ id: s.id, name: s.name, customers: ids.length, netCents: row.net })
  }
  const [year] = await tx.$queryRaw<{ customers: number; cents: number }[]>`WITH ${buys(null)}, f AS (SELECT customer, min(day) AS first FROM buys GROUP BY 1 HAVING min(day) <= ${today()}::date - 365)
    SELECT (SELECT count(*)::int FROM f) AS customers, coalesce(sum(b.net), 0)::float8 AS cents FROM f JOIN buys b USING (customer) WHERE b.day < f.first + 365`
  const sum = async (where: Prisma.WalletEntryWhereInput) => (await tx.walletEntry.aggregate({ where: { createdAt: { gte: new Date(from + "T00:00:00-03:00"), lt: new Date(plusDays(to, 1) + "T00:00:00-03:00") }, ...where }, _sum: { amount: true } }))._sum.amount ?? 0
  const gained = { kind: { notIn: ["redeem", "restore", "expire", "transfer"] } }, spent = { kind: { in: ["redeem", "restore"] } }
  return { from, to, current: await totals(tx, from, to), previous: compare ? await totals(tx, compare.from, compare.to) : null, series, cohorts: await cohorts(tx), origins, segments: segments.sort((a, b) => b.netCents - a.netCents), yearValue: year.customers >= 20 ? { customers: year.customers, cents: Math.round(year.cents / year.customers) } : null,
    loyalty: { enrolled: await tx.customer.count({ where: { enrolledAt: { not: null }, mergedIntoId: null } }), points: await sum({ currency: "points", ...gained }), pointsUsed: -await sum({ currency: "points", ...spent }), rewards: await tx.benefitUse.count({ where: { kind: "reward", state: "used", usedAt: { gte: new Date(from + "T00:00:00-03:00"), lt: new Date(plusDays(to, 1) + "T00:00:00-03:00") } } }),
      cashbackEarned: await sum({ currency: "cashback", ...gained }), cashbackUsed: -await sum({ currency: "cashback", ...spent }), cashbackOpen: (await promise(tx)).cashbackCents } }
})

export const rfm = (): Promise<RfmReport> => inSnapshot(async tx => {
  const { rfm: limits } = await config(tx), day = today()
  const rows = await tx.$queryRaw<{ id: number; name: string; recency: number; frequency: number; monetary: number; first: number }[]>`WITH ${buys(null)}, s AS (SELECT customer, max(day) AS last, min(day) AS first, count(*) FILTER (WHERE day > ${day}::date - ${limits.days}::int)::int AS frequency, coalesce(sum(net) FILTER (WHERE day > ${day}::date - ${limits.days}::int), 0)::float8 AS monetary FROM buys GROUP BY 1)
    SELECT c.id, c.name, (${day}::date - s.last)::int AS recency, s.frequency, s.monetary, (${day}::date - s.first)::int AS first FROM s JOIN "Customer" c ON c.id = s.customer WHERE c."anonymizedAt" IS NULL ORDER BY s.monetary DESC, c.id`
  const all = rows.map(r => ({ ...r, ...rfmGroup(r, limits) }))
  return { limits, customers: all.length, enough: all.length >= limits.minimum, rows: all.length >= limits.minimum ? all.slice(0, 500).map(({ first: _f, ...r }) => r) : [],
    groups: all.length < limits.minimum ? [] : (Object.keys(rfmGroups) as RfmGroup[]).map(group => { const mine = all.filter(r => r.group === group); return { group, customers: mine.length, netCents: mine.reduce((sum, r) => sum + r.monetary, 0) } }) }
})

/** Cashback and points customers may still use. A promise, not an expense. */
export async function promise(tx: Tx | typeof db) {
  const [row] = await tx.$queryRaw<{ cashback: number; pending: number; points: number }[]>`WITH lots AS (SELECT e.currency, e.amount - coalesce(s.taken, 0) AS rest, e."availableAt" > ${new Date()} AS pending FROM "WalletEntry" e LEFT JOIN (SELECT "lotId", sum(amount) AS taken FROM "WalletSplit" GROUP BY 1) s ON s."lotId" = e.id WHERE e.amount > 0 AND (e."expiresOn" IS NULL OR e."expiresOn" >= ${today()}::date))
    SELECT coalesce(sum(rest) FILTER (WHERE currency = 'cashback' AND NOT pending), 0)::float8 AS cashback, coalesce(sum(rest) FILTER (WHERE currency = 'cashback' AND pending), 0)::float8 AS pending, coalesce(sum(rest) FILTER (WHERE currency = 'points'), 0)::float8 AS points FROM lots`
  return { cashbackCents: row.cashback, pendingCents: row.pending, points: row.points }
}

type Costs = "ingredientsCents" | "feesCents" | "couriersCents" | "freeCostCents"
export type ResultsBy = "offer" | "campaign" | "coupon"
/** Orders settled in the period that used each offer. Revenue here is associated with the offer, not caused by it. */
export const results = (from: string, to: string, by: ResultsBy, compare: { from: string; to: string } | null, access: Access): Promise<Results> => inSnapshot(async tx => {
  const range = (column: Prisma.Sql, a = from, b = to) => Prisma.sql`${column} >= ${a}::date::timestamp AT TIME ZONE 'America/Sao_Paulo' AND ${column} < (${b}::date + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo'`
  const key = { offer: Prisma.sql`u.kind || ':' || coalesce(u."offerId"::text, '')`, campaign: Prisma.sql`coalesce(u."campaignId"::text, '')`, coupon: Prisma.sql`coalesce(nullif(k.batch, ''), k.code, '')` }[by]
  const name = { offer: Prisma.sql`max(coalesce(f.name, u.name))`, campaign: Prisma.sql`max(g.name)`, coupon: Prisma.sql`max(coalesce(nullif(k.batch, ''), k.code))` }[by]
  const keep = { offer: Prisma.sql`true`, campaign: Prisma.sql`u."campaignId" IS NOT NULL`, coupon: Prisma.sql`u."couponId" IS NOT NULL` }[by]
  // One row per order and key first, so an order with two benefits is never counted twice in the same line.
  const costs = Prisma.sql`money AS (SELECT p."orderId", sum(p.amount - coalesce(c.refund, 0)) AS net, sum(coalesce(p.fee, 0) - coalesce(c.back, 0)) AS fee FROM "Payment" p LEFT JOIN (SELECT "paymentId", sum(refund) AS refund, sum("feeRefund") AS back FROM "OrderCorrection" WHERE "paymentId" IS NOT NULL GROUP BY 1) c ON c."paymentId" = p.id WHERE p."reversedAt" IS NULL AND p."orderId" IS NOT NULL GROUP BY 1),
    stock AS (SELECT "orderId", sum(-delta * "unitCost") AS cost, bool_or("unitCost" = 0) AS uncosted FROM "StockMovement" WHERE kind IN ('consume', 'return') AND delta <> 0 AND "orderId" IS NOT NULL GROUP BY 1)`
  const now = new Date()
  const rows = await tx.$queryRaw<(Omit<OfferResult, "contributionCents" | "margin" | "ticketCents" | "repeat" | "after" | Costs> & Record<Costs, number> & { m7: number; r7: number; m14: number; r14: number; returned: number; matured: number; nextDays: number | null; plain: number; onlyWithDiscount: number })[]>`
    WITH ${buys(null)}, purchases AS MATERIALIZED (SELECT * FROM buys), ${costs}, f1 AS (SELECT customer, min(at) AS first FROM purchases GROUP BY 1),
      uses AS (SELECT ${key} AS key, ${name} AS name, max(u.kind) AS kind, u."orderId", sum(u."itemCents" + CASE WHEN u.kind = 'cashback' THEN -u."itemCents" ELSE 0 END) AS items, sum(u."feeCents") AS fee, sum(CASE WHEN u.kind = 'cashback' THEN u."itemCents" ELSE 0 END) AS cashback, sum(u.points) AS points,
          max(CASE WHEN jsonb_typeof(v.definition->'limits'->'budget') = 'number' THEN (v.definition->'limits'->>'budget')::int END) AS budget, max(g.budget) AS campaign
        FROM "BenefitUse" u LEFT JOIN "Offer" f ON f.id = u."offerId" LEFT JOIN "OfferVersion" v ON v."offerId" = u."offerId" AND v.version = u."offerVersion" LEFT JOIN "Campaign" g ON g.id = u."campaignId" LEFT JOIN "Coupon" k ON k.id = u."couponId" WHERE u.state = 'used' AND ${range(Prisma.sql`u."usedAt"`)} AND ${keep} GROUP BY 1, u."orderId"),
      orders AS (SELECT u.*, o."createdAt" AS at, coalesce(c."mergedIntoId", c.id) AS customer, round((o.total + o.discount + o.cashback + o."feeDiscount" - coalesce(d.fee, 0) - o."feeDiscount") * 100) AS gross, round(coalesce(m.net, 0) * 100) AS net, round(coalesce(m.fee, 0) * 100) AS processing, round(coalesce(s.cost, 0) * 100) AS cost, s.cost IS NULL OR s.uncosted AS missing,
          CASE WHEN d.state = 'delivered' THEN round(coalesce(d."courierPay", 0) * 100) ELSE 0 END AS courier,
          -- The share of the ingredients that the discount of this offer covers.
          CASE WHEN o.total + o.discount + o.cashback - coalesce(d.fee, 0) > 0 THEN round(coalesce(s.cost, 0) * u.items / (o.total + o.discount + o.cashback - coalesce(d.fee, 0))) ELSE 0 END AS free
        FROM uses u JOIN "Order" o ON o.id = u."orderId" LEFT JOIN "Customer" c ON c.id = o."customerId" LEFT JOIN "Delivery" d ON d."orderId" = o.id LEFT JOIN money m ON m."orderId" = o.id LEFT JOIN stock s ON s."orderId" = o.id),
      given AS (SELECT o.key, sum(w.amount) FILTER (WHERE w.currency = 'points') AS points, sum(w.amount) FILTER (WHERE w.currency = 'cashback') AS cashback FROM orders o JOIN "WalletEntry" w ON w."orderId" = o."orderId" AND w.kind IN ('earn', 'reversal') GROUP BY 1),
      people AS (SELECT key, customer, min(at) AS at FROM orders WHERE customer IS NOT NULL GROUP BY 1, 2),
      next AS (SELECT p.key, p.customer, p.at, n.at AS again, n.plain FROM people p LEFT JOIN LATERAL (SELECT b.at, b.discount + b."feeDiscount" + b.cashback = 0 AS plain FROM purchases b WHERE b.customer = p.customer AND b.at > p.at ORDER BY b.at LIMIT 1) n ON true),
      back AS (SELECT key, ${Prisma.join(([7, 14, 30] as const).map(d => { const old = Prisma.sql`at < ${now}::timestamptz - ${d}::int * interval '1 day'`, soon = Prisma.sql`again < at + ${d}::int * interval '1 day'`; return Prisma.sql`count(*) FILTER (WHERE ${old})::int AS ${Prisma.raw("m" + d)}, count(*) FILTER (WHERE ${old} AND ${soon})::int AS ${Prisma.raw("r" + d)}` }))},
          avg(extract(epoch FROM again - at) / 86400) FILTER (WHERE at < ${now}::timestamptz - interval '30 days' AND again < at + interval '30 days')::float8 AS "nextDays", count(*) FILTER (WHERE at < ${now}::timestamptz - interval '30 days' AND again < at + interval '30 days' AND plain)::int AS plain FROM next GROUP BY 1),
      habit AS (SELECT p.key, count(*)::int AS n FROM people p JOIN (SELECT customer FROM purchases WHERE day <= ${to}::date GROUP BY 1 HAVING count(*) >= 3 AND bool_and(discount + "feeDiscount" + cashback > 0)) x USING (customer) GROUP BY 1)
    SELECT o.key, max(o.name) AS name, max(o.kind) AS kind, count(*)::int AS orders, count(DISTINCT o.customer)::int AS customers, count(DISTINCT o.customer) FILTER (WHERE f1.first = o.at)::int AS "newCustomers", sum(o.gross)::float8 AS "grossCents", sum(o.items)::float8 AS "discountCents", sum(o.fee)::float8 AS "deliveryCents", sum(o.net)::float8 AS "netCents",
      sum(o.cost)::float8 AS "ingredientsCents", sum(o.processing)::float8 AS "feesCents", sum(o.courier)::float8 AS "couriersCents", sum(o.free)::float8 AS "freeCostCents", sum(o.points)::float8 AS "pointsUsed", coalesce(max(given.points), 0)::float8 AS "pointsGiven", coalesce(max(given.cashback), 0)::float8 AS "cashbackGiven", sum(o.cashback)::float8 AS "cashbackUsed",
      coalesce(max(back.m7), 0)::int AS m7, coalesce(max(back.r7), 0)::int AS r7, coalesce(max(back.m14), 0)::int AS m14, coalesce(max(back.r14), 0)::int AS r14, coalesce(max(back.m30), 0)::int AS matured, coalesce(max(back.r30), 0)::int AS returned, max(back."nextDays") AS "nextDays", coalesce(max(back.plain), 0)::int AS plain, coalesce(max(habit.n), 0)::int AS "onlyWithDiscount", max(${by === "campaign" ? Prisma.sql`o.campaign` : Prisma.sql`o.budget`})::float8 AS "budgetCents", count(*) FILTER (WHERE o.missing)::int AS "missingCosts"
    FROM orders o LEFT JOIN given USING (key) LEFT JOIN back USING (key) LEFT JOIN habit USING (key) LEFT JOIN f1 ON f1.customer = o.customer GROUP BY o.key ORDER BY sum(o.net) DESC`
  // Only campaigns have an audience, and a rule is read as it is today.
  const audiences = new Map<string, number>()
  if (by === "campaign") for (const g of await tx.campaign.findMany({ where: { id: { in: rows.map(r => Number(r.key)) }, segmentId: { not: null } }, select: { id: true, segmentId: true } })) audiences.set(String(g.id), (await segmentMembers(tx, g.segmentId!)).length)
  const costsShown = access["finance.results"] || access["finance.costs"]
  const sum = (a: string, b: string) => tx.$queryRaw<{ orders: number; items: number; fee: number; cashback: number; net: number; costs: number; missing: number }[]>`WITH ${costs}, o AS (SELECT u."orderId", sum(CASE WHEN u.kind = 'cashback' THEN 0 ELSE u."itemCents" END) AS items, sum(u."feeCents") AS fee, sum(CASE WHEN u.kind = 'cashback' THEN u."itemCents" ELSE 0 END) AS cashback FROM "BenefitUse" u WHERE u.state = 'used' AND ${range(Prisma.sql`u."usedAt"`, a, b)} GROUP BY 1)
    SELECT count(*)::int AS orders, coalesce(sum(o.items), 0)::float8 AS items, coalesce(sum(o.fee), 0)::float8 AS fee, coalesce(sum(o.cashback), 0)::float8 AS cashback, coalesce(round(sum(m.net) * 100), 0)::float8 AS net, coalesce(round(sum(coalesce(m.fee, 0) + coalesce(s.cost, 0) + CASE WHEN d.state = 'delivered' THEN coalesce(d."courierPay", 0) ELSE 0 END) * 100), 0)::float8 AS costs, count(*) FILTER (WHERE s.cost IS NULL OR s.uncosted)::int AS missing
    FROM o LEFT JOIN money m USING ("orderId") LEFT JOIN stock s USING ("orderId") LEFT JOIN "Delivery" d USING ("orderId")`
  const [all] = await sum(from, to), before = compare ? (await sum(compare.from, compare.to))[0] : null
  const [other] = await tx.$queryRaw<{ orders: number; net: number; costs: number; missing: number }[]>`WITH ${costs}, mix AS (SELECT DISTINCT o.source, o."orderType" FROM "BenefitUse" u JOIN "Order" o ON o.id = u."orderId" WHERE u.state = 'used' AND ${range(Prisma.sql`u."usedAt"`)})
    SELECT count(*)::int AS orders, coalesce(round(sum(m.net) * 100), 0)::float8 AS net, coalesce(round(sum(m.fee + coalesce(s.cost, 0) + CASE WHEN d.state = 'delivered' THEN coalesce(d."courierPay", 0) ELSE 0 END) * 100), 0)::float8 AS costs, count(*) FILTER (WHERE s.cost IS NULL OR s.uncosted)::int AS missing
    FROM "Order" o JOIN mix USING (source, "orderType") JOIN money m ON m."orderId" = o.id LEFT JOIN stock s ON s."orderId" = o.id LEFT JOIN "Delivery" d ON d."orderId" = o.id WHERE o.status = 'completed' AND o."canceledAt" IS NULL AND ${range(Prisma.sql`o."createdAt"`)} AND NOT EXISTS (SELECT FROM "BenefitUse" u WHERE u."orderId" = o.id AND u.state <> 'released')`
  return { from, to, promise: await promise(tx), previous: before && { orders: before.orders, discountCents: before.items + before.fee, netCents: before.net },
    total: { orders: all.orders, discountCents: all.items, deliveryCents: all.fee, cashbackUsed: all.cashback, netCents: all.net, contributionCents: costsShown ? all.net - all.costs : null, missingCosts: all.missing },
    others: { orders: other.orders, ticketCents: other.orders >= 5 ? Math.round(other.net / other.orders) : null, margin: costsShown && other.orders >= 5 && other.net > 0 && !other.missing ? (other.net - other.costs) / other.net : null, benefitTicketCents: all.orders >= 5 ? Math.round(all.net / all.orders) : null },
    rows: rows.map(({ returned, matured, m7, r7, m14, r14, nextDays, plain, onlyWithDiscount, ...r }) => { const contributionCents = r.netCents - r.ingredientsCents - r.feesCents - r.couriersCents; return { ...r, ...(costsShown ? {} : { ingredientsCents: null, feesCents: null, couriersCents: null, freeCostCents: null }), contributionCents: costsShown ? contributionCents : null, margin: costsShown && r.netCents > 0 && !r.missingCosts ? contributionCents / r.netCents : null, ticketCents: Math.round(r.netCents / r.orders), repeat: matured >= 5 ? { returned, customers: matured } : null,
      after: { windows: [{ days: 7, customers: m7, returned: r7 }, { days: 14, customers: m14, returned: r14 }, { days: 30, customers: matured, returned }], nextDays: returned >= 5 ? nextDays : null, plain, onlyWithDiscount, audience: audiences.get(r.key) ?? null } } }) }
})

export async function overview(access: Access): Promise<Overview> {
  const day = today(), month = day.slice(0, 8) + "01", soon = plusDays(day, 15)
  const t = await inSnapshot(tx => totals(tx, plusDays(day, -29), day)), cards = await liveOffers(db, ["card"]), rewards = await liveOffers(db, ["reward"])
  let near = 0
  for (const c of cards) near += (await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM (SELECT "customerId" FROM "WalletEntry" WHERE "offerId" = ${c.id} GROUP BY 1 HAVING sum(amount) BETWEEN ${Math.ceil(c.definition.needed * 0.8)} AND ${c.definition.needed - 1}) x`)[0].n
  const cheapest = Math.min(...rewards.flatMap(r => r.definition.points || []))
  if (Number.isFinite(cheapest)) near += (await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM (SELECT "customerId" FROM "WalletEntry" WHERE currency = 'points' GROUP BY 1 HAVING sum(amount) BETWEEN ${Math.ceil(cheapest * 0.8)} AND ${cheapest - 1}) x`)[0].n
  const [e] = await db.$queryRaw<{ cents: number }[]>`SELECT coalesce(sum(e.amount - coalesce(s.taken, 0)), 0)::float8 AS cents FROM "WalletEntry" e LEFT JOIN (SELECT "lotId", sum(amount) AS taken FROM "WalletSplit" GROUP BY 1) s ON s."lotId" = e.id WHERE e.currency = 'cashback' AND e.amount > 0 AND e."expiresOn" BETWEEN ${day}::date AND ${soon}::date`
  const since = { gte: new Date(day + "T00:00:00-03:00") }, money = access["promotions.results"]
  const [spent] = money ? await db.$queryRaw<{ cents: number; net: number }[]>`WITH u AS (SELECT "orderId", sum("itemCents" + "feeCents") AS cents FROM "BenefitUse" WHERE state = 'used' AND "usedAt" >= ${month}::date::timestamp AT TIME ZONE 'America/Sao_Paulo' GROUP BY 1) SELECT coalesce(sum(u.cents), 0)::float8 AS cents, coalesce(round(sum(o.total) * 100), 0)::float8 AS net FROM u JOIN "Order" o ON o.id = u."orderId"` : [null]
  const life = access["customers.insights"] ? lifeGroups(await config()) : null, pick = (key: GroupKey) => life!.find(g => g.key === key)!.rules
  const moments = life && await (async () => { const [late, far, waiting] = await countMembers(db, [pick("late"), pick("far"), pick("waiting")]); const found = await ideas()
    return { active: t.active, recovered: t.recovered, late: late + far, waiting, ...found, results: access["promotions.results"] ? (await db.benefitUse.findMany({ where: { state: "used", campaignId: { not: null }, usedAt: { gte: new Date(plusDays(day, -90) + "T00:00:00-03:00") } }, distinct: ["campaignId"], select: { campaignId: true } })).length : 0 } })()
  return { moments, identified: t.identified, newCustomers: t.newCustomers, returning: t.returning, inactive: t.inactive, nearReward: near, expiringCents: e.cents, campaigns: await db.campaign.count({ where: { status: "active", startsOn: { lte: new Date(day) }, endsOn: { gte: new Date(day) } } }), couponsToday: await db.benefitUse.count({ where: { kind: "coupon", state: { not: "released" }, createdAt: since } }),
    spentMonthCents: spent?.cents ?? null, salesMonthCents: spent?.net ?? null, retention: t.retention, reviews: access["crm.review"] ? await db.reviewItem.count({ where: { closedAt: null } }) : 0,
    segments: { inactive: (await db.segment.findFirst({ where: { nameKey: { contains: "inativos ha 30" }, archivedAt: null }, select: { id: true } }))?.id ?? null } }
}
