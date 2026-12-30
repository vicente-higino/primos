import { toCsv } from "./csv.ts"
import type { OrderSource, RestaurantOrder } from "./domain.ts"

// Product contribution and peak hours in Gestão → Financeiro. Amounts are integer centavos.

/** One product over the orders whose payment was completed in the period. */
export type ProductAmounts = {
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
  /** The part of `recorded` and `estimated` that is packaging. */
  packaging: number
  /** What iFood keeps of these sales, by the rate registered in Financeiro. Outside the gross contribution. */
  commission: number
  /** Units sold through iFood before any rate was registered. */
  unchargedUnits: number
}
export type ProductSales = ProductAmounts & { id: string; name: string; /** Of today's menu, or empty when the product left it. */ category: string }
/** One product in one channel and order type. The cells of a product add up to its row, centavo by centavo. */
export type ProductCell = ProductAmounts & { id: string; source: OrderSource; type: RestaurantOrder["orderType"] }

export type ProductReport = OrderFigures & {
  from: string
  to: string
  products: ProductSales[]
  cells: ProductCell[]
  groups: OrderGroup[]
  /** On sale today and without one unit sold in the period. */
  unsold: Pick<ProductSales, "id" | "name" | "category">[]
  /** São Paulo day of each product's first order, whatever the period. */
  first: Record<string, string>
  previous: ProductPeriod | null
}
export type ProductPeriod = Pick<ProductReport, "from" | "to" | "products" | "cells" | "groups">
/** Figures of whole orders, which no product row can hold. Together with the products they explain every receipt. */
export type OrderFigures = {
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
  /** Commission of these orders, the part on delivery fees included, and the orders without a rate. Null without permission. */
  commission: { total: number; unknown: number } | null
}
export type OrderGroup = OrderFigures & { source: OrderSource; type: RestaurantOrder["orderType"] }

type Amounts = Pick<ProductAmounts, "gross" | "discounts" | "reversals" | "recorded" | "estimated" | "missingUnits">
export const netSales = (row: Amounts) => row.gross - row.discounts - row.reversals
/** Ingredients and packaging. */
export const ingredientCost = (row: Amounts) => row.recorded + row.estimated
export const grossContribution = (row: Amounts) => netSales(row) - ingredientCost(row)
/** What is left after the channel's commission too. */
export const afterCommission = (row: Amounts & Pick<ProductAmounts, "commission">) => grossContribution(row) - row.commission
/** Null when a cost is missing, since the margin would look better than it is, or without sales. */
export const margin = (row: Amounts) => row.missingUnits || netSales(row) <= 0 ? null : grossContribution(row) / netSales(row)

/**
 * The margin of the products whose costs are all known, and how much of the sales they are. One drink without a cost must not
 * hide the rest of the restaurant, and must not count as free either.
 */
export function knownMargin(rows: ProductAmounts[]) {
  const known = sumProducts(rows.filter(row => !row.missingUnits)), all = netSales(sumProducts(rows)), value = margin(known)
  return { margin: value, share: value === null || all <= 0 ? 0 : netSales(known) / all }
}

export const lowMargin = .3
/** With costs missing a loss is already certain, but a good result is not. */
export function verdict(row: Amounts): "loss" | "low" | "unknown" | "fine" {
  if (grossContribution(row) < 0) return "loss"
  if (row.missingUnits) return "unknown"
  const share = margin(row)
  return share !== null && share < lowMargin ? "low" : "fine"
}

/** What one unit sold brought in, cost and left, in centavos. The cost of canceled food weighs on the units that were sold. */
export function perUnit(row: ProductAmounts) {
  if (!row.units) return null
  const price = netSales(row) / row.units
  return { price, cost: row.missingUnits ? null : ingredientCost(row) / row.units, contribution: row.missingUnits ? null : grossContribution(row) / row.units }
}

/** Against the same product before. Null where either side cannot be known. Margin in points (0.05 is 5 p.p.), cost as a share. */
export type Change = { margin: number | null; cost: number | null; contribution: number | null; units: number }
export function changeOf(row: ProductAmounts, before: ProductAmounts | undefined): Change | null {
  if (!before) return null
  const [now, old] = [margin(row), margin(before)], [cost, was] = [perUnit(row)?.cost, perUnit(before)?.cost]
  return { margin: now === null || old === null ? null : now - old, cost: cost == null || !was ? null : cost / was - 1,
    contribution: row.missingUnits || before.missingUnits ? null : grossContribution(row) - grossContribution(before), units: row.units - before.units }
}

export const productViews = ["sold", "best", "margin", "low", "falling", "loss", "gaps", "dearer"] as const
export type ProductView = typeof productViews[number]
/** Smaller movements are the ordinary mix of options and discounts. */
const smallestChange = .01
export function productView<T extends ProductSales>(rows: T[], view: ProductView, before: ReadonlyMap<string, ProductAmounts> = new Map()): T[] {
  const by = (value: (row: T) => number) => (a: T, b: T) => value(b) - value(a) || a.name.localeCompare(b.name, "pt-BR")
  const change = (row: T, key: "margin" | "cost") => changeOf(row, before.get(row.id))?.[key] ?? 0
  switch (view) {
    case "sold": return [...rows].sort(by(row => row.units))
    case "best": return rows.filter(row => !row.missingUnits && grossContribution(row) > 0).sort(by(grossContribution))
    case "margin": return rows.filter(row => margin(row) !== null).sort(by(row => margin(row)!))
    case "low": return rows.filter(row => margin(row) !== null).sort(by(row => -margin(row)!))
    case "falling": return rows.filter(row => change(row, "margin") <= -smallestChange).sort(by(row => -change(row, "margin")))
    case "loss": return rows.filter(row => verdict(row) === "loss").sort(by(row => -grossContribution(row)))
    case "gaps": return rows.filter(row => row.missingUnits || row.estimatedUnits || row.approximateUnits).sort(by(row => row.missingUnits || row.estimatedUnits))
    case "dearer": return rows.filter(row => change(row, "cost") >= smallestChange).sort(by(row => change(row, "cost")))
  }
}

const noAmounts: ProductAmounts = { units: 0, canceled: 0, gross: 0, discounts: 0, reversals: 0, recorded: 0, estimated: 0, estimatedUnits: 0, missingUnits: 0, approximateUnits: 0, packaging: 0, commission: 0, unchargedUnits: 0 }
export const amountKeys = Object.keys(noAmounts) as (keyof ProductAmounts)[]
export function sumProducts(rows: ProductAmounts[]) {
  const total = { ...noAmounts }
  for (const row of rows) for (const key of amountKeys) total[key] += row[key]
  return total
}

export type ProductScope = { source?: OrderSource; type?: RestaurantOrder["orderType"]; category?: string; product?: string }
type Placed = { source: OrderSource; type: RestaurantOrder["orderType"] }
const within = ({ source, type }: ProductScope) => (row: Placed) => (!source || row.source === source) && (!type || row.type === type)
/** The rows of one channel, order type, category or product. Screens and files use this, so both always show the same. */
export function scopedProducts(period: Pick<ProductPeriod, "products" | "cells">, scope: ProductScope): ProductSales[] {
  const named = period.products.filter(row => (!scope.category || row.category === scope.category) && (!scope.product || row.id === scope.product))
  if (!scope.source && !scope.type) return named
  const cells = new Map<string, ProductCell[]>()
  for (const cell of period.cells.filter(within(scope))) cells.set(cell.id, [...cells.get(cell.id) ?? [], cell])
  return named.flatMap(({ id, name, category }) => cells.has(id) ? [{ ...sumProducts(cells.get(id)!), id, name, category }] : [])
}
export function sumFigures(groups: OrderFigures[]): OrderFigures {
  const total: OrderFigures = { orders: 0, received: 0, refunded: 0, fees: 0, unpriced: { orders: 0, total: 0 }, looseCost: 0, partial: 0, online: { orders: 0, total: 0 }, free: { orders: 0, total: 0 },
    processing: groups.some(g => !g.processing) ? null : { total: 0, unknown: 0 }, commission: groups.some(g => !g.commission) ? null : { total: 0, unknown: 0 } }
  for (const g of groups) {
    for (const key of ["orders", "received", "refunded", "fees", "looseCost", "partial"] as const) total[key] += g[key]
    for (const key of ["unpriced", "online", "free"] as const) { total[key].orders += g[key].orders; total[key].total += g[key].total }
    for (const key of ["processing", "commission"] as const) { const [sum, own] = [total[key], g[key]]; if (sum && own) { sum.total += own.total; sum.unknown += own.unknown } }
  }
  return total
}
export const scopedFigures = (period: Pick<ProductPeriod, "groups">, scope: ProductScope) => sumFigures(period.groups.filter(within(scope)))

/** Products sold in each channel, with the fees that belong to its orders and never to a product. */
export type ChannelRow = { source: OrderSource; amounts: ProductAmounts; known: ReturnType<typeof knownMargin>; figures: OrderFigures }
export function channelRows(period: Pick<ProductPeriod, "products" | "cells" | "groups">, scope: Omit<ProductScope, "source"> = {}): ChannelRow[] {
  return [...new Set(period.groups.map(g => g.source))].map(source => { const rows = scopedProducts(period, { ...scope, source }); return { source, amounts: sumProducts(rows), known: knownMargin(rows), figures: scopedFigures(period, { ...scope, source }) } })
    .filter(row => row.figures.orders || row.figures.online.orders).sort((a, b) => netSales(b.amounts) - netSales(a.amounts))
}

/** One ingredient of one product over the period. Cost in centavos; their sum is the product's cost. */
export type IngredientShare = { id: number; name: string; unit: string; packaging: boolean; quantity: number; cost: number; /** Part of the cost at today's price. */ estimated: number; /** Some of it had no known cost. */ missing: boolean }
export type ProductDetail = { from: string; to: string; id: string; name: string; category: string; amounts: ProductAmounts; cells: ProductCell[]; ingredients: IngredientShare[]
  previous: Omit<ProductDetail, "previous" | "id" | "name" | "category"> | null }
/** Recorded cost of one unit of measure of an ingredient, in centavos. Null when some of it had none. */
export const unitCostOf = (row: Pick<IngredientShare, "cost" | "quantity" | "missing">) => row.missing || row.quantity <= 0 ? null : row.cost / row.quantity

/** `about` goes under the rows: the period, the filters and what the figures leave out. */
export function productCsv(rows: ProductSales[], before: ReadonlyMap<string, ProductAmounts> = new Map(), about: string[] = []) {
  const share = (row: ProductAmounts) => { const value = margin(row); return value === null ? "" : Math.round(value * 1000) / 10 }
  const points = (row: ProductSales) => { const value = changeOf(row, before.get(row.id))?.margin; return value == null ? "" : Math.round(value * 1000) / 10 }
  // Only for whoever sees it, and only when there is some.
  const kept = rows.some(row => row.commission || row.unchargedUnits)
  return toCsv([["Produto", "Quantidade vendida", "Quantidade cancelada", "Vendas brutas", "Descontos", "Devoluções", "Vendas líquidas",
    "Custo registrado", "Custo estimado (preço atual)", "Contribuição bruta", "Margem bruta %", "Unidades com custo estimado", "Unidades sem custo completo", "Unidades com preço rateado",
    "Categoria", "Embalagens (dentro do custo)", "Preço médio", "Custo médio", "Contribuição por unidade", "Mudança da margem (p.p.)", ...(kept ? ["Comissão do iFood", "Contribuição após comissão"] : [])],
  ...rows.map(row => [row.name, row.units, row.canceled, ...[row.gross, row.discounts, row.reversals, netSales(row), row.recorded, row.estimated,
    grossContribution(row)].map(value => value / 100), share(row), row.estimatedUnits, row.missingUnits, row.approximateUnits, row.category, row.packaging / 100,
    ...unitCells(row), points(row), ...(!kept ? [] : row.unchargedUnits ? ["", ""] : [row.commission / 100, afterCommission(row) / 100])]), ...about.map(line => [line])])
}

const unitCells = (row: ProductAmounts) => { const unit = perUnit(row); return [unit?.price, unit?.cost, unit?.contribution].map(value => value == null ? "" : Math.round(value) / 100) }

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
