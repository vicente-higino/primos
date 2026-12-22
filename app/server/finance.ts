import { db } from "./db.ts"
import type { Prisma } from "../generated/prisma/client.ts"
import type { CourierPay, FinanceDay, FinanceReport } from "../src/finance.ts"

// Use one statement for a consistent snapshot during checkout. Aggregate each ledger separately:
// joining receipts to movements or delivery events by order would multiply split payments.
export async function financeReport(from: string, to: string, tx: Prisma.TransactionClient = db): Promise<FinanceReport> {
  const days = await tx.$queryRaw<FinanceDay[]>`
    WITH bounds AS (
      SELECT ${from}::date::timestamp AT TIME ZONE 'America/Sao_Paulo' AS lo,
        (${to}::date + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo' AS hi
    ), ledger AS (
      SELECT ("paidAt" AT TIME ZONE 'America/Sao_Paulo')::date AS day, method, amount, 0 AS refund,
        p."orderId" AS sale
      FROM "Payment" p, bounds
      WHERE "reversedAt" IS NULL AND "paidAt" >= lo AND "paidAt" < hi
      UNION ALL
      SELECT ("createdAt" AT TIME ZONE 'America/Sao_Paulo')::date, method, -refund, refund, NULL
      FROM "OrderCorrection", bounds
      WHERE "paymentId" IS NOT NULL AND "createdAt" >= lo AND "createdAt" < hi
    ), payments AS (
      SELECT day, count(sale) AS receipts, sum(amount + refund) AS gross, sum(refund) AS refunds,
        sum(amount) FILTER (WHERE method = 'cash') AS cash,
        sum(amount) FILTER (WHERE method = 'pix') AS pix,
        sum(amount) FILTER (WHERE method = 'card') AS card,
        count(DISTINCT sale) FILTER (WHERE NOT EXISTS (
          SELECT FROM "StockMovement" m WHERE m."orderId" = sale AND m.kind = 'consume'
        )) AS missing
      FROM ledger GROUP BY day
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
      round(coalesce(cash,0)*100)::float8 AS cash, round(coalesce(pix,0)*100)::float8 AS pix,
      round(coalesce(card,0)*100)::float8 AS card, round(coalesce(ingredients,0)*100)::float8 AS ingredients,
      round(coalesce(waste,0)*100)::float8 AS waste, round(coalesce(couriers,0)*100)::float8 AS couriers,
      coalesce(missing,0)::int AS "withoutStock", coalesce(uncosted,0)::int AS uncosted,
      coalesce(unrated,0)::int AS unrated
    FROM payments FULL JOIN stock USING (day) FULL JOIN trips USING (day)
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
