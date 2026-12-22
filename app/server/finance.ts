import { db } from "./db.ts"
import type { Prisma } from "../generated/prisma/client.ts"
import { type CourierPay, type FinanceDay, type FinanceReport, type PaymentReport, type PaymentSlice } from "../src/finance.ts"
import type { Access } from "../src/permissions.ts"
import { creditAccounts } from "./payments/credit.ts"
import { receivableTotals } from "./payments/receivables.ts"

// Use one statement for a consistent snapshot during checkout. Aggregate each ledger separately:
// joining receipts to movements or delivery events by order would multiply split payments.
export async function financeReport(from: string, to: string, tx: Prisma.TransactionClient = db): Promise<FinanceReport> {
  const days = await tx.$queryRaw<FinanceDay[]>`
    WITH bounds AS (
      SELECT ${from}::date::timestamp AT TIME ZONE 'America/Sao_Paulo' AS lo,
        (${to}::date + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo' AS hi
    ), ledger AS (
      SELECT ("paidAt" AT TIME ZONE 'America/Sao_Paulo')::date AS day, method, amount, 0 AS refund,
        p."orderId" AS sale, p."customerId" IS NOT NULL AS repaid, coalesce(p.fee, 0) AS fee,
        p.fee IS NULL AND method NOT IN ('cash', 'fiado') AS unknown
      FROM "Payment" p, bounds
      WHERE "reversedAt" IS NULL AND "paidAt" >= lo AND "paidAt" < hi
      UNION ALL
      SELECT ("createdAt" AT TIME ZONE 'America/Sao_Paulo')::date, method, -refund, refund, NULL, false, -coalesce("feeRefund", 0), false
      FROM "OrderCorrection", bounds
      WHERE "paymentId" IS NOT NULL AND "createdAt" >= lo AND "createdAt" < hi
    ), payments AS (
      SELECT day, count(sale) AS receipts, sum(amount + refund) FILTER (WHERE NOT repaid) AS gross, sum(refund) AS refunds,
        sum(amount) FILTER (WHERE method = 'fiado') AS credit, sum(amount) FILTER (WHERE repaid) AS repaid,
        sum(fee) AS fees, count(*) FILTER (WHERE unknown) AS "unknownFees",
        count(DISTINCT sale) FILTER (WHERE NOT EXISTS (
          SELECT FROM "StockMovement" m WHERE m."orderId" = sale AND m.kind = 'consume'
        )) AS missing
      FROM ledger GROUP BY day
    ), split AS (
      SELECT day, jsonb_object_agg(method, total) AS methods FROM (
        SELECT day, method, round(sum(amount) * 100) AS total FROM ledger WHERE NOT repaid GROUP BY day, method) m GROUP BY day
    ), gifts AS (
      SELECT ("createdAt" AT TIME ZONE 'America/Sao_Paulo')::date AS day, sum(amount) AS courtesies FROM "Courtesy", bounds
      WHERE "revokedAt" IS NULL AND "createdAt" >= lo AND "createdAt" < hi GROUP BY 1
    ), stock AS (
      SELECT ("createdAt" AT TIME ZONE 'America/Sao_Paulo')::date AS day,
        sum(-delta * "unitCost") FILTER (WHERE kind IN ('consume','return')) AS ingredients,
        sum(-delta * "unitCost") FILTER (WHERE kind IN ('waste','spoilage')) AS waste,
        count(*) FILTER (WHERE "unitCost" = 0 AND delta <> 0) AS uncosted
      FROM "StockMovement", bounds
      WHERE "createdAt" >= lo AND "createdAt" < hi AND kind IN ('consume','return','waste','spoilage')
      GROUP BY 1
    ), trips AS (
      SELECT (e."createdAt" AT TIME ZONE 'America/Sao_Paulo')::date AS day,
        sum(d."courierPay") AS couriers, count(*) FILTER (WHERE d."courierPay" IS NULL) AS unrated
      FROM "DeliveryEvent" e JOIN "Delivery" d USING ("orderId"), bounds
      WHERE e.state = 'delivered' AND e."createdAt" >= lo AND e."createdAt" < hi
      GROUP BY 1
    )
    SELECT to_char(day, 'YYYY-MM-DD') AS day, coalesce(receipts,0)::int AS receipts,
      round(coalesce(gross,0)*100)::float8 AS gross, round(coalesce(refunds,0)*100)::float8 AS refunds,
      coalesce(methods, '{}'::jsonb) AS methods, round(coalesce(credit,0)*100)::float8 AS credit, round(coalesce(repaid,0)*100)::float8 AS repaid,
      round(coalesce(courtesies,0)*100)::float8 AS courtesies, round(coalesce(fees,0)*100)::float8 AS fees, coalesce("unknownFees",0)::int AS "unknownFees", round(coalesce(ingredients,0)*100)::float8 AS ingredients,
      round(coalesce(waste,0)*100)::float8 AS waste, round(coalesce(couriers,0)*100)::float8 AS couriers,
      coalesce(missing,0)::int AS "withoutStock", coalesce(uncosted,0)::int AS uncosted,
      coalesce(unrated,0)::int AS unrated
    FROM payments FULL JOIN split USING (day) FULL JOIN gifts USING (day) FULL JOIN stock USING (day) FULL JOIN trips USING (day)
    ORDER BY day DESC`
  const couriers = await tx.$queryRaw<CourierPay[]>`
    WITH bounds AS (
      SELECT ${from}::date::timestamp AT TIME ZONE 'America/Sao_Paulo' AS lo,
        (${to}::date + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo' AS hi
    )
    SELECT c.id, c.name, count(*)::int AS deliveries, round(coalesce(sum(d."courierPay"),0)*100)::float8 AS pay,
      count(*) FILTER (WHERE d."courierPay" IS NULL)::int AS unrated
    FROM "DeliveryEvent" e JOIN "Delivery" d USING ("orderId") JOIN "Courier" c ON c.id = d."courierId", bounds
    WHERE e.state = 'delivered' AND e."createdAt" >= lo AND e."createdAt" < hi
    GROUP BY c.id, c.name ORDER BY pay DESC, c.name`
  return { from, to, days, couriers }
}

const cents = (value: Prisma.Decimal | null | undefined) => value ? value.times(100).toNumber() : 0

/** Sales per method, terminal, account and channel, with provider money and Fiado kept apart from them. */
async function paymentReport(from: string, to: string, access: Access, tx: Prisma.TransactionClient): Promise<PaymentReport> {
  const slices = await tx.$queryRaw<PaymentSlice[]>`
    WITH bounds AS (
      SELECT ${from}::date::timestamp AT TIME ZONE 'America/Sao_Paulo' AS lo,
        (${to}::date + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo' AS hi
    ), ledger AS (
      SELECT id, 1 AS receipts, amount, 0 AS refund, coalesce(fee, 0) AS fee, (fee IS NULL AND category NOT IN ('cash', 'customerCredit'))::int AS unknown
      FROM "Payment", bounds WHERE "reversedAt" IS NULL AND "paidAt" >= lo AND "paidAt" < hi
      UNION ALL
      SELECT "paymentId", 0, 0, refund, -coalesce("feeRefund", 0), 0 FROM "OrderCorrection", bounds
      WHERE "paymentId" IS NOT NULL AND "createdAt" >= lo AND "createdAt" < hi
    )
    SELECT p.method, m.name, m.category::text AS category, t.name AS terminal, a.name AS account, o.source::text AS source,
      sum(l.receipts)::int AS receipts, round(sum(l.amount) * 100)::float8 AS gross, round(sum(l.refund) * 100)::float8 AS refunds,
      round(sum(l.fee) * 100)::float8 AS fees, sum(l.unknown)::int AS "unknownFees"
    FROM ledger l JOIN "Payment" p USING (id) JOIN "PaymentMethod" m ON m.id = p.method LEFT JOIN "PaymentTerminal" t ON t.id = p."terminalId"
      LEFT JOIN "PaymentAccount" a ON a.id = p."accountId" LEFT JOIN "Order" o ON o.id = p."orderId"
    GROUP BY p.method, m.name, m.category, m.position, t.name, a.name, o.source ORDER BY m.position, t.name NULLS FIRST, o.source`
  const reconciles = access["payments.reconcile"] || access["payments.fees"]
  const period = { gte: new Date(from), lte: new Date(to) }
  const sums = !reconciles ? null : [await tx.settlement.aggregate({ where: { canceledAt: null, receivedOn: period }, _sum: { received: true, expected: true } }),
    await tx.settlementAdjustment.aggregate({ where: { settlement: { canceledAt: null }, adjustedOn: period }, _sum: { amount: true } })] as const
  const waiting = reconciles ? await receivableTotals({}, tx) : null
  const debts = access["credit.view"] || access["credit.manage"] ? await creditAccounts(tx) : null
  return {
    slices: access["payments.fees"] ? slices : slices.map(slice => ({ ...slice, fees: null })),
    settled: sums && { received: cents(sums[0]._sum.received) + cents(sums[1]._sum.amount), expected: cents(sums[0]._sum.expected) },
    receivable: waiting && { count: waiting.overdue.count + waiting.today.count + waiting.upcoming.count,
      total: waiting.overdue.net + waiting.today.net + waiting.upcoming.net, overdue: waiting.overdue.net },
    debt: debts && { total: debts.reduce((sum, d) => sum + Math.max(0, d.balance), 0), overdue: debts.reduce((sum, d) => sum + d.overdue, 0) },
  }
}

/** Everything Financeiro shows, from one snapshot. Fees leave the server only for those who may see them. */
export function fullReport(from: string, to: string, access: Access): Promise<FinanceReport> {
  return db.$transaction(async tx => {
    const report = await financeReport(from, to, tx)
    const methods = await tx.paymentMethod.findMany({ orderBy: [{ position: "asc" }, { id: "asc" }], select: { id: true, name: true } })
    return { ...report, days: access["payments.fees"] ? report.days : report.days.map(day => ({ ...day, fees: null })),
      names: Object.fromEntries(methods.map(m => [m.id, m.name])), payments: await paymentReport(from, to, access, tx) }
  }, { isolationLevel: "RepeatableRead", timeout: 60_000 })
}
