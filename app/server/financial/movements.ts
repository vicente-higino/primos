import { Prisma } from "../../generated/prisma/client.ts"
import { drawerAccount, type Movement, type MovementKind, type MovementPage } from "../../src/financial/model.ts"
import { db } from "../db.ts"
import type { Tx } from "./common.ts"

const local = (column: Prisma.Sql) => Prisma.sql`(${column} AT TIME ZONE 'America/Sao_Paulo')::date`

/**
 * Every movement of every account, read from the record that owns it. Payments, refunds, deposits and shifts are never
 * copied into FinanceEntry, so nothing here can be counted twice: an entry that has a drawer movement is skipped on the
 * drawer's side, and customer money with a deposit schedule only counts when the deposit arrives.
 */
export const movements = Prisma.sql`
  SELECT 'payment:' || p.id AS ref, CASE WHEN p.category = 'cash' THEN 'drawer' ELSE p."accountId" END AS account, ${local(Prisma.sql`p."paidAt"`)} AS "on", p."paidAt" AS at,
    'payment' AS kind, p.amount, coalesce('Pedido #' || o.number, 'Pagamento de fiado') || ' · ' || p."methodName" AS description, coalesce(p."recordedBy", CASE WHEN p."shiftId" IS NULL THEN 'Mercado Pago' ELSE '' END) AS actor,
    NULL::int AS entry, false AS restricted
  FROM "Payment" p LEFT JOIN "Order" o ON o.id = p."orderId"
  WHERE p."reversedAt" IS NULL AND p."settlesOn" IS NULL AND p.category <> 'customerCredit' AND (p.category = 'cash' OR p."accountId" IS NOT NULL)
  UNION ALL
  SELECT 'refund:' || c.id, CASE WHEN p.category = 'cash' THEN 'drawer' ELSE p."accountId" END, ${local(Prisma.sql`c."createdAt"`)}, c."createdAt", 'refund', -c.refund,
    'Pedido #' || o.number || ' · ' || c.reason, c.actor, NULL, false
  FROM "OrderCorrection" c JOIN "Payment" p ON p.id = c."paymentId" JOIN "Order" o ON o.id = c."orderId"
  WHERE c.refund > 0 AND p."reversedAt" IS NULL AND p."settlesOn" IS NULL AND p.category <> 'customerCredit' AND (p.category = 'cash' OR p."accountId" IS NOT NULL)
  UNION ALL
  SELECT 'settlement:' || s.id, s."accountId", s."receivedOn", s."createdAt", 'settlement', s.received, 'Repasse ' || s.id || CASE WHEN s.note <> '' THEN ' · ' || s.note ELSE '' END, s.actor, NULL, false
  FROM "Settlement" s WHERE s."canceledAt" IS NULL AND s."accountId" IS NOT NULL AND s.received <> 0
  UNION ALL
  SELECT 'settleAdjust:' || a.id, s."accountId", a."adjustedOn", a."createdAt", 'settleAdjust', a.amount, 'Repasse ' || s.id || ' · ' || a.reason, a.actor, NULL, false
  FROM "SettlementAdjustment" a JOIN "Settlement" s ON s.id = a."settlementId" WHERE s."canceledAt" IS NULL AND s."accountId" IS NOT NULL
  UNION ALL
  SELECT 'cash:' || m.id, 'drawer', ${local(Prisma.sql`m."createdAt"`)}, m."createdAt", coalesce(CASE WHEN e.kind = 'refund' THEN 'supplier' ELSE e.kind::text END, 'cash'),
    CASE WHEN m.kind = 'deposit' THEN m.amount ELSE -m.amount END, coalesce(e.description, m.reason), m.actor, e.id, coalesce(e.restricted, false)
  FROM "CashMovement" m LEFT JOIN "FinanceEntry" e ON e."cashMovementId" = m.id
  UNION ALL
  SELECT 'closing:' || s.id, 'drawer', ${local(Prisma.sql`s."closedAt"`)}, s."closedAt", 'closing', s.counted - s.expected, 'Turno #' || s.id || ' · contado menos esperado', coalesce(s."closedBy", ''), NULL, false
  FROM "CashShift" s WHERE s."closedAt" IS NOT NULL AND s.counted <> s.expected
  UNION ALL
  SELECT 'float:' || g.id, 'drawer', ${local(Prisma.sql`g."openedAt"`)}, g."openedAt", 'float', g.amount, 'Turno #' || g.id || ' · fundo diferente da última contagem', g."openedBy", NULL, false
  FROM (
    SELECT s.id, s."openedAt", s."openedBy", s.opening - coalesce(s.counted, 0) - coalesce(moved.amount, 0) AS amount
    FROM (SELECT id, "openedAt", "openedBy", opening, lag(counted) OVER (ORDER BY id) AS counted, lag(id) OVER (ORDER BY id) AS previous FROM "CashShift") s
      LEFT JOIN (SELECT "afterShiftId" AS id, sum(CASE WHEN "toId" = 'drawer' THEN amount ELSE -amount END) AS amount FROM "FinanceEntry" WHERE "afterShiftId" IS NOT NULL AND "releasedAt" IS NULL GROUP BY 1) moved ON moved.id = s.previous
  ) g WHERE g.amount <> 0
  UNION ALL
  SELECT 'entry:' || e.id, side.account, e."on", e."createdAt", CASE WHEN e.kind = 'refund' THEN 'supplier' ELSE e.kind::text END, side.sign * e.amount, e.description, e.actor, e.id, e.restricted
  FROM "FinanceEntry" e CROSS JOIN LATERAL (VALUES (e."fromId", -1), (e."toId", 1)) side(account, sign)
  WHERE e."releasedAt" IS NULL AND side.account IS NOT NULL AND (side.account <> 'drawer' OR e."cashMovementId" IS NULL)`

/** The same, limited to each account's own beginning. Accounts without an opening balance stay out. */
export const counted = Prisma.sql`SELECT m.* FROM (${movements}) m JOIN "PaymentAccount" a ON a.id = m.account WHERE a."openingOn" IS NOT NULL AND m."on" >= a."openingOn"`

export type Balance = { id: string; opening: number; balance: number; reconciled: number; pending: number; pendingIn: number; pendingOut: number }

/**
 * Balance of each account at the end of a day. The drawer has no typed opening: what it held before its first day comes
 * from the same shifts, so it always equals the last count or the open shift's expected cash.
 */
export async function balances(until: string, tx: Tx | typeof db = db): Promise<Map<string, Balance>> {
  const rows = await tx.$queryRaw<Balance[]>`
    WITH all_rows AS MATERIALIZED (${movements}),
    first AS MATERIALIZED (SELECT a.id, a."openingOn", CASE WHEN a.kind = 'drawer' THEN coalesce((SELECT sum(amount) FROM all_rows m WHERE m.account = 'drawer' AND m."on" < a."openingOn"), 0) ELSE a.opening END AS opening
      FROM "PaymentAccount" a WHERE a."openingOn" IS NOT NULL),
    matched AS (SELECT "accountId", ref FROM "ReconciliationItem" WHERE active AND ref IS NOT NULL)
    SELECT f.id, round(f.opening * 100)::float8 AS opening,
      round((CASE WHEN f."openingOn" <= ${until}::date THEN f.opening ELSE 0 END + coalesce(sum(m.amount), 0)) * 100)::float8 AS balance,
      round((CASE WHEN f."openingOn" <= ${until}::date THEN f.opening ELSE 0 END + coalesce(sum(m.amount) FILTER (WHERE r.ref IS NOT NULL), 0)) * 100)::float8 AS reconciled,
      count(m.ref) FILTER (WHERE r.ref IS NULL)::int AS pending,
      round(coalesce(sum(m.amount) FILTER (WHERE r.ref IS NULL AND m.amount > 0), 0) * 100)::float8 AS "pendingIn",
      round(coalesce(-sum(m.amount) FILTER (WHERE r.ref IS NULL AND m.amount < 0), 0) * 100)::float8 AS "pendingOut"
    FROM first f LEFT JOIN all_rows m ON m.account = f.id AND m."on" >= f."openingOn" AND m."on" <= ${until}::date
      LEFT JOIN matched r ON r."accountId" = m.account AND r.ref = m.ref
    GROUP BY f.id, f.opening, f."openingOn"`
  return new Map(rows.map(r => [r.id, r]))
}

export type MovementFilter = { account?: string; from?: string; to?: string; kind?: MovementKind; search?: string; pending?: boolean; refs?: string[] }
export function where({ account, from, to, kind, search, pending, refs }: MovementFilter) {
  return Prisma.join([Prisma.sql`true`, ...(account ? [Prisma.sql`m.account = ${account}`] : []), ...(from ? [Prisma.sql`m."on" >= ${from}::date`] : []), ...(to ? [Prisma.sql`m."on" <= ${to}::date`] : []),
    ...(kind ? [Prisma.sql`m.kind = ${kind}`] : []), ...(search ? [Prisma.sql`m.description ILIKE ${"%" + search.replace(/[\\%_]/g, "\\$&") + "%"} AND NOT m.restricted`] : []),
    ...(refs ? [Prisma.sql`m.ref = ANY(${refs})`] : []), ...(pending ? [Prisma.sql`r.ref IS NULL`] : [])], " AND ")
}

/** Payroll keeps its amount, so the balance adds up, and loses its words for whoever may not read them. */
export async function movementPage(filter: MovementFilter, personnel: boolean, limit = 100, offset = 0, tx: Tx | typeof db = db): Promise<MovementPage> {
  const from = Prisma.sql`FROM (${counted}) m LEFT JOIN "ReconciliationItem" r ON r.active AND r."accountId" = m.account AND r.ref = m.ref WHERE ${where(filter)}`
  const rows = await tx.$queryRaw<(Movement & { restricted: boolean })[]>`
    SELECT x.*, a.name AS account, p."billId", e."reversesId" IS NOT NULL AS reversal, EXISTS (SELECT FROM "FinanceEntry" v WHERE v."reversesId" = x."entryId") AS reversed FROM (
      SELECT m.ref, to_char(m."on", 'YYYY-MM-DD') AS "on", to_char(m.at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS at, m.kind, round(m.amount * 100)::float8 AS amount, m.description, m.account AS "accountId",
        r.ref IS NOT NULL AS reconciled, m.entry AS "entryId", m.actor, m.restricted, m.at AS moment
      ${from} ORDER BY m."on" DESC, m.at DESC, m.ref DESC LIMIT ${limit + 1} OFFSET ${offset}) x
    JOIN "PaymentAccount" a ON a.id = x."accountId" LEFT JOIN "FinanceEntry" e ON e.id = x."entryId"
    LEFT JOIN LATERAL (SELECT i."billId" FROM "BillPayment" b JOIN "BillInstallment" i ON i.id = b."installmentId" WHERE b."entryId" = x."entryId" LIMIT 1) p ON true
    ORDER BY x."on" DESC, x.moment DESC, x.ref DESC`
  const [sum] = await tx.$queryRaw<{ in: number; out: number }[]>`
    SELECT round(coalesce(sum(m.amount) FILTER (WHERE m.amount > 0), 0) * 100)::float8 AS in, round(coalesce(-sum(m.amount) FILTER (WHERE m.amount < 0), 0) * 100)::float8 AS out ${from}`
  return { ...sum, more: rows.length > limit, rows: rows.slice(0, limit).map(({ restricted, ...row }) =>
    restricted && !personnel ? { ...row, description: "Despesa com pessoal", billId: null, actor: "" } : row).map(({ ref, on, at, kind, amount, description, accountId, account, reconciled, entryId, reversed, reversal, billId, actor }) =>
    ({ ref, on, at, kind, amount, description, accountId, account, reconciled, entryId, reversed, reversal, billId, actor })) }
}
export { drawerAccount }
