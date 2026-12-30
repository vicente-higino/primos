import { Prisma } from "../../generated/prisma/client.ts"
import type { Dimension, MarginReport, MarginRow } from "../../src/financial/reports.ts"
import { sourceLabels, typeLabels } from "../../src/ticketLabels.ts"
import type { Tx } from "./common.ts"
import { commissionOf, rateJoin, uncharged } from "./commission.ts"
import { bounds } from "./result.ts"

const weekdays = ["", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado", "Domingo"]
const keys: Record<Dimension, Prisma.Sql> = { source: Prisma.sql`o.source::text`, type: Prisma.sql`o."orderType"`, area: Prisma.sql`CASE WHEN d."orderId" IS NULL THEN '-' ELSE coalesce(d."areaName", 'Sem área') END`, method: Prisma.sql`s.method`, shift: Prisma.sql`coalesce(s.shift::text, 'online')`,
  weekday: Prisma.sql`extract(isodow FROM s.at AT TIME ZONE 'America/Sao_Paulo')::text`, hour: Prisma.sql`extract(hour FROM s.at AT TIME ZONE 'America/Sao_Paulo')::text`, order: Prisma.sql`o.number` }

/**
 * Orders paid in full in the period, each with only its own costs: ingredients recorded when it was packed, provider fees
 * and the courier, and iFood's commission. Fixed expenses are not shared among orders. A split payment uses its largest part as the method.
 */
async function rowsOf(from: string, to: string, by: Dimension, tx: Tx, limit = 500): Promise<MarginRow[]> {
  const rows = await tx.$queryRaw<Omit<MarginRow, "name" | "contribution">[]>`
    WITH ${bounds(from, to)}, receipts AS (
      SELECT p."orderId", max(p."paidAt") AS at, sum(p.amount) AS paid, sum(coalesce(p.fee, 0) - coalesce(c.back, 0)) AS fee, sum(coalesce(c.refund, 0)) AS refund, bool_or(p.fee IS NULL AND p.category NOT IN ('cash', 'customerCredit')) AS unknown,
        (array_agg(p."methodName" ORDER BY p.amount DESC, p.id))[1] AS method, (array_agg(p."shiftId" ORDER BY p.id DESC))[1] AS shift
      FROM "Payment" p LEFT JOIN (SELECT "paymentId", sum(refund) AS refund, sum("feeRefund") AS back FROM "OrderCorrection" WHERE "paymentId" IS NOT NULL GROUP BY 1) c ON c."paymentId" = p.id
      WHERE p."reversedAt" IS NULL AND p."orderId" IN (SELECT q."orderId" FROM "Payment" q, bounds WHERE q."reversedAt" IS NULL AND q."paidAt" >= lo AND q."paidAt" < hi) GROUP BY 1
    ), s AS (SELECT r.*, coalesce((SELECT sum(g.amount) FROM "Courtesy" g WHERE g."orderId" = r."orderId" AND g."revokedAt" IS NULL), 0) AS gift FROM receipts r, bounds WHERE r.at >= lo AND r.at < hi),
    stock AS (SELECT "orderId", sum(-delta * "unitCost") AS cost, bool_or("unitCost" = 0) AS uncosted FROM "StockMovement" WHERE kind IN ('consume', 'return') AND delta <> 0 AND "orderId" IN (SELECT "orderId" FROM s) GROUP BY 1)
    SELECT ${keys[by]} AS key, count(*)::int AS orders, round(sum(s.paid) * 100)::float8 AS gross, round(sum(s.refund) * 100)::float8 AS refunds, round(sum(CASE WHEN o.total > 0 THEN s.paid * least(coalesce(d.fee, 0), o.total) / o.total ELSE 0 END) * 100)::float8 AS delivery,
      round(sum(coalesce(k.cost, 0)) * 100)::float8 AS ingredients, round(sum(s.fee) * 100)::float8 AS fees, round(sum(CASE WHEN EXISTS (SELECT FROM "DeliveryEvent" v WHERE v."orderId" = o.id AND v.state = 'delivered') THEN coalesce(d."courierPay", 0) ELSE 0 END) * 100)::float8 AS couriers, sum(${commissionOf(Prisma.sql`s.paid`, Prisma.sql`s.refund`)})::float8 AS commission,
      count(*) FILTER (WHERE (k.cost IS NULL OR k.uncosted) AND o."canceledAt" IS NULL)::int AS missing, count(*) FILTER (WHERE d.state = 'delivered' AND d."courierPay" IS NULL)::int AS unrated, count(*) FILTER (WHERE s.unknown)::int AS "unknownFees", count(*) FILTER (WHERE ${uncharged(Prisma.sql`s.paid`, Prisma.sql`s.refund`)})::int AS uncharged
    FROM s JOIN "Order" o ON o.id = s."orderId" LEFT JOIN "Delivery" d ON d."orderId" = o.id LEFT JOIN stock k ON k."orderId" = o.id ${rateJoin} WHERE s.paid + s.gift >= o.total OR o."canceledAt" IS NOT NULL
    GROUP BY 1 ORDER BY sum(s.paid - s.refund) - sum(coalesce(k.cost, 0)) DESC LIMIT ${limit}`
  const name = (key: string) => by === "source" ? sourceLabels[key as keyof typeof sourceLabels] : by === "type" ? typeLabels[key as keyof typeof typeLabels] ?? key : by === "weekday" ? weekdays[Number(key)] : by === "hour" ? key.padStart(2, "0") + "h" : by === "shift" ? key === "online" ? "Pago pela internet, sem turno" : "Turno #" + key : by === "order" ? "#" + key : key
  return rows.filter(r => r.key !== "-").map(r => ({ ...r, name: name(r.key), contribution: r.gross - r.refunds - r.ingredients - r.fees - r.couriers - r.commission }))
}

export async function marginReport(from: string, to: string, before: { from: string; to: string } | null, by: Dimension, tx: Tx): Promise<MarginReport> {
  const rows = await rowsOf(from, to, by, tx), previous = before && by !== "order" && by !== "shift" ? await rowsOf(before.from, before.to, by, tx) : []
  const all = by === "source" ? rows : await rowsOf(from, to, "source", tx)
  const total = all.reduce<MarginRow>((sum, r) => { for (const key of Object.keys(sum) as (keyof MarginRow)[]) if (key !== "key" && key !== "name") sum[key] += r[key]; return sum },
    { key: "", name: "Total", orders: 0, gross: 0, refunds: 0, delivery: 0, ingredients: 0, fees: 0, couriers: 0, commission: 0, contribution: 0, missing: 0, unrated: 0, unknownFees: 0, uncharged: 0 })
  if (by === "weekday" || by === "hour") rows.sort((a, b) => Number(a.key) - Number(b.key))
  return { from, to, by, rows, total, more: rows.length === 500, previous: Object.fromEntries(previous.flatMap(r => r.gross - r.refunds > 0 && !r.missing ? [[r.key, r.contribution / (r.gross - r.refunds)]] : [])) }
}
