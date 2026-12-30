import { addDays } from "../payments.ts"
import type { CashClass, FinanceSettings, ResultLine } from "./model.ts"

// ---- Loans, owners, couriers
export type LoanInput = { name: string; lender: string; principal: number; startedOn: string; /** Null when no money enters now: equipment, or a loan from before Primos. */ account: string | null; notes: string; installments: { dueOn: string; principal: number; interest: number }[] }
export type LoanView = { id: number; name: string; lender: string; financing: boolean; principal: number; startedOn: string; account: string | null; notes: string; balance: number; interest: number; overdue: number
  next: { dueOn: string; open: number } | null; installments: { billId: number; number: number; dueOn: string; total: number; principal: number; interest: number; settled: number; principalPaid: number }[] }
export type OwnerSummary = { contribution: number; withdrawal: number; profit: number }
export type CourierDebt = { id: number; name: string; deliveries: number; unrated: number; earned: number; paid: number; open: number }

/** Equal installments with interest on what is still owed (Price), for a first draft of a contract. The last one closes the balance. */
export function loanDraft(principal: number, monthlyRate: number, count: number, firstDue: string, next: (day: string, n: number) => string) {
  const rate = monthlyRate / 100, payment = rate ? principal * rate / (1 - (1 + rate) ** -count) : principal / count
  let left = principal
  return Array.from({ length: count }, (_, i) => {
    const interest = Math.round(left * rate), part = i === count - 1 ? left : Math.min(left, Math.max(0, Math.round(payment) - interest))
    left -= part
    return { dueOn: next(firstDue, i), principal: part, interest }
  })
}

// ---- Bank statements
export type ColumnMap = { date: number; description: number; amount: number | null; credit: number | null; debit: number | null; header: boolean }
export type StatementPreview = { format: "csv" | "ofx"; columns: string[]; sample: string[][]; map: ColumnMap | null; lines: { on: string; amount: number; description: string; repeated: boolean }[]; total: number; fresh: number; problems: { line: number; reason: string }[]
  from: string | null; to: string | null; closing: number | null }
export type StatementLineView = { id: number; on: string; amount: number; description: string; ignored: string | null }
export type MatchRow = { ref: string; on: string; amount: number; description: string }
export type Suggestion = { lineIds: number[]; refs: string[]; sure: boolean }
export type ReconcileView = { account: string; lines: StatementLineView[]; movements: MatchRow[]; suggestions: Suggestion[]; balance: number | null; reconciled: number | null; statement: { closing: number; on: string; difference: number } | null; more: boolean }
export type ReconciliationView = { id: number; account: string; at: string; actor: string; note: string; difference: number; lines: { on: string; amount: number; description: string }[]; movements: { ref: string; amount: number; now: number | null; description: string }[]
  undone: { by: string; reason: string; at: string } | null; /** A record changed after being matched. */ broken: boolean }

// ---- Cash flow
export type FlowGroup = { key: string; label: string; cashClass: CashClass; in: number; out: number }
export type FlowDay = { day: string; in: number; out: number; expectedIn: number; expectedOut: number; estimatedIn: number; estimatedOut: number; balance: number; /** Balance if the sales forecast also happens. */ estimated: number }
export type FlowItem = { on: string; due: string; cents: number; label: string; kind: "bill" | "receivable" | "credit" | "purchase" | "courier"; id: number | null; estimated: boolean; scheduled: boolean }
export type CashFlow = { from: string; to: string; today: string; opening: number; /** Opening balances of accounts that began inside the period. */ started: number; closing: number; days: FlowDay[]; groups: FlowGroup[]; items: FlowItem[]; lowest: { day: string; balance: number } | null; negativeOn: string | null; missingAccounts: number
  /** Fiado past due: real debts, too uncertain to plan with. */ overdueCredit: number; forecast: boolean }
export const grains = { day: "Dia", week: "Semana", month: "Mês", year: "Ano" } as const
export type Grain = keyof typeof grains
export function groupDays(days: FlowDay[], grain: Grain): FlowDay[] {
  const rows = new Map<string, FlowDay>()
  for (const d of days) {
    const key = grain === "day" ? d.day : grain === "month" ? d.day.slice(0, 7) + "-01" : grain === "year" ? d.day.slice(0, 4) + "-01-01" : addDays(d.day, -((new Date(d.day).getUTCDay() + 6) % 7))
    const row = rows.get(key)
    rows.set(key, row ? { day: key, in: row.in + d.in, out: row.out + d.out, expectedIn: row.expectedIn + d.expectedIn, expectedOut: row.expectedOut + d.expectedOut, estimatedIn: row.estimatedIn + d.estimatedIn, estimatedOut: row.estimatedOut + d.estimatedOut, balance: d.balance, estimated: d.estimated } : { ...d, day: key })
  }
  return [...rows.values()]
}

// ---- Managerial result
export type ResultRow = { key: string; label: string; cents: number; children?: ResultRow[]; /** Where its records are. */ link?: { view: "bills"; category: string } | { view: "sales" | "cmv" | "couriers" | "cash" | "deposits" } }
export type ResultGaps = { withoutStock: number; uncosted: number; unrated: number; unknownFees: number; estimatedBills: number; unbilled: number; openPeriod: boolean; personnel: boolean; online: { orders: number; total: number }; untracked: number }
export type Statement = { from: string; to: string; rows: ResultRow[]; totals: ResultTotals; gaps: ResultGaps; outside: ResultRow[] }
export type ResultTotals = { gross: number; deductions: number; net: number; cmv: number; grossProfit: number; variable: number; contribution: number; fixed: number; operating: number; financial: number; result: number; orders: number }
export type ResultReport = { current: Statement; previous: Statement | null; center: string | null }
export const gapsCount = (g: ResultGaps) => g.withoutStock + g.uncosted + g.unrated + g.unknownFees + g.estimatedBills + g.unbilled + g.untracked + Number(g.openPeriod) + Number(g.personnel)
export const lineNames: Partial<Record<ResultLine, string>> = { variable: "Despesas variáveis", personnel: "Pessoal", fixed: "Fixas e operacionais" }

// ---- CMV
export type CmvTotals = { opening: number; purchases: number; returns: number; closing: number; consumed: number; waste: number; adjustments: number; revaluation: number; actual: number }
export type CmvIngredient = { id: number; name: string; unit: string; categoryId: string | null; category: string; opening: number; purchases: number; closing: number; consumed: number; waste: number; adjustments: number; /** Value gained from (or given to) production. */ produced: number; quantity: number; lostQuantity: number; price: number | null; before: number | null; uncosted: number }
export type Slice = { key: string; name: string; cents: number }
export type RecipeCost = { id: string; name: string; before: number; now: number; price: number; missing: boolean }
export type CmvReport = { from: string; to: string; totals: CmvTotals; revenue: number; directCost: number; ingredients: CmvIngredient[]; suppliers: Slice[]; stations: Slice[]; changes: Slice[]; recipes: RecipeCost[]; gaps: Pick<ResultGaps, "withoutStock" | "uncosted" | "untracked"> }

// ---- Recorded losses. Counts and hand corrections are apart: nobody said they were waste.
export type LossSlice = { key: string; name: string; cents: number; /** Of the period before. */ previous: number; count: number }
export type LossReport = { from: string; to: string; before: { from: string; to: string }; total: LossSlice; consumed: number; uncosted: number
  ingredients: (LossSlice & { unit: string; quantity: number })[]; reasons: LossSlice[]; /** The kitchen screen that recorded it, by the station it shows now. */ screens: LossSlice[]
  largest: { id: number; on: string; name: string; unit: string; quantity: number; reason: string; cents: number }[]
  /** Count and correction differences: positive is value missing, negative is value found. */ differences: (LossSlice & { unit: string; quantity: number })[]; missing: number; found: number }

// ---- Profitability of orders
export const dimensions = { source: "Canal", type: "Tipo", area: "Área", method: "Pagamento", shift: "Turno", weekday: "Dia da semana", hour: "Hora", order: "Pedido" } as const
export type Dimension = keyof typeof dimensions
export type MarginRow = { key: string; name: string; orders: number; gross: number; refunds: number; delivery: number; ingredients: number; fees: number; couriers: number; commission: number; contribution: number
  missing: number; unrated: number; unknownFees: number; /** iFood orders before any commission was registered. */ uncharged: number }
/** What iFood keeps, from a day on. `percent` is a share, such as .12. */
export type CommissionRate = { id: number; percent: number; /** Also charged on the delivery fee. */ delivery: boolean; from: string; actor: string; at: string }
/** Of a list with the newest first, the one in force on a day. */
export const rateOn = (rates: CommissionRate[], day: string) => rates.find(r => r.from <= day)
export type MarginReport = { from: string; to: string; by: Dimension; rows: MarginRow[]; previous: Record<string, number>; total: MarginRow; more: boolean }
export const marginOf = (row: Pick<MarginRow, "gross" | "refunds" | "contribution">) => row.gross - row.refunds > 0 ? row.contribution / (row.gross - row.refunds) : null

// ---- Break-even. Everything monthly, in centavos.
export type BreakEvenInput = { revenue: number; orders: number; ingredients: number; fees: number; delivery: number; otherVariable: number; fixed: number; goal: number; days: number }
export type BreakEven = { variableRate: number | null; marginRate: number | null; ticket: number | null; revenue: number | null; orders: number | null; daily: number | null; result: number; remaining: number | null; safety: number | null; issue: "" | "sales" | "margin" }
export function breakEven(input: BreakEvenInput): BreakEven {
  const variable = input.ingredients + input.fees + input.delivery + input.otherVariable
  const result = input.revenue - variable - input.fixed, ticket = input.orders > 0 && input.revenue > 0 ? input.revenue / input.orders : null
  const none = { revenue: null, orders: null, daily: null, remaining: null, safety: null }
  if (input.revenue <= 0) return { ...none, variableRate: null, marginRate: null, ticket, result, issue: "sales" }
  const variableRate = variable / input.revenue, marginRate = 1 - variableRate
  // Each sale loses money before any fixed expense, so no volume breaks even.
  if (marginRate <= 0) return { ...none, variableRate, marginRate, ticket, result, issue: "margin" }
  const revenue = Math.ceil((input.fixed + input.goal) / marginRate)
  return { variableRate, marginRate, ticket, revenue, orders: ticket ? Math.ceil(revenue / ticket) : null, daily: input.days > 0 ? Math.ceil(revenue / input.days) : null, result, remaining: Math.max(0, revenue - input.revenue), safety: (input.revenue - revenue) / input.revenue, issue: "" }
}
export type BreakEvenBase = { from: string; to: string; days: number; openDays: number; totals: ResultTotals; base: BreakEvenInput; gaps: ResultGaps; actual: number; month: string }

// ---- Goals
export const targetKinds = { revenue: "Receita líquida", result: "Resultado gerencial", cmvPercent: "CMV máximo (%)", purchases: "Compras para o estoque", reserve: "Reserva de caixa", ticket: "Ticket médio", category: "Limite por categoria", costCenter: "Limite por centro de custo" } as const
export type TargetKind = keyof typeof targetKinds
/** cmvPercent holds hundredths of a percent, the others centavos. */
export type TargetRow = { kind: TargetKind; ref: string; name: string; planned: number; actual: number | null; previous: number | null; expected: number | null; state: "ok" | "warn" | "over" | "unknown" }
export type BudgetView = { month: string; rows: TargetRow[]; elapsed: number; days: number; others: { kind: "category" | "costCenter"; ref: string; name: string; actual: number }[] }
/** Goals to reach and limits not to pass are judged in opposite directions. */
export const isGoal = (kind: TargetKind) => ["revenue", "result", "reserve", "ticket"].includes(kind)
export function targetState(kind: TargetKind, planned: number, actual: number | null, expected: number | null): TargetRow["state"] {
  if (actual === null) return "unknown"
  if (isGoal(kind)) return actual >= planned ? "ok" : (expected ?? actual) >= planned ? "ok" : "warn"
  return actual > planned ? "over" : (expected ?? actual) > planned || actual > planned * .9 ? "warn" : "ok"
}

// ---- Forecast
export type SalesDay = { day: string; net: number; orders: number }
export type DayForecast = { day: string; closed: boolean; expected: number; low: number; high: number; samples: number }
export type SalesForecast = { enough: boolean; days: DayForecast[]; trend: number; history: { from: string; days: number }; missingWeekdays: number[] }
const weekdayOf = (day: string) => new Date(day).getUTCDay()
/**
 * Average of the same weekday over the last weeks, moved by half of the recent change and never more than 10%. Days without
 * sales are days the restaurant was closed, not bad days. A weekday needs three samples; without them nothing is guessed.
 */
export function salesForecast(history: SalesDay[], today: string, until: string, settings: Pick<FinanceSettings, "historyWeeks" | "low" | "high" | "closedWeekdays" | "closedDays">): SalesForecast {
  const from = addDays(today, -7 * settings.historyWeeks), rows = history.filter(d => d.day >= from && d.day < today && d.net > 0)
  const byWeekday = new Map<number, number[]>()
  for (const row of rows) byWeekday.set(weekdayOf(row.day), [...byWeekday.get(weekdayOf(row.day)) ?? [], row.net])
  const half = addDays(today, -Math.floor(7 * settings.historyWeeks / 2)), sum = (list: SalesDay[]) => list.reduce((a, b) => a + b.net, 0)
  const recent = rows.filter(d => d.day >= half), earlier = rows.filter(d => d.day < half)
  // Compared per open day, so a holiday week does not look like a fall.
  const change = recent.length >= 7 && earlier.length >= 7 ? sum(recent) / recent.length / (sum(earlier) / earlier.length) - 1 : 0
  const trend = Math.max(-.1, Math.min(.1, change / 2))
  const first = rows[0]?.day, covered = first ? Math.round((Date.parse(today) - Date.parse(first)) / 86_400_000) : 0
  const usual = (weekday: number) => !settings.closedWeekdays.includes(weekday)
  const missingWeekdays = [0, 1, 2, 3, 4, 5, 6].filter(w => usual(w) && (byWeekday.get(w)?.length ?? 0) > 0 && byWeekday.get(w)!.length < 3)
  const enough = covered >= 21 && [...byWeekday].some(([w, list]) => usual(w) && list.length >= 3)
  const days: DayForecast[] = []
  if (enough) for (let day = today; day <= until; day = addDays(day, 1)) {
    const samples = byWeekday.get(weekdayOf(day)) ?? [], closed = !usual(weekdayOf(day)) || settings.closedDays.includes(day) || samples.length < 3
    const expected = closed ? 0 : Math.round(samples.reduce((a, b) => a + b, 0) / samples.length * (1 + trend))
    days.push({ day, closed, samples: samples.length, expected, low: Math.round(expected * (1 - settings.low / 100)), high: Math.round(expected * (1 + settings.high / 100)) })
  }
  return { enough, days, trend, history: { from: first ?? from, days: rows.length }, missingWeekdays }
}
export type Scenario = { revenue: number; variable: number; fixed: number; result: number; cash: number }
export type ForecastReport = { today: string; until: string; sales: SalesForecast; actual: SalesDay[]; variableRate: number | null; scenarios: Record<"low" | "expected" | "high", Scenario> | null; confirmed: { toPay: number; toReceive: number; estimated: number }
  purchases: { items: { name: string; quantity: string; cents: number; on: string | null }[]; total: number; unknown: number }; funds: number; settings: FinanceSettings; gaps: ResultGaps }

// ---- Overview and closing
export type AlertLink = "payable-overdue" | "payable-today" | "payable-week" | "receivable" | "deposits" | "credit" | "reconcile" | "flow" | "cmv" | "prices" | "budget" | "purchases" | "loose" | "accounts" | "closing" | "categories" | "stock" | "shifts" | "result" | "couriers"
export type Alert = { key: string; tone: "danger" | "warning" | "info"; text: string; cents?: number; link: AlertLink }
export type Overview = { today: string; month: string; salesToday: number | null; salesMonth: number; funds: number | null; missingAccounts: number; payable: { overdue: Sum; today: Sum; week: Sum }; receivable: { week: Sum; overdue: Sum }; credit: { total: number; overdue: number } | null
  totals: ResultTotals | null; cmvPercent: number | null; gaps: ResultGaps | null; flow: { days: FlowDay[]; lowest: CashFlow["lowest"]; negativeOn: string | null } | null; goals: TargetRow[]; alerts: Alert[] }
export type Sum = { count: number; cents: number }

export type ClosingTotals = ResultTotals & { funds: number; accounts: { id: string; name: string; balance: number }[]; payable: number; receivable: number; credit: number; stock: number; loans: number; waste: number }
export type CheckItem = { key: string; label: string; count: number; cents: number | null; link: AlertLink }
export type ClosingRow = { id: number; month: string; actor: string; at: string; notes: string; totals: ClosingTotals; warnings: CheckItem[]; reopened: { by: string; reason: string; at: string } | null }
export type ClosingView = { month: string; months: string[]; checks: CheckItem[]; totals: ClosingTotals; gaps: ResultGaps; closed: ClosingRow | null; history: ClosingRow[]; canClose: boolean }

// ---- Report center
export const reportNames = { expenses: "Despesas", income: "Receitas", payable: "Contas a pagar", receivable: "Contas a receber", statement: "Extrato das contas", flow: "Fluxo de caixa", result: "DRE gerencial", cmv: "CMV", purchases: "Compras por fornecedor", fees: "Taxas de pagamento",
  reconciliation: "Conciliações", credit: "Fiado", margins: "Rentabilidade", products: "Rentabilidade por produto", lowMargin: "Produtos com margem baixa", channels: "Comparação de canais", composition: "Composição do custo dos produtos", prices: "Preços de compra", affected: "Produtos afetados por preços de compra", losses: "Perdas de ingredientes", budget: "Metas e orçamento", adjustments: "Ajustes e estornos", closing: "Fechamento mensal" } as const
export type ReportName = keyof typeof reportNames
export type ReportCell = string | number | null
export type ReportColumn = { title: string; type: "text" | "money" | "date" | "number" | "percent" }
export type ReportTable = { name: ReportName; title: string; from: string; to: string; generatedAt: string; filters: string[]; columns: ReportColumn[]; rows: ReportCell[][]; totals: ReportCell[] | null; notes: string[] }
export type EventRow = { id: number; at: string; actor: string; action: string; target: string; detail: string }
