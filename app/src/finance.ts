import type { OrderSource } from "./domain.ts"
import type { Category } from "./payments.ts"

// All amounts are integer centavos. Each day's stock costs are rounded after summing decimal movements.
export type Figures = {
  receipts: number; gross: number; refunds: number
  /** Net of refunds, per payment method ID. */
  methods: Record<string, number>
  /** The part of gross minus refunds sold on Fiado: a sale, not money received. */
  credit: number
  /** Money received for earlier Fiado sales. Never part of gross. */
  repaid: number
  /** Given away. Never part of gross. */
  courtesies: number
  /** Provider fees minus fees given back, on the day of the payment or refund. Null without permission to see them. */
  fees: number | null
  /** Payments through a provider without a configured fee. */
  unknownFees: number
  ingredients: number; waste: number; couriers: number
  uncosted: number; unrated: number; withoutStock: number
}
export type FinanceDay = Figures & { day: string }
/** What one courier earned in the period, in centavos. Unrated deliveries had no Valor por entrega. */
export type CourierPay = { id: number; name: string; deliveries: number; pay: number; unrated: number }
export type PaymentSlice = { method: string; name: string; category: Category; terminal: string | null; account: string | null; source: OrderSource | null
  receipts: number; gross: number; refunds: number; fees: number | null; unknownFees: number }
/** Where the money came through. Sales and Fiado repayments are separate rows: source is null for a repayment. */
export type PaymentReport = {
  slices: PaymentSlice[]
  /** Provider deposits recorded in the period, whatever day the sales were. Null without permission. */
  settled: { received: number; expected: number } | null
  /** Provider money still to arrive now, not limited to the period. */
  receivable: { count: number; total: number; overdue: number } | null
  /** What customers owe now. Null without permission to see Fiado. */
  debt: { total: number; overdue: number } | null
}
export type FinanceReport = { from: string; to: string; days: FinanceDay[]; couriers: CourierPay[]; names?: Record<string, string>; payments?: PaymentReport }

export function financialDate(clock: number) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(clock)
}

export function validPeriod(from: string, to: string, today: string) {
  return from >= "2020-01-01" && from <= to && to <= today && Date.parse(to) - Date.parse(from) < 366 * 86400000
}

export function sumDays(days: FinanceDay[]): Figures {
  const total: Figures = { receipts: 0, gross: 0, refunds: 0, methods: {}, credit: 0, repaid: 0, courtesies: 0, fees: 0, unknownFees: 0,
    ingredients: 0, waste: 0, couriers: 0, uncosted: 0, unrated: 0, withoutStock: 0 }
  for (const day of days) {
    for (const key of Object.keys(total) as (keyof Figures)[])
      if (key !== "methods" && key !== "fees") total[key] += day[key]
    total.fees = total.fees === null || day.fees === null ? null : total.fees + day.fees
    for (const [method, amount] of Object.entries(day.methods)) total.methods[method] = (total.methods[method] ?? 0) + amount
  }
  return total
}

export const net = (row: Figures) => row.gross - row.refunds
/** Money customers really handed over: sales without Fiado, plus old Fiado debts paid. */
export const collected = (row: Figures) => net(row) - row.credit + row.repaid
/** Provider fees stay out of contribution, which only ever counted stock and couriers. */
export const afterFees = (row: Figures) => row.fees === null ? null : contribution(row) - row.fees
export const costs = (row: Figures) => row.ingredients + row.waste + row.couriers
export const contribution = (row: Figures) => net(row) - costs(row)
export const dateLabel = (day: string) => day.split("-").reverse().join("/")

/** One column per method that received something, in the managers' order. */
export function financeCsv(days: FinanceDay[], names: Record<string, string> = {}) {
  const used = new Set(days.flatMap(d => Object.keys(d.methods)))
  const methods = [...Object.keys(names).filter(id => used.has(id)), ...[...used].filter(id => !(id in names))]
  const fees = days.every(d => d.fees !== null)
  const cell = (text: string | number) => /[;"\n]/.test(String(text)) ? '"' + String(text).replaceAll('"', '""') + '"' : text
  const title = ["Data", "Recebimentos", "Bruto", "Devoluções", "Líquido", ...methods.map(id => names[id] ?? id), "Insumos", "Perdas", "Entregadores", "Resultado parcial",
    "Pedidos sem consumo", "Movimentos sem custo", "Entregas sem valor", "Vendido no fiado", "Fiado recebido", "Cortesias", ...(fees ? ["Taxas de pagamento", "Recebimentos sem taxa cadastrada"] : [])]
  const money = (n: number) => (n / 100).toFixed(2).replace(".", ",")
  const rows = days.map(d => [dateLabel(d.day), d.receipts, ...[d.gross, d.refunds, net(d), ...methods.map(id => d.methods[id] ?? 0),
    d.ingredients, d.waste, d.couriers, contribution(d)].map(money), d.withoutStock, d.uncosted, d.unrated,
    ...[d.credit, d.repaid, d.courtesies].map(money), ...(fees ? [money(d.fees!), d.unknownFees] : [])])
  return "\uFEFF" + [title, ...rows].map(row => row.map(cell).join(";")).join("\r\n")
}
