import { db } from "./db.ts"
import type { Prisma } from "../generated/prisma/client.ts"
import type { OrderSlot, PeakPeriod, PeakReport, SalesSlot } from "../src/analysis.ts"

type Filter = { source?: string; type?: string }

/** Orders by creation time and receipts by payment time, both on the São Paulo clock. */
export async function peakPeriod(from: string, to: string, { source, type }: Filter, tx: Prisma.TransactionClient): Promise<PeakPeriod> {
  const orders = await tx.$queryRaw<(OrderSlot & { online: number; onlineTotal: number })[]>`
    WITH bounds AS (
      SELECT ${from}::date::timestamp AT TIME ZONE 'America/Sao_Paulo' AS lo,
        (${to}::date + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo' AS hi
    ), placed AS (
      SELECT "createdAt" AT TIME ZONE 'America/Sao_Paulo' AS at, "canceledAt" IS NULL AS kept, "onlinePaid", total
      FROM "Order", bounds
      WHERE "createdAt" >= lo AND "createdAt" < hi
        AND (${source ?? null}::text IS NULL OR source::text = ${source ?? null})
        AND (${type ?? null}::text IS NULL OR "orderType" = ${type ?? null})
    )
    SELECT extract(isodow FROM at)::int AS weekday, extract(hour FROM at)::int AS hour,
      count(*) FILTER (WHERE kept)::int AS orders, count(*) FILTER (WHERE NOT kept)::int AS canceled,
      count(*) FILTER (WHERE kept AND "onlinePaid")::int AS online,
      round(coalesce(sum(total) FILTER (WHERE kept AND "onlinePaid"), 0) * 100)::float8 AS "onlineTotal"
    FROM placed GROUP BY 1, 2 ORDER BY 1, 2`
  // One row per receipt before grouping, so split payments and several refunds never multiply amounts.
  const sales = await tx.$queryRaw<(SalesSlot & { hour: number | null })[]>`
    WITH bounds AS (
      SELECT ${from}::date::timestamp AT TIME ZONE 'America/Sao_Paulo' AS lo,
        (${to}::date + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo' AS hi
    ), receipts AS (
      SELECT extract(hour FROM p."paidAt" AT TIME ZONE 'America/Sao_Paulo')::int AS hour, p."orderId", p.amount,
        coalesce((SELECT sum(c.refund) FROM "OrderCorrection" c WHERE c."paymentId" = p.id), 0) AS refund
      FROM "Payment" p JOIN "Order" o ON o.id = p."orderId", bounds
      WHERE p."reversedAt" IS NULL AND p."paidAt" >= lo AND p."paidAt" < hi
        AND (${source ?? null}::text IS NULL OR o.source::text = ${source ?? null})
        AND (${type ?? null}::text IS NULL OR o."orderType" = ${type ?? null})
    )
    SELECT hour, round(coalesce(sum(amount), 0) * 100)::float8 AS received, round(coalesce(sum(refund), 0) * 100)::float8 AS refunds,
      count(DISTINCT "orderId") FILTER (WHERE amount > refund)::int AS paid
    FROM receipts GROUP BY GROUPING SETS ((hour), ()) ORDER BY hour NULLS LAST`
  const total = sales.find(row => row.hour === null)
  return {
    from, to,
    orders: orders.map(({ weekday, hour, orders, canceled }) => ({ weekday, hour, orders, canceled })),
    hours: sales.flatMap(({ hour, ...slot }) => hour === null ? [] : [{ hour, ...slot }]),
    total: { received: total?.received ?? 0, refunds: total?.refunds ?? 0, paid: total?.paid ?? 0 },
    online: { orders: orders.reduce((sum, row) => sum + row.online, 0), total: orders.reduce((sum, row) => sum + row.onlineTotal, 0) },
  }
}

export function peakReport(period: { from: string; to: string }, compare: { from: string; to: string } | null, filter: Filter): Promise<PeakReport> {
  return db.$transaction(async tx => ({
    current: await peakPeriod(period.from, period.to, filter, tx),
    previous: compare && await peakPeriod(compare.from, compare.to, filter, tx),
  }), { isolationLevel: "RepeatableRead", timeout: 30_000 })
}
