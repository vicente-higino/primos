import { Prisma } from "../../generated/prisma/client.ts"
import { share } from "../../src/analysis.ts"
import { creditSummary } from "../../src/credit.ts"
import { creditDays, daysBetween, equalParts, type CashClass } from "../../src/financial/model.ts"
import { salesForecast, type CashFlow, type FlowDay, type FlowGroup, type FlowItem, type SalesDay } from "../../src/financial/reports.ts"
import { addDays } from "../../src/payments.ts"
import { dayOf, settings, today, units, type Tx } from "./common.ts"
import { installments } from "./bills.ts"
import { courierDebts } from "./loans.ts"
import { balances, counted } from "./movements.ts"

export async function salesDays(from: string, to: string, tx: Tx): Promise<SalesDay[]> {
  return tx.$queryRaw<SalesDay[]>`
    SELECT to_char(day, 'YYYY-MM-DD') AS day, round(sum(amount) * 100)::float8 AS net, count(DISTINCT "orderId")::int AS orders FROM (
      SELECT ("paidAt" AT TIME ZONE 'America/Sao_Paulo')::date AS day, amount, "orderId" FROM "Payment" WHERE "reversedAt" IS NULL AND "orderId" IS NOT NULL AND "paidAt" >= ${from}::date::timestamp AT TIME ZONE 'America/Sao_Paulo' AND "paidAt" < (${to}::date + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo'
      UNION ALL SELECT ("createdAt" AT TIME ZONE 'America/Sao_Paulo')::date, -refund, NULL FROM "OrderCorrection" WHERE "paymentId" IS NOT NULL AND "createdAt" >= ${from}::date::timestamp AT TIME ZONE 'America/Sao_Paulo' AND "createdAt" < (${to}::date + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo') x
    GROUP BY day ORDER BY day`
}

export type FlowFilter = { /** False without finance.personnel: payroll then enters totals only, never a filtered view that would single it out. */ sees?: boolean; account?: string; category?: string; center?: string; forecast?: boolean; variableRate?: number | null }

/** What is agreed and not settled yet. Overdue bills and deposits count today: they are still due. */
export async function commitments(tx: Tx, until: string, filter: FlowFilter): Promise<{ items: FlowItem[]; overdueCredit: number }> {
  const now = today(), narrowed = !!(filter.category || filter.center)
  const bills = await tx.$queryRaw<{ id: number; due: string; cents: number; receivable: boolean; description: string; party: string; restricted: boolean; estimated: boolean; scheduled: string | null }[]>`
    SELECT x."billId" AS id, to_char(x."dueOn", 'YYYY-MM-DD') AS due, round((x.amount - x.settled) * ${narrowed ? Prisma.sql`coalesce((SELECT sum(s.amount) FROM "BillSplit" s WHERE s."billId" = x."billId"
        AND ${filter.category ? Prisma.sql`s."categoryId" IN (SELECT id FROM "FinanceCategory" WHERE id = ${filter.category} OR "parentId" = ${filter.category})` : Prisma.sql`true`} AND ${filter.center ? Prisma.sql`s."costCenterId" = ${filter.center}` : Prisma.sql`true`}), 0) / (SELECT total FROM "Bill" b WHERE b.id = x."billId")` : Prisma.sql`1`} * 100)::float8 AS cents,
      x.receivable, x.description, x.party, x.restricted, x.estimated, to_char(x."scheduledOn", 'YYYY-MM-DD') AS scheduled
    FROM (${installments}) x WHERE NOT x.canceled AND x.settled < x.amount AND ${narrowed && filter.sees === false ? Prisma.sql`NOT x.restricted` : Prisma.sql`true`} AND coalesce(x."scheduledOn", x."dueOn") <= ${until}::date AND ${filter.account ? Prisma.sql`x."scheduledId" = ${filter.account}` : Prisma.sql`true`}`
  const items: FlowItem[] = bills.filter(b => b.cents).map(b => { const on = b.scheduled ?? b.due
    return { on: on < now ? now : on, due: b.due, cents: b.receivable ? b.cents : -b.cents, label: b.restricted ? "Despesa com pessoal" : [b.description, b.party].filter(Boolean).join(" · "), kind: b.receivable ? "receivable" : "bill", id: b.restricted ? null : b.id, estimated: b.estimated, scheduled: !!b.scheduled } })
  if (narrowed) return { items, overdueCredit: 0 }
  const deposits = await tx.$queryRaw<{ due: string; cents: number; count: number; account: string | null }[]>`
    SELECT to_char(p."settlesOn", 'YYYY-MM-DD') AS due, round(sum(p.net - coalesce(r.back, 0)) * 100)::float8 AS cents, count(*)::int AS count, max(p."accountName") AS account FROM "Payment" p
      LEFT JOIN (SELECT "paymentId", sum(refund - coalesce("feeRefund", 0)) AS back FROM "OrderCorrection" WHERE "paymentId" IS NOT NULL GROUP BY 1) r ON r."paymentId" = p.id
    WHERE p."settlesOn" <= ${until}::date AND p."reversedAt" IS NULL AND NOT EXISTS (SELECT FROM "SettlementItem" i WHERE i."paymentId" = p.id AND i.active) AND ${filter.account ? Prisma.sql`p."accountId" = ${filter.account}` : Prisma.sql`true`}
    GROUP BY p."settlesOn", p."accountId"`
  for (const d of deposits) if (d.cents) items.push({ on: d.due < now ? now : d.due, due: d.due, cents: d.cents, label: `Repasses · ${d.count} recebimentos${d.account ? " · " + d.account : ""}`, kind: "receivable", id: null, estimated: false, scheduled: false })
  if (filter.account) return { items, overdueCredit: 0 }
  // Fiado by due date, after what was already paid is taken from the oldest purchase. What is overdue has no date to plan with.
  let overdueCredit = 0
  for (const account of await tx.creditAccount.findMany({ include: { customer: { select: { name: true } }, entries: { orderBy: { id: "asc" } } } })) {
    const entries = account.entries.map(e => ({ kind: e.kind, amount: units(e.amount), paymentId: e.paymentId, dueOn: e.dueOn && dayOf(e.dueOn) }))
    const { overdue } = creditSummary(entries, 0, now)
    overdueCredit += overdue
    let before = overdue
    for (const due of [...new Set(entries.flatMap(e => e.kind === "sale" && e.dueOn && e.dueOn >= now ? e.dueOn : []))].sort()) {
      const until1 = creditSummary(entries, 0, addDays(due, 1)).overdue
      if (until1 > before && due <= until) items.push({ on: due, due, cents: until1 - before, label: "Fiado · " + account.customer.name, kind: "credit", id: account.customerId, estimated: false, scheduled: false })
      before = Math.max(before, until1)
    }
  }
  for (const debt of await courierDebts(tx)) if (debt.open > 0) items.push({ on: now, due: now, cents: -debt.open, label: "Entregadores · entregas a pagar", kind: "courier", id: null, estimated: false, scheduled: false })
  // Ordered and not delivered. The bill comes with the goods.
  for (const order of await tx.purchaseOrder.findMany({ where: { status: "ordered" }, include: { supplier: { select: { name: true } }, lines: { select: { landed: true, received: true, packs: true, perPack: true, closed: true } } } })) {
    const left = order.lines.reduce((sum, l) => sum + (l.closed || !l.landed ? 0 : Math.round(units(l.landed) * (1 - l.received.div(l.packs.mul(l.perPack)).toNumber()))), 0)
    if (left <= 0) continue
    const arrives = order.expectedOn && dayOf(order.expectedOn) > now ? dayOf(order.expectedOn) : now, dates = creditDays(arrives, order.termDays), parts = equalParts(left, dates.length)
    for (const [i, on] of dates.entries()) if (on <= until) items.push({ on, due: on, cents: -parts[i], label: `Compra #${order.id} · ${order.supplier?.name ?? ""}`, kind: "purchase", id: order.id, estimated: true, scheduled: false })
  }
  return { items, overdueCredit }
}

const labels: Record<string, [string, CashClass]> = { payment: ["Recebido de clientes", "operating"], refund: ["Devolvido a clientes", "operating"], settlement: ["Repasses de operadoras", "operating"], settleAdjust: ["Ajustes de repasses", "operating"], cash: ["Sangrias e suprimentos sem destino", "operating"],
  closing: ["Diferenças de caixa", "operating"], float: ["Diferenças na abertura do caixa", "operating"], transfer: ["Transferências com contas fora do consolidado", "operating"], adjustment: ["Ajustes de saldo", "operating"], supplier: ["Devolvido por fornecedores", "operating"],
  loan: ["Empréstimos recebidos", "financing"], owner: ["Sócios", "financing"], courier: ["Entregadores", "operating"] }

/** Confirmed days from the ledger, then commitments from today on. The sales forecast is a separate line and never enters the balance. */
export async function cashFlow(from: string, to: string, filter: FlowFilter, tx: Tx, sees = true): Promise<CashFlow> {
  filter = { ...filter, sees }
  const now = today(), narrowed = !!(filter.category || filter.center)
  const accounts = await tx.paymentAccount.findMany({ where: filter.account ? { id: filter.account } : { inFunds: true, archivedAt: null }, select: { id: true, openingOn: true, opening: true } })
  const ids = accounts.filter(a => a.openingOn).map(a => a.id)
  const start = await balances(addDays(from, -1), tx)
  // An account that begins inside the period brings its opening balance on that day.
  const opening = ids.reduce((sum, id) => sum + (start.get(id)?.balance ?? 0), 0), begin = await balances(to < now ? to : now, tx)
  const born = new Map<string, number>()
  for (const a of accounts) if (a.openingOn && dayOf(a.openingOn) >= from) { const day = dayOf(a.openingOn); born.set(day, (born.get(day) ?? 0) + (begin.get(a.id)?.opening ?? 0)) }
  const rows = await tx.$queryRaw<{ on: string; kind: string; entry: number | null; in: number; out: number }[]>`
    SELECT to_char(m."on", 'YYYY-MM-DD') AS "on", m.kind, CASE WHEN m.kind = 'bill' THEN m.entry END AS entry, round(coalesce(sum(m.amount) FILTER (WHERE m.amount > 0), 0) * 100)::float8 AS in, round(coalesce(-sum(m.amount) FILTER (WHERE m.amount < 0), 0) * 100)::float8 AS out
    FROM (${counted}) m LEFT JOIN "FinanceEntry" e ON e.id = m.entry AND e.kind = 'transfer'
    WHERE m.account = ANY(${ids}) AND m."on" BETWEEN ${from}::date AND ${to}::date AND NOT (${!filter.account} AND e.id IS NOT NULL AND e."fromId" = ANY(${ids}) AND e."toId" = ANY(${ids})) GROUP BY 1, 2, 3`
  const entries = rows.flatMap(r => r.entry ?? [])
  const splits = new Map<number, { categoryId: string; name: string; cashClass: CashClass; center: string | null; amount: number; parent: string | null }[]>()
  for (const p of await tx.billPayment.findMany({ where: { entryId: { in: entries } }, select: { entryId: true, installment: { select: { bill: { select: { restricted: true, splits: { select: { categoryId: true, categoryName: true, cashClass: true, costCenterId: true, amount: true, category: { select: { parentId: true } } } } } } } } } }))
    splits.set(p.entryId!, p.installment.bill.splits.map(s => ({ categoryId: !sees && p.installment.bill.restricted ? "pessoal" : s.categoryId, name: !sees && p.installment.bill.restricted ? "Pessoal" : s.categoryName, cashClass: s.cashClass, center: s.costCenterId, amount: units(s.amount), parent: s.category.parentId })))
  const actual = new Map<string, { in: number; out: number }>(), groups = new Map<string, FlowGroup>()
  const put = (on: string, key: string, label: string, cashClass: CashClass, incoming: number, outgoing: number) => {
    const day = actual.get(on) ?? { in: 0, out: 0 }, group = groups.get(key) ?? { key, label, cashClass, in: 0, out: 0 }
    actual.set(on, { in: day.in + incoming, out: day.out + outgoing })
    groups.set(key, { ...group, in: group.in + incoming, out: group.out + outgoing })
  }
  for (const r of rows) {
    if (r.kind === "bill" && r.entry && splits.has(r.entry)) {
      const list = splits.get(r.entry)!, weights = list.map(s => s.amount), ins = share(r.in, weights), outs = share(r.out, weights)
      for (const [i, s] of list.entries()) if ((sees || !narrowed || s.categoryId !== "pessoal") && (!filter.category || s.categoryId === filter.category || s.parent === filter.category) && (!filter.center || s.center === filter.center)) put(r.on, "category:" + s.categoryId, s.name, s.cashClass, ins[i], outs[i])
    } else if (!narrowed) { const [label, cashClass] = r.kind === "transfer" && filter.account ? ["Transferências", "operating"] as const : labels[r.kind] ?? [r.kind, "operating"]; put(r.on, r.kind, label, cashClass, r.in, r.out) }
  }
  const { items, overdueCredit } = to >= now ? await commitments(tx, to, filter) : { items: [], overdueCredit: 0 }
  const values = await settings(tx), sales = filter.forecast && !narrowed && !filter.account && to >= now ? salesForecast(await salesDays(addDays(now, -7 * values.historyWeeks), now, tx), now, to, values) : null
  const planned = new Map<string, { in: number; out: number }>()
  for (const item of items) { const day = planned.get(item.on) ?? { in: 0, out: 0 }; planned.set(item.on, item.cents > 0 ? { ...day, in: day.in + item.cents } : { ...day, out: day.out - item.cents }) }
  const guessed = new Map(sales?.days.map(d => [d.day, d.expected]))
  // Today's takings are already partly in the accounts; the forecast starts tomorrow.
  guessed.delete(now)
  const days: FlowDay[] = []
  let balance = narrowed ? 0 : opening, estimated = balance
  for (let i = 0, span = daysBetween(from, to); i <= span; i++) {
    const day = addDays(from, i), a = actual.get(day) ?? { in: 0, out: 0 }, p = planned.get(day) ?? { in: 0, out: 0 }, guess = guessed.get(day) ?? 0
    const spend = filter.variableRate ? Math.round(guess * filter.variableRate) : 0
    const change = (narrowed ? 0 : born.get(day) ?? 0) + a.in - a.out + p.in - p.out
    balance += change
    estimated += change + guess - spend
    days.push({ day, in: a.in, out: a.out, expectedIn: p.in, expectedOut: p.out, estimatedIn: guess, estimatedOut: spend, balance, estimated })
  }
  const ahead = narrowed ? [] : days.filter(d => d.day >= now), lowest = ahead.length ? ahead.reduce((a, b) => b.balance < a.balance ? b : a) : null
  return { from, to, today: now, opening: narrowed ? 0 : opening, started: narrowed ? 0 : [...born.values()].reduce((a, b) => a + b, 0), closing: balance, days, groups: [...groups.values()].filter(g => g.in || g.out).sort((a, b) => b.in + b.out - a.in - a.out), items: items.sort((a, b) => a.on.localeCompare(b.on) || a.cents - b.cents).slice(0, 500),
    lowest: lowest && { day: lowest.day, balance: lowest.balance }, negativeOn: ahead.find(d => d.balance < 0)?.day ?? null, missingAccounts: accounts.length - ids.length, overdueCredit, forecast: !!sales?.enough }
}
