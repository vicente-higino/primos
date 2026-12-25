import type { Alert, CheckItem, ClosingRow, ClosingTotals, ClosingView, Overview } from "../../src/financial/reports.ts"
import { addMonths, monthEnd, monthName, monthStart } from "../../src/financial/model.ts"
import { dateLabel } from "../../src/finance.ts"
import { addDays } from "../../src/payments.ts"
import { money } from "../../src/ticketLabels.ts"
import { db } from "../db.ts"
import { creditAccounts } from "../payments/credit.ts"
import { receivableTotals } from "../payments/receivables.ts"
import { by, check, date, dayOf, lockPeriods, record, settings, text, today, units, type Operator, type Tx } from "./common.ts"
import { installmentPage, installments } from "./bills.ts"
import { cashFlow } from "./cashflow.ts"
import { stockValue } from "./cmv.ts"
import { courierDebts } from "./loans.ts"
import { balances } from "./movements.ts"
import { budget } from "./planning.ts"
import { inSnapshot, statement } from "./result.ts"
import { waiting } from "./reconcile.ts"
import { looseCash } from "./setup.ts"

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** Each block only for those who may open what is behind it. Warnings lead to the records they count. */
export async function overview(who: Operator): Promise<Overview> {
  const { access } = who, now = today(), month = monthStart(now), values = await settings()
  const [money1, results, costs, sees] = [access["finance.balances"], access["finance.results"], access["finance.costs"], access["finance.personnel"]]
  const pay = (await installmentPage({ receivable: false, view: "open" }, sees, 1)).summary, get = (await installmentPage({ receivable: true, view: "open" }, sees, 1)).summary
  const deposits = await receivableTotals({ to: addDays(now, 7) }), debts = access["credit.view"] || access["credit.manage"] || access["finance.view"] ? await creditAccounts() : null
  const sum = (s: { count: number; open: number }) => ({ count: s.count, cents: s.open })
  return inSnapshot(async tx => {
    const current = await statement(month, now, access, null, tx), day = await statement(now, now, access, null, tx)
    const flow = access["finance.view"] ? await cashFlow(now, addDays(now, 30), {}, tx, sees) : null
    const accounts = await tx.paymentAccount.findMany({ where: { inFunds: true, archivedAt: null } }), held = await balances(now, tx), known = accounts.filter(a => held.has(a.id)), funds = known.reduce((total, a) => total + held.get(a.id)!.balance, 0)
    const goals = access["finance.budgets"] || results ? (await budget(month, access, tx)).rows.filter(r => (results || !["result"].includes(r.kind)) && (costs || r.kind !== "cmvPercent") && (money1 || r.kind !== "reserve")) : []
    const alerts: Alert[] = [], add = (key: string, tone: Alert["tone"], message: string, link: Alert["link"], cents?: number) => { alerts.push({ key, tone, text: message, link, cents }) }
    if (pay.overdue.count) add("overdue", "danger", plural(pay.overdue.count, "conta vencida", "contas vencidas"), "payable-overdue", pay.overdue.open)
    if (flow?.negativeOn && money1) add("negative", "danger", "Saldo projetado negativo em " + dateLabel(flow.negativeOn), "flow", flow.lowest?.balance)
    if (pay.today.count) add("today", "warning", plural(pay.today.count, "conta vence hoje", "contas vencem hoje"), "payable-today", pay.today.open)
    const week = pay.week.open - pay.today.open
    if (week > 0) add("week", "info", `A pagar até ${dateLabel(addDays(now, 7)).slice(0, 5)}`, "payable-week", week)
    if (deposits.overdue.count) add("deposits", "warning", plural(deposits.overdue.count, "repasse atrasado", "repasses atrasados"), "deposits", deposits.overdue.net)
    const coming = deposits.today.net + deposits.upcoming.net + get.week.open
    if (coming > 0) add("coming", "info", "A receber nos próximos 7 dias", deposits.today.net + deposits.upcoming.net > 0 ? "deposits" : "receivable", coming)
    if (get.overdue.count) add("late", "warning", plural(get.overdue.count, "recebimento vencido", "recebimentos vencidos"), "receivable", get.overdue.open)
    const late = debts?.reduce((total, d) => total + d.overdue, 0) ?? 0
    if (late) add("credit", "warning", "Fiado vencido", "credit", late)
    for (const goal of goals) if (goal.state === "over" || (goal.state === "warn" && goal.kind !== "result")) add("goal" + goal.kind + goal.ref, goal.state === "over" ? "danger" : "warning",
      goal.kind === "cmvPercent" ? `CMV de ${(goal.actual! / 100).toLocaleString("pt-BR")}%, meta ${(goal.planned / 100).toLocaleString("pt-BR")}%` : goal.kind === "revenue" ? "Receita abaixo da meta do mês" : goal.kind === "reserve" ? "Reserva de caixa abaixo da meta" : goal.kind === "ticket" ? "Ticket médio abaixo da meta" : `${goal.name}: ${goal.state === "over" ? "acima do limite" : "perto do limite"}`,
      "budget", ["revenue", "reserve"].includes(goal.kind) ? goal.actual! - goal.planned : goal.kind === "cmvPercent" || goal.kind === "ticket" ? undefined : goal.actual!)
    if (access["finance.reconcile"]) { const open = await waiting(tx, now); if (open.lines.count) add("reconcile", "info", plural(open.lines.count, "lançamento do extrato sem conciliação", "lançamentos do extrato sem conciliação"), "reconcile", open.lines.cents) }
    if (money1) {
      const loose = await looseCash(), start = addDays(now, -30), gaps = loose.gaps.filter(g => g.on >= start), moves = loose.loose.filter(l => l.on >= start)
      if (gaps.length + moves.length) add("loose", "warning", plural(gaps.length + moves.length, "movimentação de caixa sem destino", "movimentações de caixa sem destino"), "loose", [...gaps, ...moves].reduce((total, r) => total + Math.abs(r.amount), 0))
      if (known.length < accounts.length) add("accounts", "info", plural(accounts.length - known.length, "conta sem saldo inicial", "contas sem saldo inicial"), "accounts")
    }
    if (access["finance.purchases"]) { const orders = await tx.purchaseOrder.count({ where: { status: "ordered", expectedOn: { lt: date(now) } } }); if (orders + current.gaps.unbilled) add("purchases", "warning", [orders && plural(orders, "entrega atrasada", "entregas atrasadas"), current.gaps.unbilled && plural(current.gaps.unbilled, "compra sem conta a pagar", "compras sem conta a pagar")].filter(Boolean).join(" · "), "purchases") }
    if (costs) {
      const [rise] = await tx.$queryRaw<{ count: number; name: string }[]>`WITH price AS (SELECT m."ingredientId" AS id, m.id AS move, p.total / p.quantity AS price, lag(p.total / p.quantity) OVER (PARTITION BY m."ingredientId" ORDER BY m.id) AS before, m."createdAt" AS at FROM "StockMovement" m JOIN "Purchase" p ON p.id = m."purchaseId" WHERE m.kind = 'receipt')
        SELECT count(DISTINCT x.id)::int AS count, min(i.name) AS name FROM price x JOIN "Ingredient" i ON i.id = x.id WHERE x.at >= ${date(addDays(now, -14))} AND x.before > 0 AND x.price > x.before * (1 + ${values.costRise}::numeric / 100)`
      if (rise.count) add("rise", "warning", rise.count === 1 ? `${rise.name} subiu mais de ${values.costRise}%` : `${rise.count} ingredientes subiram mais de ${values.costRise}%`, "cmv")
    }
    const last = addMonths(month, -1)
    if (access["finance.close"] && !await tx.financeClosing.count({ where: { month: date(last), reopenedAt: null } }) && await tx.payment.count({ where: { paidAt: { gte: date(last), lt: date(month) } } })) add("closing", "info", `${monthName(last)} ainda não foi fechado`, "closing")
    const order = { danger: 0, warning: 1, info: 2 }
    return { today: now, month, salesToday: day.totals.net, salesMonth: current.totals.net, funds: money1 && known.length ? funds : null, missingAccounts: money1 ? accounts.length - known.length : 0, payable: { overdue: sum(pay.overdue), today: sum(pay.today), week: sum(pay.week) },
      receivable: { week: { count: deposits.today.count + deposits.upcoming.count + get.week.count, cents: coming }, overdue: { count: deposits.overdue.count + get.overdue.count, cents: deposits.overdue.net + get.overdue.open } }, credit: debts && { total: debts.reduce((total, d) => total + Math.max(0, d.balance), 0), overdue: late },
      totals: results ? current.totals : null, cmvPercent: (costs || results) && current.totals.net > 0 ? current.totals.cmv / current.totals.net : null, gaps: results || costs ? current.gaps : null, flow: flow && money1 ? { days: flow.days, lowest: flow.lowest, negativeOn: flow.negativeOn } : null, goals, alerts: alerts.sort((a, b) => order[a.tone] - order[b.tone]) }
  })
}

// ---- Monthly closing

async function closingTotals(tx: Tx, month: string, access: Operator["access"]): Promise<{ totals: ClosingTotals; gaps: ClosingView["gaps"] }> {
  const end = monthEnd(month), { totals, gaps } = await statement(month, end, access, null, tx), held = await balances(end, tx)
  const accounts = (await tx.paymentAccount.findMany({ orderBy: { position: "asc" } })).filter(a => held.has(a.id) && a.openingOn && dayOf(a.openingOn) <= end).map(a => ({ id: a.id, name: a.name, balance: held.get(a.id)!.balance, inFunds: a.inFunds }))
  // As it stood on the last day: only payments made by then lower a bill.
  const [open] = await tx.$queryRaw<{ payable: number; receivable: number }[]>`SELECT round(coalesce(sum(left_over) FILTER (WHERE NOT receivable), 0) * 100)::float8 AS payable, round(coalesce(sum(left_over) FILTER (WHERE receivable), 0) * 100)::float8 AS receivable FROM (
    SELECT b.receivable, i.amount - coalesce((SELECT sum(p.settled) FROM "BillPayment" p WHERE p."installmentId" = i.id AND p."on" <= ${end}::date), 0) AS left_over FROM "BillInstallment" i JOIN "Bill" b ON b.id = i."billId" WHERE b."canceledAt" IS NULL AND b."loanId" IS NULL AND b."competenceOn" <= ${end}::date) x`
  const [owed] = await tx.$queryRaw<{ cents: number }[]>`SELECT round((coalesce((SELECT sum(principal) FROM "Loan" WHERE "canceledAt" IS NULL AND "startedOn" <= ${end}::date), 0) - coalesce((SELECT sum(p.settled * s.amount / b.total) FROM "BillPayment" p JOIN "BillInstallment" i ON i.id = p."installmentId"
    JOIN "Bill" b ON b.id = i."billId" JOIN "BillSplit" s ON s."billId" = b.id AND s.line = 'outside' WHERE b."loanId" IS NOT NULL AND b."canceledAt" IS NULL AND p."on" <= ${end}::date), 0)) * 100)::float8 AS cents`
  const [credit] = await tx.$queryRaw<{ cents: number }[]>`SELECT round(coalesce(sum(amount), 0) * 100)::float8 AS cents FROM "CreditEntry" WHERE ("createdAt" AT TIME ZONE 'America/Sao_Paulo')::date <= ${end}::date`
  const [waste] = await tx.$queryRaw<{ cents: number }[]>`SELECT round(coalesce(sum(-delta * "unitCost"), 0) * 100)::float8 AS cents FROM "StockMovement" WHERE kind IN ('waste', 'spoilage') AND ("createdAt" AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN ${month}::date AND ${end}::date`
  return { gaps, totals: { ...totals, funds: accounts.filter(a => a.inFunds).reduce((sum, a) => sum + a.balance, 0), accounts: accounts.map(({ id, name, balance }) => ({ id, name, balance })), payable: open.payable, receivable: open.receivable, credit: credit.cents, waste: waste.cents,
    stock: await stockValue(tx, end), loans: owed.cents } }
}

async function checks(tx: Tx, month: string, gaps: ClosingView["gaps"]): Promise<CheckItem[]> {
  const end = monthEnd(month), [one] = await tx.$queryRaw<{ shifts: number; overdue: number; overdueCents: number; loose: number; stock: number; uncounted: number; pending: number; credit: number }[]>`
    SELECT (SELECT count(*)::int FROM "CashShift" WHERE "closedAt" IS NULL AND ("openedAt" AT TIME ZONE 'America/Sao_Paulo')::date <= ${end}::date) AS shifts,
      (SELECT count(*)::int FROM (${installments}) x WHERE NOT canceled AND NOT receivable AND settled < amount AND "dueOn" <= ${end}::date) AS overdue, (SELECT round(coalesce(sum(amount - settled), 0) * 100)::float8 FROM (${installments}) x WHERE NOT canceled AND NOT receivable AND settled < amount AND "dueOn" <= ${end}::date) AS "overdueCents",
      (SELECT count(*)::int FROM "Bill" WHERE estimated AND "canceledAt" IS NULL AND "competenceOn" BETWEEN ${month}::date AND ${end}::date) AS pending, (SELECT count(*)::int FROM "Ingredient" WHERE tracked AND "archivedAt" IS NULL AND ("onHand" < 0 OR "onHand" < reserved)) AS stock,
      (SELECT count(*)::int FROM "Ingredient" i WHERE tracked AND "archivedAt" IS NULL AND NOT EXISTS (SELECT FROM "StockMovement" m WHERE m."ingredientId" = i.id AND m.kind IN ('count', 'opening') AND m."createdAt" >= ${month}::date)) AS uncounted, 0 AS loose, 0 AS credit`
  const deposits = await receivableTotals({ to: end }, tx), bank = await waiting(tx, end), cash = await looseCash(), inMonth = [...cash.gaps, ...cash.loose].filter(r => r.on >= month && r.on <= end), debts = await creditAccounts(tx), couriers = (await courierDebts(tx)).filter(c => c.open > 0)
  const late = [deposits.overdue, deposits.today, deposits.upcoming], unbilled = await tx.purchaseReceipt.count({ where: { bill: null, value: { gt: 0 }, receivedOn: { gte: date(month), lte: date(end) } } })
  const item = (key: string, label: string, count: number, link: CheckItem["link"], cents: number | null = null): CheckItem => ({ key, label, count, cents, link })
  return [item("shifts", "Turnos abertos", one.shifts, "shifts"), item("deposits", "Repasses a confirmar", late.reduce((a, d) => a + d.count, 0), "deposits", late.reduce((a, d) => a + d.net, 0)), item("bills", "Contas vencidas em aberto", one.overdue, "payable-overdue", one.overdueCents),
    item("bank", "Lançamentos do extrato sem conciliação", bank.lines.count, "reconcile", bank.lines.cents), item("movements", "Movimentações bancárias não conferidas", bank.movements.count, "reconcile", bank.movements.cents), item("purchases", "Compras recebidas sem conta a pagar", gaps.unbilled + unbilled, "purchases"),
    item("stock", "Ingredientes com saldo negativo ou menor que as reservas", one.stock, "stock"), item("uncounted", "Ingredientes sem contagem no mês", one.uncounted, "stock"), item("costs", "Movimentos de estoque sem custo", gaps.uncosted, "cmv"), item("recipes", "Pedidos sem consumo no estoque", gaps.withoutStock, "cmv"),
    item("credit", "Clientes com fiado em aberto", debts.filter(d => d.balance > 0).length, "credit", debts.reduce((a, d) => a + Math.max(0, d.balance), 0)), item("loose", "Dinheiro do caixa sem destino", inMonth.length, "loose", inMonth.reduce((a, r) => a + Math.abs(r.amount), 0)),
    item("estimated", "Contas com valor estimado", one.pending, "payable-week"), item("couriers", "Entregadores a pagar", couriers.length, "couriers", couriers.reduce((a, c) => a + c.open, 0)), item("fees", "Recebimentos sem taxa cadastrada", gaps.unknownFees, "deposits")]
}

const present = (row: Awaited<ReturnType<typeof db.financeClosing.findFirstOrThrow>>): ClosingRow => ({ id: row.id, month: dayOf(row.month), actor: row.actor, at: row.createdAt.toISOString(), notes: row.notes, totals: row.totals as unknown as ClosingTotals, warnings: row.warnings as unknown as CheckItem[],
  reopened: row.reopenedAt ? { by: row.reopenedBy!, reason: row.reopenReason!, at: row.reopenedAt.toISOString() } : null })

export async function closingView(month: string, who: Operator): Promise<ClosingView> {
  return inSnapshot(async tx => {
    const { totals, gaps } = await closingTotals(tx, month, who.access), rows = await tx.financeClosing.findMany({ orderBy: { id: "desc" }, take: 60 }), closed = rows.find(r => !r.reopenedAt && dayOf(r.month) === month)
    const first = await tx.payment.findFirst({ orderBy: { paidAt: "asc" }, select: { paidAt: true } }), months: string[] = [], last = addMonths(monthStart(today()), -1)
    for (let m = last, stop = first ? monthStart(dayOf(first.paidAt)) : last; m >= stop && months.length < 36; m = addMonths(m, -1)) months.push(m)
    return { month, months: months.length ? months : [last], checks: await checks(tx, month, gaps), totals, gaps, closed: closed ? present(closed) : null, history: rows.map(present), canClose: month < monthStart(today()) && who.access["finance.close"] }
  })
}

export async function closeMonth(tx: Tx, who: Operator, input: { month: string; notes: string; expectedCents: number }) {
  await lockPeriods(tx)
  check(input.month < monthStart(today()), "Feche o mês depois que ele terminar.")
  check(who.access["finance.personnel"], "Para fechar o mês é preciso ver todas as despesas, inclusive as de pessoal.")
  check(!await tx.financeClosing.count({ where: { month: date(input.month), reopenedAt: null } }), "Este mês já está fechado.")
  const { totals, gaps } = await closingTotals(tx, input.month, who.access)
  check(totals.result === input.expectedCents, "Os valores do mês mudaram. Confira antes de fechar.")
  const warnings = (await checks(tx, input.month, gaps)).filter(c => c.count > 0)
  await tx.financeClosing.create({ data: { ...by(who), month: date(input.month), totals, warnings, notes: input.notes.trim().slice(0, 1000) } })
  await record(tx, who, "Mês fechado", monthName(input.month), [warnings.length + " avisos", text(input.notes)].filter(Boolean).join(" · "))
}
export async function reopenMonth(tx: Tx, who: Operator, month: string, reason: string) {
  await lockPeriods(tx)
  check(text(reason), "Informe o motivo.")
  const { count } = await tx.financeClosing.updateMany({ where: { month: date(month), reopenedAt: null }, data: { reopenedAt: new Date(), reopenedBy: who.actor, reopenReason: text(reason).slice(0, 240) } })
  check(count, "Este mês não está fechado.")
  await record(tx, who, "Mês reaberto", monthName(month), text(reason))
}
export { money, units }
