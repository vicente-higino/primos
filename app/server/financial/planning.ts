import { monthEnd, monthStart, addMonths, daysBetween } from "../../src/financial/model.ts"
import { isGoal, salesForecast, targetKinds, targetState, type BreakEvenBase, type BudgetView, type ForecastReport, type Scenario, type TargetKind, type TargetRow } from "../../src/financial/reports.ts"
import type { Access } from "../../src/permissions.ts"
import { addDays } from "../../src/payments.ts"
import { money } from "../../src/ticketLabels.ts"
import { stockForecast } from "../forecast.ts"
import { check, date, dayOf, record, reais, settings, today, units, type Operator, type Tx } from "./common.ts"
import { cashFlow, salesDays } from "./cashflow.ts"
import { balances } from "./movements.ts"
import { statement } from "./result.ts"

const openDays = (rows: { net: number }[]) => rows.filter(d => d.net > 0).length

/** Monthly base from a period: fixed expenses and sales by 30.4 days when it is not whole months. */
export async function breakEvenBase(from: string, to: string, access: Access, tx: Tx): Promise<BreakEvenBase> {
  const { totals, gaps, rows } = await statement(from, to, access, null, tx), days = daysBetween(from, to) + 1, sales = await salesDays(from, to, tx)
  const whole = from.endsWith("-01") && to === monthEnd(to), months = whole ? Math.round(days / 30.44) : days / 30.44, open = openDays(sales), now = today()
  const child = (group: string, key: string) => Math.abs(rows.find(r => r.key === group)?.children?.find(c => c.key === key)?.cents ?? 0), monthly = (cents: number) => Math.round(cents / months)
  const fees = child("variable", "taxas-cartao") + child("variable", "repasses"), delivery = child("variable", "motoboys-entrega")
  const [month] = [await statement(monthStart(now), now, access, null, tx)]
  return { from, to, days, openDays: open, totals, gaps, month: monthStart(now), actual: month.totals.net, base: { revenue: monthly(totals.net), orders: monthly(totals.orders), ingredients: monthly(totals.cmv), fees: monthly(fees), delivery: monthly(delivery), otherVariable: monthly(totals.variable - fees - delivery),
    fixed: monthly(totals.fixed - totals.financial), goal: 0, days: Math.max(1, Math.round(open / months)) } }
}

export async function saveTargets(tx: Tx, who: Operator, month: string, rows: { kind: TargetKind; ref: string; cents: number | null }[]) {
  for (const row of rows) {
    const key = { month: date(month), kind: row.kind, ref: row.ref }
    if (row.ref) check(row.kind === "category" ? await tx.financeCategory.count({ where: { id: row.ref } }) : row.kind === "costCenter" && await tx.costCenter.count({ where: { id: row.ref } }), "Meta inválida.")
    if (row.cents === null) await tx.budgetTarget.deleteMany({ where: key })
    else await tx.budgetTarget.upsert({ where: { month_kind_ref: key }, create: { ...key, amount: reais(row.cents), actor: who.actor }, update: { amount: reais(row.cents), actor: who.actor } })
  }
  await record(tx, who, "Metas alteradas", month.slice(0, 7), rows.map(r => targetKinds[r.kind] + ": " + (r.cents === null ? "sem meta" : r.kind === "cmvPercent" ? r.cents / 100 + "%" : money(r.cents / 100))).join(" · "))
}
/** Brings last month's plan. Goals already set for this month stay. */
export async function copyTargets(tx: Tx, who: Operator, from: string, to: string) {
  const rows = await tx.budgetTarget.findMany({ where: { month: date(from) } })
  check(rows.length, "O mês escolhido não tem metas.")
  const { count } = await tx.budgetTarget.createMany({ skipDuplicates: true, data: rows.map(({ kind, ref, amount }) => ({ month: date(to), kind, ref, amount, actor: who.actor })) })
  await record(tx, who, "Metas copiadas", from.slice(0, 7) + " → " + to.slice(0, 7), count + " metas")
}

export async function budget(month: string, access: Access, tx: Tx): Promise<BudgetView> {
  const now = today(), end = monthEnd(month), to = end < now ? end : now < month ? month : now, days = daysBetween(month, end) + 1, elapsed = now < month ? 0 : daysBetween(month, to) + 1, sees = access["finance.personnel"]
  const targets = await tx.budgetTarget.findMany({ where: { month: date(month) } }), before = addMonths(month, -1), started = now >= month
  const spent = async (from: string, until: string) => tx.$queryRaw<{ category: string; parent: string | null; center: string | null; line: string; cents: number }[]>`
    SELECT s."categoryId" AS category, c."parentId" AS parent, s."costCenterId" AS center, s.line::text AS line, round(sum(s.amount) * 100)::float8 AS cents FROM "BillSplit" s JOIN "Bill" b ON b.id = s."billId" JOIN "FinanceCategory" c ON c.id = s."categoryId"
    WHERE b."canceledAt" IS NULL AND NOT b.receivable AND b."competenceOn" BETWEEN ${from}::date AND ${until}::date AND (${sees} OR NOT b.restricted) GROUP BY 1, 2, 3, 4`
  // Bills of the whole month are known in advance, so a limit already counts what is still to come.
  const [bills, planned, old] = [await spent(month, to), await spent(month, end), await spent(before, monthEnd(before))]
  const sum = (rows: typeof bills, kind: TargetKind, ref: string) => rows.filter(r => kind === "category" ? r.category === ref || r.parent === ref : kind === "costCenter" ? r.center === ref : r.line === "stock").reduce((a, r) => a + r.cents, 0)
  const result = started ? await statement(month, to, access, null, tx) : null, last = targets.some(t => ["revenue", "result", "cmvPercent", "ticket"].includes(t.kind)) ? await statement(before, monthEnd(before), access, null, tx) : null
  const values = await settings(tx), forecast = started && end >= now ? salesForecast(await salesDays(addDays(now, -7 * values.historyWeeks), now, tx), now, end, values) : null
  const revenue = result && (forecast?.enough ? result.totals.net + forecast.days.filter(d => d.day > now).reduce((a, d) => a + d.expected, 0) : end < now ? result.totals.net : null)
  const funds = targets.some(t => t.kind === "reserve") ? await balances(to, tx) : null, inFunds = funds ? await tx.paymentAccount.findMany({ where: { inFunds: true, archivedAt: null }, select: { id: true } }) : []
  const reads: Record<string, (s: NonNullable<typeof result>) => number | null> = { revenue: s => s.totals.net, result: s => s.totals.result, cmvPercent: s => s.totals.net > 0 ? Math.round(s.totals.cmv / s.totals.net * 10_000) : null, ticket: s => s.totals.orders ? Math.round(s.totals.net / s.totals.orders) : null }
  const names = new Map([...(await tx.financeCategory.findMany({ select: { id: true, name: true, restricted: true } })).map(c => ["category" + c.id, c.restricted && !sees ? "" : c.name] as const), ...(await tx.costCenter.findMany()).map(c => ["costCenter" + c.id, c.name] as const)])
  const rows: TargetRow[] = targets.flatMap(t => {
    const { kind, ref } = t, read = reads[kind], amount = units(t.amount), name = ref ? names.get(kind + ref) : targetKinds[kind]
    if (!name) return []
    const actual = !started ? null : read ? result && read(result) : kind === "reserve" ? inFunds.some(a => funds!.has(a.id)) ? inFunds.reduce((a, x) => a + (funds!.get(x.id)?.balance ?? 0), 0) : null : sum(bills, kind, ref)
    const expected = kind === "revenue" ? revenue : kind === "purchases" || kind === "category" || kind === "costCenter" ? sum(planned, kind, ref) : null
    return [{ kind, ref, name, planned: amount, actual, previous: read ? last && read(last) : kind === "reserve" ? null : sum(old, kind, ref), expected, state: targetState(kind, amount, actual, expected) }]
  }).sort((a, b) => Object.keys(targetKinds).indexOf(a.kind) - Object.keys(targetKinds).indexOf(b.kind) || a.name.localeCompare(b.name, "pt-BR"))
  const seen = new Set(targets.map(t => t.kind + t.ref)), others: BudgetView["others"] = []
  for (const [kind, keys] of [["category", [...new Set(bills.map(b => b.category))]], ["costCenter", [...new Set(bills.flatMap(b => b.center ?? []))]]] as const)
    for (const ref of keys) if (!seen.has(kind + ref) && names.get(kind + ref) && !(kind === "category" && bills.find(b => b.category === ref)?.line === "stock")) others.push({ kind, ref, name: names.get(kind + ref)!, actual: sum(bills, kind, ref) })
  return { month, days, elapsed: Math.min(days, elapsed), rows, others: others.sort((a, b) => b.actual - a.actual) }
}

/** Sales by weekday, costs by their recent share of sales, and expenses only from what is registered. */
export async function forecastReport(until: string, access: Access, tx: Tx): Promise<ForecastReport> {
  const now = today(), values = await settings(tx), from = addDays(now, -7 * values.historyWeeks), history = await salesDays(from, addDays(now, -1), tx)
  const sales = salesForecast(history, now, until, values), base = await statement(from, addDays(now, -1), access, null, tx), ahead = sales.days.filter(d => d.day > now)
  const variableRate = base.totals.net > 0 ? (base.totals.cmv + base.totals.variable) / base.totals.net : null
  const coming = await statement(addDays(now, 1), until > now ? until : addDays(now, 1), access, null, tx), fixed = coming.totals.fixed - coming.totals.financial
  const flow = await cashFlow(now, until, {}, tx), held = await balances(now, tx), funds = (await tx.paymentAccount.findMany({ where: { inFunds: true, archivedAt: null } })).reduce((sum, a) => sum + (held.get(a.id)?.balance ?? 0), 0)
  // Goods for these sales are bought too. The recent share stands for them, once, instead of the unknown orders.
  const scenario = (key: "low" | "expected" | "high"): Scenario => {
    const revenue = ahead.reduce((sum, d) => sum + d[key], 0), variable = Math.round(revenue * (variableRate ?? 0))
    return { revenue, variable, fixed, result: revenue - variable - fixed, cash: flow.closing + revenue - variable }
  }
  const stock = await stockForecast(), wanted = stock.items.flatMap(i => i.purchase && i.risk ? [{ item: i, purchase: i.purchase }] : [])
  const costs = new Map((await tx.ingredient.findMany({ where: { id: { in: wanted.map(w => w.item.id) } }, select: { id: true, unitCost: true } })).map(i => [i.id, i.unitCost.toNumber()]))
  const items = wanted.map(({ item, purchase }) => ({ name: item.name, quantity: purchase.quantity.toLocaleString("pt-BR") + " " + item.unit, cents: Math.round(purchase.quantity * (costs.get(item.id) ?? 0) * 100), on: item.projection?.shortage[0] ?? null })).sort((a, b) => b.cents - a.cents)
  return { today: now, until, sales, actual: history, variableRate, funds, settings: values, gaps: base.gaps, scenarios: sales.enough && variableRate !== null ? { low: scenario("low"), expected: scenario("expected"), high: scenario("high") } : null,
    confirmed: { toPay: -flow.items.filter(i => i.cents < 0 && !i.estimated).reduce((a, i) => a + i.cents, 0), toReceive: flow.items.filter(i => i.cents > 0).reduce((a, i) => a + i.cents, 0), estimated: -flow.items.filter(i => i.cents < 0 && i.estimated).reduce((a, i) => a + i.cents, 0) },
    purchases: { items, total: items.reduce((a, i) => a + i.cents, 0), unknown: items.filter(i => !i.cents).length } }
}
export { dayOf, isGoal }
