export const methods = { cash: "Dinheiro", pix: "Pix", card: "Cartão" }
export type Method = keyof typeof methods

export type MovementKind = "deposit" | "withdrawal"
export type Movement = {
  id: number; kind: MovementKind; amount: number; reason: string; actor: string; createdAt: string
}
export type CashCommand =
  | { action: "move"; shiftId: number; kind: MovementKind; amount: string; reason: string; correctionCount: number }
  | { action: "reverse"; shiftId: number; paymentId: number; completed: boolean; reason: string; correctionCount: number }
  | { action: "open"; opening: string }
  | { action: "pay"; revision?: number; shiftId: number; orderId: string; method: Method; tendered?: string; courierId?: number }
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
