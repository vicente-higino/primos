import { Prisma } from "../../generated/prisma/client.ts"
import type { LoyaltyResults, Side, Flow } from "../../src/crm/reports.ts"
import type { Access } from "../../src/permissions.ts"
import { buys, inSnapshot, plusDays, today } from "./common.ts"

const least = 10
const range = (column: Prisma.Sql, from: string, to: string) => Prisma.sql`${column} >= ${from}::date::timestamp AT TIME ZONE 'America/Sao_Paulo' AND ${column} < (${to}::date + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo'`

/**
 * What the loyalty programs gave and what was used, and how participants buy beside the others. The two groups may already have been
 * different before joining, so nothing here is what a program caused. Read from the ledger; nothing is written.
 */
export const loyaltyResults = (from: string, to: string, access: Access): Promise<LoyaltyResults> => inSnapshot(async tx => {
  const day = today(), sees = access["finance.costs"] || access["finance.results"], end = Prisma.sql`(${to}::date + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo'`, mine = range(Prisma.sql`w."createdAt"`, from, to)
  // Joining writes paired transfers that add up to zero, so they never count as given or used.
  const flows = await tx.$queryRaw<(Omit<Flow, "open" | "days"> & { currency: Flow["currency"] })[]>`SELECT w.currency::text AS currency, coalesce(sum(w.amount) FILTER (WHERE w.kind NOT IN ('redeem', 'restore', 'expire', 'transfer')), 0)::float8 AS earned,
      -coalesce(sum(w.amount) FILTER (WHERE w.kind IN ('redeem', 'restore')), 0)::float8 AS redeemed, -coalesce(sum(w.amount) FILTER (WHERE w.kind = 'expire'), 0)::float8 AS expired FROM "WalletEntry" w WHERE ${mine} GROUP BY 1`
  const open = await tx.$queryRaw<{ currency: Flow["currency"]; open: number }[]>`SELECT e.currency::text AS currency, sum(e.amount - coalesce(s.taken, 0))::float8 AS open FROM "WalletEntry" e LEFT JOIN (SELECT "lotId", sum(amount) AS taken FROM "WalletSplit" GROUP BY 1) s ON s."lotId" = e.id WHERE e.amount > 0 AND (e."expiresOn" IS NULL OR e."expiresOn" >= ${day}::date) GROUP BY 1`
  const waits = await tx.$queryRaw<{ currency: Flow["currency"]; days: number }[]>`SELECT w.currency::text AS currency, percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM w."createdAt" - l."createdAt") / 86400)::float8 AS days
    FROM "WalletEntry" w JOIN "WalletSplit" s ON s."outId" = w.id JOIN "WalletEntry" l ON l.id = s."lotId" WHERE w.kind = 'redeem' AND ${mine} GROUP BY 1 HAVING count(*) >= 5`
  const [people] = await tx.$queryRaw<{ participants: number; using: number }[]>`WITH joined AS (SELECT "customerId" AS id FROM "WalletEntry" WHERE "createdAt" < ${end} UNION SELECT "customerId" FROM "RewardGrant" WHERE "createdAt" < ${end} UNION SELECT id FROM "Customer" WHERE "enrolledAt" < ${end})
    SELECT (SELECT count(DISTINCT coalesce(c."mergedIntoId", c.id))::int FROM joined j JOIN "Customer" c ON c.id = j.id WHERE c."anonymizedAt" IS NULL) AS participants,
      (SELECT count(DISTINCT coalesce(c."mergedIntoId", c.id))::int FROM "BenefitUse" u JOIN "Customer" c ON c.id = u."customerId" WHERE u.state = 'used' AND (u.kind IN ('reward', 'cashback') OR u.points > 0) AND ${range(Prisma.sql`u."usedAt"`, from, to)}) AS using`
  // Taking part means having joined or earned before the period, so buying in it is not what puts someone on this side.
  const sides = await tx.$queryRaw<{ inside: boolean; customers: number; orders: number; net: number; repeaters: number; gap: number | null }[]>`WITH ${buys(null)}, start AS (SELECT ${from}::date::timestamp AT TIME ZONE 'America/Sao_Paulo' AS at),
      joined AS (SELECT DISTINCT coalesce(c."mergedIntoId", c.id) AS id FROM "Customer" c, start WHERE c."enrolledAt" < start.at OR EXISTS (SELECT FROM "WalletEntry" w WHERE w."customerId" = c.id AND w."createdAt" < start.at) OR EXISTS (SELECT FROM "RewardGrant" g WHERE g."customerId" = c.id AND g."createdAt" < start.at)),
      mine AS (SELECT b.customer, b.day, b.net, j.id IS NOT NULL AS inside, b.day - lag(b.day) OVER (PARTITION BY b.customer ORDER BY b.at, b.id) AS gap FROM buys b LEFT JOIN joined j ON j.id = b.customer),
      each AS (SELECT customer, inside, count(*) AS orders, sum(net) AS net FROM mine WHERE day BETWEEN ${from}::date AND ${to}::date GROUP BY 1, 2), gaps AS (SELECT inside, percentile_cont(0.5) WITHIN GROUP (ORDER BY gap)::float8 AS gap FROM mine WHERE gap > 0 AND day BETWEEN ${from}::date AND ${to}::date GROUP BY 1)
    SELECT e.inside, count(*)::int AS customers, sum(e.orders)::int AS orders, sum(e.net)::float8 AS net, count(*) FILTER (WHERE e.orders > 1)::int AS repeaters, max(g.gap)::float8 AS gap FROM each e LEFT JOIN gaps g USING (inside) GROUP BY 1`
  const side = (inside: boolean): Side => { const r = sides.find(s => s.inside === inside), enough = !!r && r.customers >= least; return { customers: r?.customers ?? 0, ticketCents: enough ? Math.round(r.net / r.orders) : null, frequency: enough ? r.orders / r.customers : null, repeatRate: enough ? r.repeaters / r.customers : null, medianDays: enough && r.gap !== null ? Math.round(r.gap) : null } }
  // Someone who used a reward yesterday has not had 30 days to come back yet.
  const [after] = await tx.$queryRaw<{ customers: number; returned: number }[]>`WITH ${buys(null)}, used AS (SELECT coalesce(c."mergedIntoId", c.id) AS customer, min(o."createdAt") AS at FROM "BenefitUse" u JOIN "Order" o ON o.id = u."orderId" JOIN "Customer" c ON c.id = u."customerId" WHERE u.state = 'used' AND u.kind = 'reward' AND ${range(Prisma.sql`u."usedAt"`, from, to)} GROUP BY 1)
    SELECT count(*)::int AS customers, count(*) FILTER (WHERE EXISTS (SELECT FROM buys b WHERE b.customer = u.customer AND b.at > u.at AND b.at < u.at + interval '30 days'))::int AS returned FROM used u WHERE u.at < ${new Date()}::timestamptz - interval '30 days'`
  const [grants] = await tx.$queryRaw<{ given: number; used: number; expired: number; open: number; days: number | null; cents: number }[]>`WITH g AS (SELECT g.*, u."usedAt" FROM "RewardGrant" g LEFT JOIN "BenefitUse" u ON u."grantId" = g.id AND u.state = 'used')
    SELECT (SELECT count(*)::int FROM g WHERE ${range(Prisma.sql`g."createdAt"`, from, to)} AND "canceledAt" IS NULL) AS given, (SELECT count(*)::int FROM "BenefitUse" u WHERE u.state = 'used' AND u.kind = 'reward' AND ${range(Prisma.sql`u."usedAt"`, from, to)}) AS used,
      (SELECT count(*)::int FROM g WHERE "canceledAt" IS NULL AND "usedAt" IS NULL AND "expiresOn" BETWEEN ${from}::date AND ${to}::date AND "expiresOn" < ${day}::date) AS expired,
      (SELECT count(*)::int FROM g WHERE "canceledAt" IS NULL AND "usedAt" IS NULL AND ("expiresOn" IS NULL OR "expiresOn" >= ${day}::date)) AS open,
      (SELECT CASE WHEN count(*) >= 5 THEN percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM "usedAt" - "createdAt") / 86400) END::float8 FROM g WHERE ${range(Prisma.sql`"usedAt"`, from, to)}) AS days,
      (SELECT coalesce(sum(u."itemCents" + u."feeCents"), 0)::float8 FROM "BenefitUse" u WHERE u.state = 'used' AND u.kind = 'reward' AND ${range(Prisma.sql`u."usedAt"`, from, to)}) AS cents`
  // The part of each order's recorded ingredients that the reward covered, as in Resultados of Promoções.
  const [cost] = !sees ? [null] : await tx.$queryRaw<{ cents: number; missing: number }[]>`WITH uses AS (SELECT "orderId", sum("itemCents") AS items FROM "BenefitUse" u WHERE u.state = 'used' AND u.kind = 'reward' AND ${range(Prisma.sql`u."usedAt"`, from, to)} GROUP BY 1),
      stock AS (SELECT "orderId", sum(-delta * "unitCost") AS cost, bool_or("unitCost" = 0) AS uncosted FROM "StockMovement" WHERE kind IN ('consume', 'return') AND delta <> 0 AND "orderId" IN (SELECT "orderId" FROM uses) GROUP BY 1),
      each AS (SELECT s.cost IS NULL OR s.uncosted AS missing, coalesce(s.cost, 0) * u.items / nullif(o.total + o.discount + o.cashback - coalesce(d.fee, 0), 0) AS cents FROM uses u JOIN "Order" o ON o.id = u."orderId" LEFT JOIN "Delivery" d ON d."orderId" = o.id LEFT JOIN stock s ON s."orderId" = o.id)
    SELECT coalesce(round(sum(cents)), 0)::float8 AS cents, count(*) FILTER (WHERE missing)::int AS missing FROM each`
  return { from, to, participants: people.participants, using: people.using, flows: (["points", "cashback", "stamps"] as const).map(currency => ({ earned: 0, redeemed: 0, expired: 0, ...flows.find(f => f.currency === currency), currency, open: open.find(f => f.currency === currency)?.open ?? 0, days: waits.find(w => w.currency === currency)?.days ?? null })).filter(f => f.earned || f.redeemed || f.expired || f.open),
    rewards: { ...grants, costCents: cost?.cents ?? null, missingCosts: cost?.missing ?? 0 }, after: { ...after, rate: after.customers >= least ? after.returned / after.customers : null }, inside: side(true), outside: side(false), closed: plusDays(to, 30) < day }
})
