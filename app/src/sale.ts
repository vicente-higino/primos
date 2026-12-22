import type { Menu } from "./catalog"
import type { Customer } from "./customers"
import type { DeliveryInput } from "./delivery"
import type { OrderSource, RestaurantOrder } from "./domain"
import type { Draft } from "./recipes"
import type { RepeatFlag } from "./review"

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
  /** Set while the draft came from Repetir: what to check before sending. */
  repeated?: Repeated
  /** Menu revision the draft was priced against; null while the draft is empty. */
  cartMenu: Menu | null
}

/** `before` and `now` are item subtotals without the delivery fee. */
export type Repeated = { id: string; number: string; before: number; now: number; unavailable: string[]; flags: RepeatFlag[]; address?: string; otherAddress?: boolean; dismissed?: boolean }

export const blankRemember = { on: true, label: "" }
export const blankDelivery: DeliveryInput = {
  address: "", reference: "", phone: "", minutes: 45, fee: "0", collection: "prepaid", tendered: "",
}
export const blankSale: Sale = {
  customer: "", remember: blankRemember, source: "Counter", orderType: "Dine in", delivery: blankDelivery, draft: [], notes: "", cartMenu: null,
}

/** "sent" empties the sale after it is saved but keeps the channel and order type for the next one. */
export type SaleChange = Partial<Sale> | "sent"

export function saleReducer(sale: Sale, change: SaleChange): Sale {
  if (change === "sent") return { ...blankSale, source: sale.source, orderType: sale.orderType }
  return { ...sale, ...change }
}
