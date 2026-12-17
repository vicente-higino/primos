export const methods = { cash: "Dinheiro", pix: "Pix", card: "Cartão" }
export type Method = keyof typeof methods

export type CashCommand =
  | { action: "open"; opening: string }
  | { action: "pay"; shiftId: number; orderId: string; method: Method; tendered?: string }
  | { action: "close"; shiftId: number; counted: string; paymentCount: number }

export type Receipt = {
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
  receipts: Receipt[]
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
