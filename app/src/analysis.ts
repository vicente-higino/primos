import { toCsv } from "./csv.ts"
import type { OrderSource, RestaurantOrder } from "./domain.ts"

// Product contribution and peak hours in Gestão → Financeiro. Amounts are integer centavos.

/** One product over the orders whose payment was completed in the period. */
export type ProductSales = {
  id: string
  name: string
  /** Units in orders that were not canceled. */
  units: number
  /** Units in orders canceled after payment. Their sales are also in `reversals`. */
  canceled: number
  /** Value of the items as sold, before discounts and reversals. No delivery fee. */
  gross: number
  discounts: number
  /** Money returned on these sales, whenever it was returned. */
  reversals: number
  /** Ingredient cost saved with the stock movement when the order was packed. */
  recorded: number
  /** Ingredient cost taken from today's ingredient price, because the sale has none of its own. */
  estimated: number
  /** Units with at least one ingredient costed at today's price. */
  estimatedUnits: number
  /** Units with no recipe, or an ingredient with no known cost. */
  missingUnits: number
  /** Units whose price had to be shared out of the order total. */
  approximateUnits: number
}

export type ProductReport = {
  from: string
  to: string
  products: ProductSales[]
  orders: number
  /** Receipts of these orders, and everything refunded on them. The difference is products, fees and unpriced orders. */
  received: number
  refunded: number
  /** Delivery and marketplace service fees kept in these orders. */
  fees: number
  /** Orders whose items cannot be priced one by one. Outside every product row. */
  unpriced: { orders: number; total: number }
  /** Recorded cost of ingredients no longer on their order, such as food made before an edit. */
  looseCost: number
  /** Orders with receipts in the period that do not cover the total. */
  partial: number
  /** Paid at iFood, with no receipt in the Caixa. By creation date. */
  online: { orders: number; total: number }
  /** Whole orders given away, by the day of the Cortesia. */
  free: { orders: number; total: number }
  /** Provider fees of these receipts, apart from ingredient costs and never shared among products. Null without permission. */
  processing: { total: number; unknown: number } | null
}

type Amounts = Pick<ProductSales, "gross" | "discounts" | "reversals" | "recorded" | "estimated" | "missingUnits">
export const netSales = (row: Amounts) => row.gross - row.discounts - row.reversals
export const ingredientCost = (row: Amounts) => row.recorded + row.estimated
export const grossContribution = (row: Amounts) => netSales(row) - ingredientCost(row)
/** Null when a cost is missing, since the margin would look better than it is, or without sales. */
export const margin = (row: Amounts) => row.missingUnits || netSales(row) <= 0 ? null : grossContribution(row) / netSales(row)

export const lowMargin = .3
/** With costs missing a loss is already certain, but a good result is not. */
export function verdict(row: Amounts): "loss" | "low" | "unknown" | "fine" {
  if (grossContribution(row) < 0) return "loss"
  if (row.missingUnits) return "unknown"
  const share = margin(row)
  return share !== null && share < lowMargin ? "low" : "fine"
}

export const productViews = ["sold", "best", "low", "gaps"] as const
export type ProductView = typeof productViews[number]
export function productView(rows: ProductSales[], view: ProductView) {
  const by = (value: (row: ProductSales) => number) => (a: ProductSales, b: ProductSales) => value(b) - value(a) || a.name.localeCompare(b.name, "pt-BR")
  if (view === "sold") return [...rows].sort(by(row => row.units))
  if (view === "best") return rows.filter(row => !row.missingUnits && grossContribution(row) > 0).sort(by(grossContribution))
  if (view === "gaps") return rows.filter(row => row.missingUnits || row.estimatedUnits || row.approximateUnits).sort(by(row => row.missingUnits || row.estimatedUnits))
  // Losses first, the largest on top, then the thinnest margins.
  const loss = (row: ProductSales) => verdict(row) === "loss"
  return rows.filter(row => loss(row) || verdict(row) === "low")
    .sort((a, b) => Number(loss(b)) - Number(loss(a)) || (loss(a) ? grossContribution(a) - grossContribution(b) : margin(a)! - margin(b)!))
}

export function sumProducts(rows: ProductSales[]) {
  const total = { units: 0, canceled: 0, gross: 0, discounts: 0, reversals: 0, recorded: 0, estimated: 0, estimatedUnits: 0, missingUnits: 0, approximateUnits: 0 }
  for (const row of rows) for (const key of Object.keys(total) as (keyof typeof total)[]) total[key] += row[key]
  return total
}

export function productCsv(rows: ProductSales[]) {
  const share = (row: ProductSales) => { const value = margin(row); return value === null ? "" : Math.round(value * 1000) / 10 }
  return toCsv([["Produto", "Quantidade vendida", "Quantidade cancelada", "Vendas brutas", "Descontos", "Devoluções", "Vendas líquidas",
    "Custo registrado", "Custo estimado (preço atual)", "Contribuição bruta", "Margem bruta %", "Unidades com custo estimado", "Unidades sem custo completo", "Unidades com preço rateado"],
  ...rows.map(row => [row.name, row.units, row.canceled, ...[row.gross, row.discounts, row.reversals, netSales(row), row.recorded, row.estimated,
    grossContribution(row)].map(value => value / 100), share(row), row.estimatedUnits, row.missingUnits, row.approximateUnits])])
}

/** Splits whole centavos by weight without losing any. Equal parts when every weight is zero. */
export function share(total: number, weights: number[]) {
  const sum = weights.reduce((a, b) => a + b, 0)
  let before = 0, given = 0
  return weights.map(weight => {
    before += sum ? weight / sum : 1 / weights.length
    const next = Math.round(total * Math.min(1, before))
    const part = next - given
    given = next
    return part
  })
}

export const sources = ["Counter", "Phone", "WhatsApp", "iFood", "Kiosk", "Online"] as const satisfies readonly OrderSource[]
export const orderTypes = ["Dine in", "Pickup", "Delivery"] as const satisfies readonly RestaurantOrder["orderType"][]

/** Orders placed in one weekday (1 Monday to 7 Sunday) and hour, by creation time. */
export type OrderSlot = { weekday: number; hour: number; orders: number; canceled: number }
/** Receipts of one hour, by payment time. Later refunds count against the hour of their receipt. */
export type SalesSlot = { received: number; refunds: number; paid: number }
export type PeakPeriod = {
  from: string
  to: string
  orders: OrderSlot[]
  hours: (SalesSlot & { hour: number })[]
  /** An order paid in two hours counts once here. */
  total: SalesSlot
  online: { orders: number; total: number }
}
export type PeakReport = { current: PeakPeriod; previous: PeakPeriod | null }

const dayMs = 86400000
export const shiftDay = (day: string, by: number) => new Date(Date.parse(day) + by * dayMs).toISOString().slice(0, 10)
export const dayCount = (period: { from: string; to: string }) => Math.round((Date.parse(period.to) - Date.parse(period.from)) / dayMs) + 1
export function previousPeriod(from: string, to: string) {
  const days = dayCount({ from, to })
  return { from: shiftDay(from, -days), to: shiftDay(from, -1) }
}
/** How many of a weekday (1 Monday to 7 Sunday) the period holds. */
export function weekdayCount(period: { from: string; to: string }, weekday: number) {
  const first = new Date(Date.parse(period.from)).getUTCDay() || 7
  const offset = (weekday - first + 7) % 7
  return Math.max(0, Math.ceil((dayCount(period) - offset) / 7))
}

export const slotSales = (slot: SalesSlot) => slot.received - slot.refunds
export const averageTicket = (slot: SalesSlot) => slot.paid ? slotSales(slot) / slot.paid : null
export function ordersIn(period: PeakPeriod, match: { weekday?: number; hour?: number } = {}) {
  return period.orders.filter(slot => (match.weekday === undefined || slot.weekday === match.weekday) && (match.hour === undefined || slot.hour === match.hour))
    .reduce((sum, slot) => ({ orders: sum.orders + slot.orders, canceled: sum.canceled + slot.canceled }), { orders: 0, canceled: 0 })
}
export const salesAt = (period: PeakPeriod, hour: number): SalesSlot => period.hours.find(slot => slot.hour === hour) ?? { received: 0, refunds: 0, paid: 0 }
/** Every hour from the first to the last with movement in any of the periods. */
export function activeHours(used: number[]) {
  if (!used.length) return []
  const first = Math.min(...used)
  return Array.from({ length: Math.max(...used) - first + 1 }, (_, i) => first + i)
}
