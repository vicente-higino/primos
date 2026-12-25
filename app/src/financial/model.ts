import { bankClosed, addDays } from "../payments.ts"

// Shared by the server and the screens. Amounts are integer centavos and days are São Paulo dates (YYYY-MM-DD).

export const accountKinds = { drawer: "Caixa físico", safe: "Cofre", checking: "Conta corrente", savings: "Conta poupança", digital: "Conta digital",
  pix: "Conta Pix", provider: "Saldo em operadora", reserve: "Reserva de caixa", other: "Outra conta" } as const
export type AccountKind = keyof typeof accountKinds
export const drawerAccount = "drawer"

export type Account = {
  id: string; name: string; kind: AccountKind; institution: string; reference: string; notes: string; position: number; version: number
  active: boolean; archived: boolean; inFunds: boolean
  opening: number | null; openingOn: string | null
  /** Null until the opening balance is informed. */
  balance: number | null
  reconciled: number | null
  /** Movements since the opening not checked against a statement yet. */
  pending: { count: number; in: number; out: number }
  /** Money in and out of the current month. */
  month: { in: number; out: number }
  /** The balance after what is due within 30 days in this account. */
  projected: number | null
  reconciledAt: string | null
}
export type AccountsView = { today: string; accounts: Account[]; funds: number; missing: number
  /** Receipts this month whose method had no account. They are in no balance. */
  unassigned: { count: number; total: number }
  /** Drawer openings that did not match the last count, still unexplained. */
  gaps: { shiftId: number; after: number | null; on: string; amount: number }[]
  /** Sangrias and suprimentos without a destination. */
  loose: { id: number; on: string; amount: number; reason: string; actor: string }[] }

export const movementKinds = { opening: "Saldo inicial", payment: "Recebimento de cliente", refund: "Devolução a cliente", settlement: "Repasse de operadora", settleAdjust: "Ajuste de repasse",
  cash: "Sangria ou suprimento", closing: "Diferença de fechamento", float: "Diferença na abertura", transfer: "Transferência", adjustment: "Ajuste de saldo", bill: "Conta paga ou recebida",
  supplier: "Devolução de fornecedor", loan: "Empréstimo", owner: "Sócios", courier: "Pagamento a entregador" } as const
export type MovementKind = keyof typeof movementKinds
export type Movement = { ref: string; on: string; at: string; kind: MovementKind; amount: number; description: string; accountId: string; account: string
  reconciled: boolean; entryId: number | null; reversed: boolean; reversal: boolean; billId: number | null; actor: string }
export type MovementPage = { rows: Movement[]; more: boolean; in: number; out: number }

export const ownerKinds = { contribution: "Aporte", withdrawal: "Retirada", profit: "Distribuição de lucros" } as const
export type OwnerKind = keyof typeof ownerKinds

export const resultLines = { otherRevenue: "Outras receitas operacionais", deductions: "Deduções e impostos", directCost: "Custo direto das vendas", variable: "Despesas variáveis", personnel: "Pessoal",
  fixed: "Despesas fixas e operacionais", financialIncome: "Receitas financeiras", financialExpense: "Despesas financeiras", stock: "Compras para o estoque", outside: "Fora do resultado" } as const
export type ResultLine = keyof typeof resultLines
export const cashClasses = { operating: "Operacional", investing: "Investimento", financing: "Financiamento" } as const
export type CashClass = keyof typeof cashClasses
export type Category = { id: string; name: string; parentId: string | null; income: boolean; line: ResultLine; cashClass: CashClass; fixed: boolean; direct: boolean; operating: boolean
  recurring: boolean; restricted: boolean; automatic: boolean; archived: boolean; version: number }
export type CostCenter = { id: string; name: string; archived: boolean; version: number }
export type CategoryFields = Pick<Category, "name" | "parentId" | "income" | "line" | "cashClass" | "fixed" | "direct" | "operating" | "recurring" | "restricted">

/** Everything a form needs to offer choices. */
export type Lists = { today: string; accounts: { id: string; name: string; kind: AccountKind; ready: boolean }[]; categories: Category[]; centers: CostCenter[]
  suppliers: { id: number; name: string; termDays: number[] }[]; couriers: { id: number; name: string }[]; drawerOpen: boolean; settings: FinanceSettings }

// ---- Days

export const monthOf = (day: string) => day.slice(0, 7)
export const monthStart = (day: string) => day.slice(0, 7) + "-01"
export function monthEnd(day: string) {
  const [y, m] = day.split("-").map(Number)
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)
}
/** Adds months keeping the day, or the last day when the month is shorter. */
export function addMonths(day: string, months: number) {
  const [y, m, d] = day.split("-").map(Number)
  const last = new Date(Date.UTC(y, m + months, 0)).getUTCDate()
  return new Date(Date.UTC(y, m - 1 + months, Math.min(d, last))).toISOString().slice(0, 10)
}
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000)
export const monthName = (month: string) => new Date(month.slice(0, 7) + "-15T12:00:00Z").toLocaleDateString("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" })

// ---- Recurrence and installments

export const frequencies = { day: "Dia", week: "Semana", month: "Mês", year: "Ano" } as const
export type Frequency = keyof typeof frequencies
export const dayAdjusts = { none: "Manter o dia", next: "Próximo dia útil", previous: "Dia útil anterior" } as const
export type DayAdjust = keyof typeof dayAdjusts
export type Rule = { frequency: Frequency; interval: number; startsOn: string; endsOn: string | null; count: number | null; adjust: DayAdjust
  /** Number of the occurrence that falls on startsOn. */
  firstNumber?: number }

/** Due date of the nth occurrence, from 1. Always counted from the first, so 31 becomes 28 in February and 31 again in March. */
export function occurrence(rule: Rule, number: number): string | null {
  if (rule.count !== null && number > rule.count) return null
  const steps = (number - (rule.firstNumber ?? 1)) * rule.interval
  const day = rule.frequency === "day" ? addDays(rule.startsOn, steps) : rule.frequency === "week" ? addDays(rule.startsOn, steps * 7)
    : addMonths(rule.startsOn, rule.frequency === "month" ? steps : steps * 12)
  return rule.endsOn !== null && day > rule.endsOn ? null : day
}
export function adjusted(day: string, adjust: DayAdjust) {
  while (adjust !== "none" && bankClosed(day)) day = addDays(day, adjust === "next" ? 1 : -1)
  return day
}

/** Whole centavos that add up exactly. The first parts take the remainder. */
export function equalParts(total: number, count: number) {
  const base = Math.floor(total / count), rest = total - base * count
  return Array.from({ length: count }, (_, i) => base + (i < rest ? 1 : 0))
}

// ---- Bills

export const billStates = { pending: "Pendente", overdue: "Vencida", today: "Vence hoje", partial: "Paga em parte", paid: "Paga", canceled: "Cancelada" } as const
export type BillState = keyof typeof billStates
export function installmentState(row: { amount: number; settled: number; dueOn: string; canceled: boolean }, today: string): BillState {
  if (row.canceled) return "canceled"
  if (row.settled >= row.amount) return "paid"
  return row.dueOn < today ? "overdue" : row.dueOn === today ? "today" : row.settled > 0 ? "partial" : "pending"
}
export type SplitInput = { categoryId: string; costCenterId: string | null; cents: number }
export type BillInput = {
  receivable: boolean; description: string; supplierId: number | null; customerId: number | null; courierId: number | null; party: string
  issuedOn: string; competenceOn: string; document: string; invoice: string; notes: string; estimated: boolean
  splits: SplitInput[]; installments: { dueOn: string; cents: number }[]
}
export type BillPaymentView = { id: number; on: string; settled: number; discount: number; interest: number; fine: number; paid: number; account: string | null; credit: boolean; method: string; note: string
  actor: string; reversed: boolean; reversal: boolean }
export type InstallmentView = { id: number; number: number; dueOn: string; amount: number; settled: number; state: BillState; scheduledOn: string | null; scheduledAccount: string | null; payments: BillPaymentView[] }
export type BillView = Omit<BillInput, "splits" | "installments"> & {
  id: number; version: number; total: number; settled: number; partyName: string; restricted: boolean
  splits: (SplitInput & { category: string; costCenter: string | null; line: ResultLine })[]
  installments: InstallmentView[]; refunds: { id: number; on: string; cents: number; reason: string; actor: string; reversed: boolean }[]
  seriesId: number | null; occurrence: number | null; loanId: number | null; orderId: number | null
  canceled: { by: string; reason: string; at: string } | null; actor: string; at: string; files: FileView[]
}
export type InstallmentRow = { id: number; billId: number; number: number; count: number; receivable: boolean; description: string; party: string; supplierId: number | null; category: string; costCenter: string | null
  dueOn: string; amount: number; settled: number; state: BillState; scheduledOn: string | null; estimated: boolean; seriesId: number | null; files: number }
export type InstallmentPage = { today: string; /** Payroll bills exist and this person may not read them. */ hidden: boolean; rows: InstallmentRow[]; more: boolean; total: { count: number; open: number }
  summary: Record<"overdue" | "today" | "week" | "month", { count: number; open: number }> }
export type Duplicate = { id: number; description: string; party: string; issuedOn: string; total: number; invoice: string }
export type SeriesView = { id: number; version: number; description: string; party: string; total: number; category: string; rule: Rule; competenceBack: number; estimated: boolean; ended: boolean; next: string | null; template: BillInput }

export type FileView = { id: string; name: string; type: string; size: number; at: string; actor: string }

export function creditDays(from: string, days: number[]) {
  return days.length ? days.map(d => addDays(from, d)) : [from]
}

// ---- Settings

export type FinanceSettings = { historyWeeks: number; low: number; high: number; closedWeekdays: number[]; closedDays: string[]; marginTarget: number; fileMb: number; storageMb: number; alertDays: number; costRise: number }
export const defaultSettings: FinanceSettings = { historyWeeks: 8, low: 15, high: 10, closedWeekdays: [], closedDays: [], marginTarget: 30, fileMb: 5, storageMb: 300, alertDays: 7, costRise: 10 }

/** CPF or CNPJ with valid check digits. A CNPJ may have letters since July 2026. */
export function documentIssue(text: string) {
  const value = text.toUpperCase().replace(/[.\-/\s]/g, "")
  if (!value) return ""
  const digit = (part: string, weights: number[]) => { const rest = weights.reduce((sum, w, i) => sum + w * (part.charCodeAt(i) - 48), 0) % 11; return rest < 2 ? 0 : 11 - rest }
  const same = /^(.)\1*$/.test(value)
  if (/^\d{11}$/.test(value)) {
    const one = digit(value, [10, 9, 8, 7, 6, 5, 4, 3, 2]), two = digit(value, [11, 10, 9, 8, 7, 6, 5, 4, 3, 2])
    return !same && value.endsWith(`${one}${two}`) ? "" : "CPF inválido."
  }
  if (/^[0-9A-Z]{12}\d{2}$/.test(value)) {
    const one = digit(value, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]), two = digit(value, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2])
    return !same && value.endsWith(`${one}${two}`) ? "" : "CNPJ inválido."
  }
  return "Informe um CPF ou CNPJ completo."
}
export const plainDocument = (text: string) => text.toUpperCase().replace(/[.\-/\s]/g, "")
export const documentText = (value: string) => value.length === 11 ? value.replace(/^(...)(...)(...)(..)$/, "$1.$2.$3-$4") : value.length === 14 ? value.replace(/^(..)(...)(...)(....)(..)$/, "$1.$2.$3/$4-$5") : value
