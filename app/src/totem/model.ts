import type { Choices } from "../recipes.ts"

// Shapes of /api/totem. As in the store, nothing here carries costs, recipes, stock or staff.

export type TotemService = "Dine in" | "Pickup"
/** One product as the customer chose it. */
export type TotemLine = { id: string; productId: string; quantity: number; changes: Choices; notes: string }
export type TotemPayInput = {
  /** Made by the Totem before sending, so a repeat is the same payment. */
  id: string
  orderType: TotemService; /** By card, on the provider's page in the customer's phone. Otherwise by Pix. */ card: boolean
  /** To call the customer by. Empty when they skipped it. */
  name: string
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
  /** Page where the customer's phone follows the order, while the store is on the internet. */
  follow: string | null
}
/** An order just made at a Totem, for whoever missed the number. The Totem is in public, so only the first name. */
export type TotemRecent = { number: string; name: string; items: string; at: string }
export const recentMinutes = 15
/** What was typed as a name, fit for a slip and a queue. */
export const cleanName = (text: string) => text.replace(/[\p{Cc}\p{Cf}<>]/gu, "").replace(/\s+/g, " ").trim().slice(0, 40)
