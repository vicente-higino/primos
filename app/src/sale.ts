import type { Menu } from "./catalog.ts"
import type { Customer } from "./customers.ts"
import type { DeliveryInput } from "./delivery.ts"
import type { OrderSource, RestaurantOrder } from "./domain.ts"
import type { Draft } from "./recipes.ts"
import type { RepeatFlag } from "./review.ts"
import { forAnother, noAsk, type AskedBenefits } from "./crm/quoteBody.ts"

/** The order being keyed in Novo pedido. It survives closing the dialog so the operator can continue it. */
export type Sale = {
  chat?: { id: number; phone: string; body: string }
  customer: string
  profile?: Customer
  remember: { on: boolean; label: string }
  source: OrderSource
  orderType: RestaurantOrder["orderType"]
  delivery: DeliveryInput
  draft: Draft[]
  /** Note for the whole order. */
  notes: string
  /** Coupons, rewards and other benefits asked for. The server prices them. */
  benefits: AskedBenefits
  /** Payment method for offers that depend on it, on orders without delivery. */
  method: string
  /** Set while the draft came from Repetir or was recovered with changes: what to check before sending. */
  repeated?: Repeated
  /** Menu revision the draft was priced against; null while the draft is empty. */
  cartMenu: Menu | null
}

/** `before` and `now` are item subtotals without the delivery fee. */
export type Repeated = { id: string; /** Absent for a recovered draft or a combination. */ number?: string; /** Came from a combination of Novo pedido. */ shortcut?: boolean; warnings?: string[]; before: number; now: number; unavailable: string[]; flags: RepeatFlag[]; address?: string; otherAddress?: boolean; dismissed?: boolean }

export const blankRemember = { on: true, label: "" }
export const blankDelivery: DeliveryInput = {
  address: "", reference: "", phone: "", minutes: 45, fee: "0", collection: "prepaid", tendered: "",
}
export const blankSale: Sale = {
  customer: "", remember: blankRemember, source: "Counter", orderType: "Dine in", delivery: blankDelivery, draft: [], notes: "", benefits: noAsk, method: "", cartMenu: null,
}

/** "clear" empties a sent or discarded sale but keeps the channel and order type for the next one. */
export type SaleChange = Partial<Sale> | "clear"

export function saleReducer(sale: Sale, change: SaleChange): Sale {
  if (change === "clear") return { ...blankSale, source: sale.source, orderType: sale.orderType }
  const next = { ...sale, ...change }
  // Points, rewards and cashback belong to the customer they were read for.
  if (sale.profile?.id !== undefined && next.profile?.id !== sale.profile.id) next.benefits = forAnother(next.benefits)
  return next
}
