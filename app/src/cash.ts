export const methods = { cash: "Dinheiro", pix: "Pix", card: "Cartão" }
export type Method = keyof typeof methods

type PaymentPart = { id: number; method: Method; remaining: number }
export type OrderReceipt = PaymentPart & { parts?: PaymentPart[] }

export function amountDue(order: { total: number; receipt?: OrderReceipt }) {
  return Math.max(0, Math.round(order.total * 100) - Math.round((order.receipt?.remaining ?? 0) * 100)) / 100
}

/** Split a confirmed refund across the original payment methods, newest first. */
export function refundParts(receipt: OrderReceipt, refund: number) {
  let left = Math.round(refund * 100)
  return (receipt.parts ?? [receipt]).flatMap(part => {
    const units = Math.min(left, Math.round(part.remaining * 100))
    left -= units
    return units > 0 ? [{ id: part.id, method: part.method, amount: units / 100 }] : []
  })
}

export type MovementKind = "deposit" | "withdrawal"
export type Movement = {
  id: number; kind: MovementKind; amount: number; reason: string; actor: string; createdAt: string
}
export type CashCommand =
  | { action: "move"; shiftId: number; kind: MovementKind; amount: string; reason: string; correctionCount: number }
  | { action: "reverse"; shiftId: number; paymentId: number; completed: boolean; reason: string; correctionCount: number }
  | { action: "open"; opening: string }
  | { action: "pay"; revision?: number; shiftId: number; orderId: string; method: Method; tendered?: string; courierId?: number; expectedDueCents?: number }
  | { action: "settle"; shiftId: number; courierId: number; orders: { orderId: string; revision: number }[] }
  | { action: "close"; shiftId: number; counted: string; paymentCount: number; correctionCount: number }

export type Receipt = {
  recordedBy: string
  refunded: boolean
  courier?: string
  id: number
  completed: boolean
  reversal: { actor: string; reason: string; at: string } | null
  number: string
  method: Method
  amount: number
  tendered: number
  paidAt: string
}

export type Drawer = {
  id: number
  openedBy: string
  openedAt: string
  opening: number
  totals: Record<Method, number>
  expected: number
  refunds: { number: string; method: Method; amount: number; reason: string; actor: string; at: string }[]
  receipts: Receipt[]
  correctionCount: number
  movements: Movement[]
  deposits: number
  withdrawals: number
  closedBy: string | null
  closedAt: string | null
  counted: number | null
  difference: number | null
}

// Inputs use reais. Convert directly to integer centavos without floating-point parsing.
export function cents(value: unknown) {
  if (typeof value !== "string" || !/^\d{1,12}([.,]\d{1,2})?$/.test(value)) return null
  const [whole, fraction = ""] = value.split(/[.,]/)
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"))
}
