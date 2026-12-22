import { Prisma } from "../../generated/prisma/client.ts"
import { financialDate } from "../../src/finance.ts"
import { noAccount, type Receivable, type ReceivableFilter, type ReceivablePage, type ReceivableTotals, type ReceivableView, type SettlementCommand, type SettlementPage } from "../../src/receivables.ts"
import { money } from "../../src/ticketLabels.ts"
import { db } from "../db.ts"
import { repeated } from "../once.ts"
import { PaymentError } from "./config.ts"

type Tx = Prisma.TransactionClient
type By = { actor: string; deviceId: string }
const pageSize = 100

// One line per payment with what its provider owes now. Refunds are added up first, so several never multiply a payment.
const worth = Prisma.sql`SELECT p.id, p."orderId", p."paidAt", p.method, p."methodName", p.category, p."terminalId", p."terminalName", p."accountId", p."accountName", p."settlesOn",
    p.amount, p.fee, coalesce(r.refund, 0) AS refunded, p.amount - coalesce(r.refund, 0) - p.fee + coalesce(r.back, 0) AS net
  FROM "Payment" p LEFT JOIN (SELECT "paymentId", sum(refund) AS refund, sum("feeRefund") AS back FROM "OrderCorrection" WHERE "paymentId" IS NOT NULL GROUP BY 1) r ON r."paymentId" = p.id
  WHERE p."settlesOn" IS NOT NULL AND p."reversedAt" IS NULL`
// Not yet reconciled. A payment refunded whole with its fee returned is worth nothing to either side.
const open = Prisma.sql`SELECT * FROM (${worth}) w WHERE net <> 0 AND NOT EXISTS (SELECT FROM "SettlementItem" i WHERE i."paymentId" = w.id AND i.active)`

function conditions({ method, terminal, account, from, to }: ReceivableFilter) {
  return Prisma.join([Prisma.sql`true`, ...(method ? [Prisma.sql`method = ${method}`] : []), ...(terminal ? [Prisma.sql`"terminalId" = ${terminal}`] : []),
    ...(account ? [account === noAccount ? Prisma.sql`"accountId" IS NULL` : Prisma.sql`"accountId" = ${account}`] : []),
    ...(from ? [Prisma.sql`"settlesOn" >= ${from}::date`] : []), ...(to ? [Prisma.sql`"settlesOn" <= ${to}::date`] : [])], " AND ")
}
const span = (view: ReceivableView, today: string) => view === "overdue" ? Prisma.sql`"settlesOn" < ${today}::date`
  : view === "today" ? Prisma.sql`"settlesOn" = ${today}::date` : Prisma.sql`"settlesOn" > ${today}::date`

export async function receivableTotals(filter: ReceivableFilter = {}, tx: Tx | typeof db = db): Promise<Record<ReceivableView, ReceivableTotals>> {
  const today = financialDate(Date.now())
  const rows = await tx.$queryRaw<(ReceivableTotals & { view: ReceivableView })[]>`
    SELECT CASE WHEN "settlesOn" < ${today}::date THEN 'overdue' WHEN "settlesOn" = ${today}::date THEN 'today' ELSE 'upcoming' END AS view,
      count(*)::int AS count, round(sum(amount - refunded) * 100)::float8 AS gross, round(sum(amount - refunded - net) * 100)::float8 AS fees, round(sum(net) * 100)::float8 AS net
    FROM (${open}) o WHERE ${conditions(filter)} GROUP BY 1`
  const find = (view: ReceivableView) => { const { count = 0, gross = 0, fees = 0, net = 0 } = rows.find(r => r.view === view) ?? {}; return { count, gross, fees, net } }
  return { overdue: find("overdue"), today: find("today"), upcoming: find("upcoming") }
}

async function rowsOf(view: ReceivableView | null, filter: ReceivableFilter, limit: number, offset: number) {
  const today = financialDate(Date.now())
  return db.$queryRaw<Receivable[]>`
    SELECT o.id, ord.number AS "order", to_char(o."paidAt", 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "paidAt", method, "methodName" AS name, category::text AS category,
      "terminalName" AS terminal, "accountId", "accountName" AS account, round(amount * 100)::float8 AS gross, round(refunded * 100)::float8 AS refunded,
      round((amount - refunded - net) * 100)::float8 AS fee, round(net * 100)::float8 AS net, to_char("settlesOn", 'YYYY-MM-DD') AS "settlesOn"
    FROM (${open}) o LEFT JOIN "Order" ord ON ord.id = o."orderId"
    WHERE ${conditions(filter)} AND ${view ? span(view, today) : Prisma.sql`true`}
    ORDER BY "settlesOn", o.id LIMIT ${limit} OFFSET ${offset}`
}

export async function receivables(view: ReceivableView, filter: ReceivableFilter, offset = 0): Promise<ReceivablePage> {
  const rows = await rowsOf(view, filter, pageSize + 1, offset)
  const named = { select: { id: true, name: true }, orderBy: [{ position: "asc" as const }, { id: "asc" as const }] }
  return { today: financialDate(Date.now()), totals: await receivableTotals(filter), rows: rows.slice(0, pageSize), more: rows.length > pageSize, filters: {
    methods: await db.paymentMethod.findMany({ ...named, where: { payments: { some: { settlesOn: { not: null } } } } }),
    terminals: await db.paymentTerminal.findMany({ ...named, where: { payments: { some: { settlesOn: { not: null } } } } }),
    accounts: await db.paymentAccount.findMany({ ...named, where: { payments: { some: { settlesOn: { not: null } } } } }) } }
}
/** Everything still to arrive, for a spreadsheet. */
export const allReceivables = (filter: ReceivableFilter) => rowsOf(null, filter, 50_000, 0)

const date = (value: Date) => value.toISOString().slice(0, 10)
const units = (value: Prisma.Decimal) => value.times(100).toNumber()

export async function settlements({ account, from, to }: ReceivableFilter, offset = 0): Promise<SettlementPage> {
  const where: Prisma.SettlementWhereInput = { ...(account ? { accountId: account === noAccount ? null : account } : {}),
    ...(from || to ? { receivedOn: { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lte: new Date(to) } : {}) } } : {}) }
  const include = { account: { select: { name: true } }, adjustments: { orderBy: { id: "asc" } }, items: { orderBy: { paymentId: "asc" }, include: { payment: {
    select: { id: true, methodName: true, terminalName: true, paidAt: true, amount: true, fee: true, order: { select: { number: true } }, refunds: { select: { refund: true, feeRefund: true } } } } } } } satisfies Prisma.SettlementInclude
  const all = await db.settlement.findMany({ where, include, orderBy: [{ receivedOn: "desc" }, { id: "desc" }] })
  const rows = all.map(row => {
    const payments = row.items.map(({ payment: p }) => ({ id: p.id, order: p.order?.number ?? null, name: p.methodName, terminal: p.terminalName, paidAt: p.paidAt.toISOString(),
      net: units(p.refunds.reduce((sum, r) => sum.minus(r.refund).plus(r.feeRefund ?? 0), p.amount.minus(p.fee ?? 0))) }))
    const due = payments.reduce((sum, p) => sum + p.net, 0)
    const adjustments = row.adjustments.map(a => ({ amount: units(a.amount), on: date(a.adjustedOn), reason: a.reason, actor: a.actor, at: a.createdAt.toISOString() }))
    const received = units(row.received)
    return { id: row.id, accountId: row.accountId, account: row.account?.name ?? null, receivedOn: date(row.receivedOn), note: row.note, actor: row.actor, at: row.createdAt.toISOString(),
      expected: units(row.expected), due, received, adjustments, difference: received + adjustments.reduce((sum, a) => sum + a.amount, 0) - due, payments,
      canceled: row.canceledAt ? { by: row.canceledBy!, reason: row.cancelReason!, at: row.canceledAt.toISOString() } : null }
  })
  const valid = rows.filter(r => !r.canceled)
  return { rows: rows.slice(offset, offset + 50), more: rows.length > offset + 50, totals: {
    received: valid.reduce((sum, r) => sum + r.received + r.adjustments.reduce((s, a) => s + a.amount, 0), 0),
    difference: valid.reduce((sum, r) => sum + r.difference, 0), open: valid.filter(r => r.difference !== 0).length } }
}

/** Records what arrived at the restaurant's account. It never touches sales, receipts or the drawer. */
export function changeSettlement(command: SettlementCommand, by: By) {
  const { requestId, ...content } = command
  const text = ("reason" in command ? command.reason : command.note).trim()
  if (text.length > 240) throw new PaymentError("Use até 240 caracteres.")
  if (command.action !== "settle" && !text) throw new PaymentError("Informe o motivo.")
  return db.$transaction(async tx => {
    if (await repeated(tx, requestId, by, content)) return
    const today = financialDate(Date.now())
    const record = (action: string, target: string, detail: string) => tx.managementEvent.create({ data: { ...by, action, target, detail } })
    const br = (day: string) => day.split("-").reverse().join("/")
    if (command.action === "settle") {
      const ids = [...new Set(command.paymentIds)].sort((a, b) => a - b)
      if (!ids.length || ids.length > 500) throw new PaymentError("Escolha de 1 a 500 recebimentos.")
      if (command.receivedOn > today) throw new PaymentError("A data do depósito não pode ser futura.")
      await tx.$queryRaw`SELECT id FROM "Payment" WHERE id = ANY(${ids}) ORDER BY id FOR UPDATE`
      const rows = await tx.$queryRaw<{ id: number; accountId: string | null; accountName: string | null; net: Prisma.Decimal; paidOn: string }[]>`
        SELECT id, "accountId", "accountName", net, to_char("paidAt" AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD') AS "paidOn" FROM (${open}) o WHERE id = ANY(${ids}) ORDER BY id`
      if (rows.length !== ids.length) throw new PaymentError("Alguns recebimentos já foram conciliados ou estornados. Atualize a lista.")
      if (new Set(rows.map(r => r.accountId)).size > 1) throw new PaymentError("Concilie uma conta de cada vez.")
      if (rows.some(r => r.paidOn > command.receivedOn)) throw new PaymentError("O depósito não pode ser anterior ao recebimento do cliente.")
      const expected = rows.reduce((sum, r) => sum.plus(r.net), new Prisma.Decimal(0))
      if (units(expected) !== command.expectedCents) throw new PaymentError("Os valores mudaram. Confira a lista.")
      if (command.receivedCents !== command.expectedCents && !text) throw new PaymentError("Explique a diferença.")
      const row = await tx.settlement.create({ data: { ...by, accountId: rows[0].accountId, receivedOn: new Date(command.receivedOn), expected, note: text,
        received: new Prisma.Decimal(command.receivedCents).div(100), items: { create: rows.map(r => ({ paymentId: r.id, expected: r.net })) } } })
      await record("Recebimentos conciliados", "Conciliação " + row.id, [`${rows.length} recebimentos`, rows[0].accountName ?? "Sem conta", "esperado " + money(expected.toNumber()),
        "recebido " + money(command.receivedCents / 100), br(command.receivedOn), text].filter(Boolean).join(" · "))
      return
    }
    await tx.$queryRaw`SELECT id FROM "Settlement" WHERE id = ${command.id} FOR UPDATE`
    const row = await tx.settlement.findUnique({ where: { id: command.id }, include: { adjustments: true } })
    if (!row || row.canceledAt) throw new PaymentError("Conciliação indisponível ou já desfeita.")
    if (command.action === "adjust") {
      if (command.on > today) throw new PaymentError("Use a data em que o valor entrou ou saiu.")
      const total = row.adjustments.reduce((sum, a) => sum + units(a.amount), units(row.received)) + command.amountCents
      if (total < 0) throw new PaymentError("O ajuste passa do valor recebido.")
      const amount = new Prisma.Decimal(command.amountCents).div(100)
      await tx.settlementAdjustment.create({ data: { ...by, settlementId: row.id, amount, adjustedOn: new Date(command.on), reason: text } })
      await record("Conciliação ajustada", "Conciliação " + row.id, [money(amount.toNumber()), br(command.on), text].join(" · "))
      return
    }
    // The payments go back to the list and may be reconciled again. This record stays.
    await tx.settlementItem.updateMany({ where: { settlementId: row.id }, data: { active: false } })
    await tx.settlement.update({ where: { id: row.id }, data: { canceledAt: new Date(), canceledBy: by.actor, cancelReason: text } })
    await record("Conciliação desfeita", "Conciliação " + row.id, text)
  })
}
