import type { OrderSource, RestaurantOrder } from "./domain.ts"

/**
 * How money behaves, apart from the names managers choose. The drawer, fees and debts follow the category only.
 * cash and customerCredit have one method each, "cash" and "fiado", kept by the database.
 */
export const categories = {
  cash: "Dinheiro", pix: "Pix", credit: "Cartão de crédito", debit: "Cartão de débito", card: "Cartão sem distinção",
  meal: "Vale-refeição", food: "Vale-alimentação", wallet: "Carteira digital", transfer: "Transferência bancária",
  other: "Outro recebimento externo", customerCredit: "Fiado",
} as const
export type Category = keyof typeof categories
export const categoryList = Object.keys(categories) as Category[]
/** Categories a manager may give to a new method. */
export const openCategories = categoryList.filter(name => name !== "cash" && name !== "customerCredit") as Exclude<Category, "cash" | "customerCredit">[]
export const usesTerminal = (category: Category) => ["credit", "debit", "card", "meal", "food", "wallet", "pix", "other"].includes(category)
/** Somebody outside the restaurant holds this money until it settles. */
export const external = (category: Category) => category !== "cash" && category !== "customerCredit"

export const icons = { cash: "Cédula", pix: "Pix", card: "Cartão", voucher: "Vale", wallet: "Carteira", bank: "Banco", person: "Pessoa", other: "Recibo" } as const
export type IconName = keyof typeof icons

export const places = { counter: "Balcão", phone: "Telefone", kiosk: "Totem", dineIn: "Agora", pickup: "Levar", delivery: "Entrega" } as const
export type Place = keyof typeof places
export const placeList = Object.keys(places) as Place[]

/** A payment method as every screen knows it. Fees, accounts and notes stay in Gestão. */
export type MethodInfo = Record<Place, boolean> & {
  id: string; name: string; receiptName: string; icon: string; category: Category
  active: boolean; version: number
  /** The operator must say which terminal: it is required, or it changes the fee or the account. */
  pickTerminal: boolean
  confirm: boolean
  roleIds: number[]
  /** Compatible terminals in use. */
  terminals: { id: string; name: string; /** The Caixa sends the amount to it. */ charges?: boolean }[]
}
export type PaymentConfig = { version: number; courtesies: boolean; methods: MethodInfo[] }

const everywhere = { counter: true, phone: true, kiosk: true, dineIn: true, pickup: true, delivery: true }
const initial = (id: string, name: string, icon: string, category: Category): MethodInfo =>
  ({ ...everywhere, id, name, receiptName: name, icon, category, active: true, version: 0, pickTerminal: false, confirm: false, roleIds: [], terminals: [] })
/** The migration's starting point, for screens that have no snapshot yet. */
export const defaultPayments: PaymentConfig = { version: 0, courtesies: false, methods: [
  initial("cash", "Dinheiro", "cash", "cash"), initial("pix", "Pix", "pix", "pix"), 
  initial("credit", "Crédito", "card", "credit"), initial("debit", "Débito", "card", "debit"), { ...initial("card", "Cartão", "card", "card"), active: false }] }

export const cashMethod = "cash"
export const creditMethod = "fiado"

export type Sale = Pick<RestaurantOrder, "orderType"> & { source: OrderSource }
const typePlace = { "Dine in": "dineIn", Pickup: "pickup", Delivery: "delivery" } as const
const sourcePlace: Partial<Record<OrderSource, Place>> = { Counter: "counter", Kiosk: "kiosk", Phone: "phone" }

/** Both the channel and the kind of order must accept the method. WhatsApp and iFood follow the kind of order alone. */
export function fits(method: Record<Place, boolean>, sale: Sale) {
  const channel = sourcePlace[sale.source]
  return method[typePlace[sale.orderType]] && (!channel || method[channel])
}

export type Role = { id: number; system?: boolean }
export const allowedFor = (method: Pick<MethodInfo, "roleIds">, role: Role) => !method.roleIds.length || !!role.system || method.roleIds.includes(role.id)

/** Methods the operator can choose for this order, in the managers' order. */
export function choices(config: PaymentConfig, sale: Sale, role?: Role) {
  return config.methods.filter(m => m.active && fits(m, sale) && (!role || allowedFor(m, role)))
}

/** Methods that can be planned for the door or recorded with a new order. Fiado needs the Caixa, with the customer and limit. */
export const plannable = (list: MethodInfo[]) => list.filter(m => m.category !== "customerCredit")

export const methodName = (config: PaymentConfig, id: string) => config.methods.find(m => m.id === id)?.name ?? id

// ---- Fees. Amounts are integer centavos and percentages integer ten-thousandths of one percent, so nothing is rounded twice.

export type FeeRule = {
  /** 2.5% is 25000. */
  percent: number; fixedCents: number; settlementDays: number; businessDays: boolean; refundable: boolean
}

/** The percentage part, rounded half up to the centavo. */
export function percentFee(amountCents: number, percent: number) {
  return Number((BigInt(amountCents) * BigInt(percent) + 500_000n) / 1_000_000n)
}

/** Percentage part rounded first, then the fixed part, never more than the payment. */
export function feeOf(amountCents: number, rule: Pick<FeeRule, "percent" | "fixedCents">) {
  return Math.min(amountCents, percentFee(amountCents, rule.percent) + rule.fixedCents)
}

/**
 * Fee given back when `refundCents` more is refunded, after `beforeCents`. Only the percentage part returns, and only
 * when the rule says so. Working from the running total keeps several partial refunds equal to one.
 */
export function feeBack(amountCents: number, percent: number, beforeCents: number, refundCents: number) {
  const left = (refunded: number) => percentFee(Math.max(0, amountCents - refunded), percent)
  return left(beforeCents) - left(beforeCents + refundCents)
}

/** "2,5" or "2.4999" as ten-thousandths of one percent, up to 100. */
export function percentUnits(value: unknown) {
  if (typeof value !== "string" || !/^\d{1,3}([.,]\d{1,4})?$/.test(value)) return null
  const [whole, fraction = ""] = value.split(/[.,]/)
  const units = Number(whole) * 10_000 + Number(fraction.padEnd(4, "0"))
  return units <= 1_000_000 ? units : null
}
export const percentText = (units: number) => (units / 10_000).toLocaleString("pt-BR", { maximumFractionDigits: 4 }) + "%"

// ---- Settlement dates are plain São Paulo calendar days (YYYY-MM-DD).

const dayMs = 86_400_000
export const addDays = (day: string, days: number) => new Date(Date.parse(day) + days * dayMs).toISOString().slice(0, 10)

function easter(year: number) {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - c % 4) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451), n = h + l - 7 * m + 114
  return new Date(Date.UTC(year, Math.floor(n / 31) - 1, n % 31 + 1)).toISOString().slice(0, 10)
}

const fixedHolidays = new Set(["01-01", "04-21", "05-01", "09-07", "10-12", "11-02", "11-15", "11-20", "12-25"])
/** Days Brazilian banks do not settle: weekends, national holidays, Carnival and Corpus Christi. Local holidays are not known. */
export function bankClosed(day: string) {
  const weekday = new Date(Date.parse(day)).getUTCDay()
  if (weekday === 0 || weekday === 6 || fixedHolidays.has(day.slice(5))) return true
  const sunday = easter(Number(day.slice(0, 4)))
  return [-48, -47, -2, 60].some(offset => addDays(sunday, offset) === day)
}

/** With business days, a payment due on a closed day waits for the next open one, also with no delay. */
export function settlementDay(paidOn: string, days: number, businessDays: boolean) {
  if (!businessDays) return addDays(paidOn, days)
  let day = paidOn
  for (let left = days; left > 0;) {
    day = addDays(day, 1)
    if (!bankClosed(day)) left--
  }
  while (bankClosed(day)) day = addDays(day, 1)
  return day
}

// ---- Settings, as Gestão → Formas de pagamento reads and changes them.

export type State = "active" | "inactive" | "archived"
export type MethodSettings = Omit<MethodInfo, "active" | "pickTerminal" | "terminals"> & {
  state: State; terminalRequired: boolean; accountId: string | null; notes: string; terminalIds: string[]
  /** Receipts already use its category, so it cannot change. */
  used: boolean
}
export type TerminalSettings = { id: string; name: string; provider: string; identifier: string; notes: string; state: State; accountId: string | null; version: number; methodIds: string[]; /** Its id at Mercado Pago, when the Caixa charges on it. */ machineId: string | null }
export type AccountSettings = { id: string; name: string; institution: string; notes: string; state: State; version: number }
export type FeeRow = FeeRule & { id: number; methodId: string; terminalId: string | null; inherits: boolean; effectiveFrom: string; actor: string }
export type PaymentSettings = {
  version: number; courtesies: boolean; today: string
  methods: MethodSettings[]; terminals: TerminalSettings[]; accounts: AccountSettings[]; roles: { id: number; name: string }[]
  /** Null without permission to see fees. */
  fees: FeeRow[] | null
}
export type MethodFields = Pick<MethodSettings, "name" | "receiptName" | "icon" | "category" | "accountId" | "terminalRequired" | "confirm" | "roleIds" | "notes" | "terminalIds" | Place>
export type PaymentCommand =
  | { action: "saveMethod"; id?: string; version?: number; fields: MethodFields }
  | { action: "methodState"; id: string; version: number; state: State }
  | { action: "duplicateMethod"; id: string; name: string }
  | { action: "orderMethods"; ids: string[] }
  | { action: "saveTerminal"; id?: string; version?: number; fields: Pick<TerminalSettings, "name" | "provider" | "identifier" | "notes" | "accountId" | "methodIds"> }
  | { action: "terminalState"; id: string; version: number; state: State }
  | { action: "saveAccount"; id?: string; version?: number; fields: Pick<AccountSettings, "name" | "institution" | "notes"> }
  | { action: "accountState"; id: string; version: number; state: State }
  | { action: "addFee"; methodId: string; terminalId: string | null; effectiveFrom: string
      /** Null returns a terminal to the method's rule. */
      rule: { percent: string; fixed: string; settlementDays: number; businessDays: boolean; refundable: boolean } | null }
  | { action: "removeFee"; id: number }
  | { action: "courtesies"; enabled: boolean }

type Dated = { id: number; terminalId: string | null; methodId: string; inherits: boolean; effectiveFrom: string }
function latest<T extends Dated>(rows: T[], methodId: string, terminalId: string | null, day: string) {
  return rows.filter(r => r.methodId === methodId && r.terminalId === terminalId && r.effectiveFrom <= day)
    .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom) || b.id - a.id)[0]
}
/** The terminal's own rule replaces the method's as a whole. Undefined when neither has one: the fee is unknown. */
export function ruleInForce<T extends Dated>(rows: T[], methodId: string, terminalId: string | null, day: string): T | undefined {
  const own = terminalId ? latest(rows, methodId, terminalId, day) : undefined
  return own && !own.inherits ? own : latest(rows, methodId, null, day)
}
