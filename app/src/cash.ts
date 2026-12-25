import type { Category } from "./payments.ts"

/** Identity of a payment method. Names, order and rules live in the PaymentMethod table; see payments.ts. Only "cash" is physical money. */
export type Method = string

/** name and terminal are the ones in use when the money was received. */
type PaymentPart = { id: number; method: Method; name: string; terminal?: string; remaining: number; /** A provider received it, and gives it back. */ online?: boolean }
export type OrderReceipt = PaymentPart & { parts?: PaymentPart[] }

/** What the customer still owes: the total without what was received or given away. */
export function amountDue(order: { total: number; receipt?: OrderReceipt; courtesy?: number }) {
  return Math.max(0, Math.round(order.total * 100) - Math.round((order.receipt?.remaining ?? 0) * 100) - Math.round((order.courtesy ?? 0) * 100)) / 100
}

/** Split a confirmed refund across the original payment methods, newest first. */
export function refundParts(receipt: OrderReceipt, refund: number): { id: number; method: Method; name: string; amount: number; online?: boolean }[] {
  let left = Math.round(refund * 100)
  return (receipt.parts ?? [receipt]).flatMap(part => {
    const units = Math.min(left, Math.round(part.remaining * 100))
    left -= units
    return units > 0 ? [{ id: part.id, method: part.method, name: part.name, amount: units / 100, ...(part.online ? { online: true } : {}) }] : []
  })
}

export type MovementKind = "deposit" | "withdrawal"
export type Movement = {
  id: number; kind: MovementKind; amount: number; reason: string; actor: string; createdAt: string
}
/** How money is being received: the method, its terminal, and the operator's word that it was checked when the method asks for it. */
export type PaidWith = { method: Method; terminalId?: string; confirmed?: boolean; methodVersion?: number }
export type CashCommand =
  | { action: "move"; shiftId: number; kind: MovementKind; amount: string; reason: string; correctionCount?: number }
  | { action: "reverse"; shiftId: number; paymentId: number; completed: boolean; reason: string; correctionCount?: number }
  | { action: "replace"; shiftId: number; paymentId: number; tendered?: string; reason: string; correctionCount?: number } & PaidWith
  | { action: "open"; opening: string }
  /** amountCents: one part of a split payment; without it, the whole balance. planned: the method agreed for the door, when another one was used. */
  | { action: "pay"; revision?: number; shiftId: number; orderId: string; tendered?: string; courierId?: number; expectedDueCents?: number; amountCents?: number; planned?: Method } & PaidWith
  | { action: "settle"; shiftId: number; courierId: number; orders: { orderId: string; revision: number }[]; terminals?: Record<Method, string>; confirmed?: boolean }
  /** Money for a Fiado debt. Never another sale. */
  | { action: "repay"; shiftId: number; customerId: number; amountCents: number; expectedDebtCents: number; tendered?: string } & PaidWith
  | { action: "close"; shiftId: number; counted: string; paymentCount: number; correctionCount?: number }
  /** After closing: the cash left for the next shift and why the count differed. Each is recorded once. */
  | { action: "follow"; shiftId: number; kept?: string; reason?: string }

/**
 * R$ 200,00 or more in change. The largest note is R$ 200, so nobody hands over that much extra: it is almost
 * always a slip such as 5000 for 50,00.
 */
export const unusualChange = (dueCents: number, tenderedCents: number) => tenderedCents - dueCents >= 20_000

export type CashEntry = { value: string; confirmed: boolean }

/** Whether this cash settles the amount due (centavos): enough, and any unusual change confirmed. */
export function cashSettles(due: number, { value, confirmed }: CashEntry) {
  const received = cents(value)
  return received !== null && received >= due && (confirmed || !unusualChange(due, received))
}

export type Receipt = {
  /** The method recorded by mistake, on the receipt that corrected it. */
  correctedFrom?: Method
  /** The right method, on the reversed receipt it was corrected from. */
  correctedTo?: Method
  recordedBy: string
  refunded: boolean
  courier?: string
  id: number
  /** Null for a Fiado repayment, which names its customer. */
  orderId: string | null
  customer?: string
  completed: boolean
  reversal: { actor: string; reason: string; at: string } | null
  number: string
  method: Method
  /** As it was called when the money was received. */
  methodName: string
  terminalId?: string
  terminal?: string
  amount: number
  tendered: number
  paidAt: string
}

/** A shift's net receipts in one method. */
export type MethodTotal = { method: Method; name: string; category: Category; amount: number; count: number }

export type CourierTotal = { courier: string; count: number; total: number; methods: Record<Method, { name: string; amount: number }> }

/** Settled courier collections in a shift, per courier, in centavos. Reversed receipts are left out. */
export function courierTotals(receipts: Receipt[]): CourierTotal[] {
  const rows = new Map<string, CourierTotal>()
  for (const row of receipts) {
    if (!row.courier || row.reversal) continue
    const units = Math.round(row.amount * 100)
    const entry = rows.get(row.courier) ?? { courier: row.courier, count: 0, total: 0, methods: {} }
    entry.count++
    entry.total += units
    entry.methods[row.method] = { name: row.methodName, amount: (entry.methods[row.method]?.amount ?? 0) + units }
    rows.set(row.courier, entry)
  }
  return [...rows.values()].sort((a, b) => b.total - a.total || a.courier.localeCompare(b.courier, "pt-BR"))
}

export type Drawer = {
  id: number
  openedBy: string
  openedAt: string
  opening: number
  /** Net receipts per method ID. Leaves cash out while the count is blind. */
  totals: Record<Method, number>
  /** The same totals with their names, in the managers' order. */
  methods: MethodTotal[]
  /** Fiado debts received in this shift, already inside the totals. */
  repaid: number
  /** Null while the shift is open for staff who must count without knowing it. */
  expected: number | null
  refunds: { number: string; method: Method; name: string; amount: number; reason: string; actor: string; at: string }[]
  receipts: Receipt[]
  correctionCount: number
  movements: Movement[]
  deposits: number
  withdrawals: number
  closedBy: string | null
  closedAt: string | null
  counted: number | null
  difference: number | null
  /** Cash left in the drawer for the next shift, and why the count differed. Null until someone says. */
  kept: number | null
  differenceReason: string | null
  differenceBy: string | null
}

/** Something about this closed shift is still unsaid. */
export const unfinished = (drawer: Drawer) => !!drawer.closedAt && (drawer.kept === null || (!!drawer.difference && !drawer.differenceReason))

/** Cash the last shift left in the drawer, to compare with the next opening count. */
export type LeftCash = { shiftId: number; amount: number; by: string; at: string }

export type ShiftFilter = { who?: string; from?: string; to?: string; difference?: boolean }

/** A difference in words: money missing or money over. */
export const differenceName = (value: number) => value < 0 ? "Falta" : value > 0 ? "Sobra" : "Diferença"

// Inputs use reais. Convert directly to integer centavos without floating-point parsing.
// Dots separate thousands only when centavos follow, as in 1.234,50: 1.234 alone could be either.
export function cents(value: unknown) {
  if (typeof value !== "string") return null
  if (/^\d{1,3}(\.\d{3}){1,3},\d{1,2}$/.test(value)) value = value.replaceAll(".", "")
  if (!/^\d{1,12}([.,]\d{1,2})?$/.test(value as string)) return null
  const [whole, fraction = ""] = (value as string).split(/[.,]/)
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"))
}
