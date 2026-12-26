import type { Choices } from "../recipes.ts"

// Shapes of /api/totem. As in the store, nothing here carries costs, recipes, stock or staff.

export type TotemService = "Dine in" | "Pickup"
/** One product as the customer chose it. */
export type TotemLine = { id: string; productId: string; quantity: number; changes: Choices; notes: string }
export type TotemPayInput = {
  /** Made by the Totem before sending, so a repeat is the same payment. */
  id: string
  orderType: TotemService; /** By card, on the provider's page in the customer's phone. Otherwise by Pix. */ card: boolean
  lines: TotemLine[]; menuVersion: number; expectedCents: number
}
export type TotemPayment = {
  /** `confirming`: paid, and becoming an order. `returned`: paid, could not be made, and the money goes back. */
  state: "preparing" | "open" | "review" | "refused" | "failed" | "confirming" | "paid" | "returned" | "canceled"
  card: boolean; cents: number
  /** What the QR code says: the Pix code, or the address of the card page. */
  code: string | null
  /** Milliseconds left to pay. The clock of the Totem may be wrong. */
  left: number
  /** Of the order, once paid. */
  number: string | null
  /** Why it could not be made, for the customer. */
  message: string
}
