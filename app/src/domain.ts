import type { Delivery, DeliveryInput } from "./delivery.ts"
import type { Choices, Part } from "./recipes.ts"

/** Identity of a kitchen station. Names, order and archiving live in the Station table; see stations.ts. */
export type Station = string
export type OrderSource = "Counter" | "WhatsApp" | "iFood" | "Kiosk" | "Phone" | "Online"
export type OrderStatus = "new" | "preparing" | "ready" | "completed"
export type StationTaskStatus = "pending" | "preparing" | "ready"

export interface StationTask {
  station: Station
  status: StationTaskStatus
  /** When the station finished, while it is ready. Missing when nobody recorded it. */
  readyAt?: string
}

export interface OrderLine {
  /** Units carried over from earlier revisions, never part of a new order request. */
  prepared?: Partial<Record<Station, number>>
  productId?: string
  id: string
  name: string
  quantity: number
  notes?: string
  changes?: Choices
  parts?: Part[]
  stations: Station[]
}

export interface Correction {
  action: string
  reason: string
  actor: string
  /** Employee who approved with their PIN when the actor lacked the permission. */
  approvedBy?: string
  at: string
  beforeTotal: number
  afterTotal: number
  refund: number
}

export interface RestaurantOrder {
  simulatedChat?: boolean
  contactPhone?: string
  preferredMethod?: import("./cash.ts").Method
  customerId?: number
  customerVersion?: number
  revision?: number
  canceled?: boolean
  corrections?: Correction[]
  /** Latest receipt ID and method, net collected across all receipts, and a breakdown for split payments. */
  receipt?: import("./cash.ts").OrderReceipt
  /** Cortesia in force: the part of the total the customer will not pay. */
  courtesy?: number
  /** Promotions, coupons, rewards, cashback and staff discounts, already out of the total. */
  benefits?: import("./crm/model.ts").OrderBenefits
  delivery?: Delivery
  /** Nothing left to receive: paid, given away, or both. */
  paid?: boolean
  menuVersion?: number
  id: string
  number: string
  source: OrderSource
  customer: string
  /** Accepted from iFood: its short number there, and whether iFood has already canceled it. */
  marketplace?: { displayId: string; canceled?: boolean }
  /** Paid to iFood: settled for the restaurant, but never money in the Caixa. */
  onlinePaid?: boolean
  /** Scheduled: the kitchen receives it at this time. */
  heldUntil?: string
  /** Held until the Caixa records its Pix. `saidAt`: the customer says it was paid, which proves nothing. */
  pix?: { code: string; payBy: string; saidAt?: string }
  /** Note for the whole order, shown on every station ticket. */
  notes?: string
  orderType: "Dine in" | "Pickup" | "Delivery"
  lines: OrderLine[]
  status: OrderStatus
  createdAt: string
  promisedAt: string
  /** When the order last became ready; sent with the live list and history while it is ready or closed. */
  readyAt?: string
  /** Start of the current preparation, including a restart after a manager edit. */
  preparingAt?: string
  total: number
  stationTasks: StationTask[]
  /**
   * Only on a kitchen screen, which does not receive the other stations: its own station when that is the last one
   * unfinished, or null. Elsewhere it is worked out from stationTasks. Read it through `lastStation`.
   */
  lastStation?: Station | null
}

export type NewRestaurantOrder = Omit<RestaurantOrder, "number" | "stationTasks" | "lastStation" | "paid" | "delivery" | "courtesy" | "benefits"> & {
  /** What to apply. The server works it out again and refuses another total. */
  benefits?: import("./crm/model.ts").BenefitRequest
  /** Checked by the route: who approved a staff discount beyond the actor's own permission. */
  discountApproval?: string
  /** Set by the route when whoever gave or approved the discount may pass the store's limit. */
  discountUnlimited?: boolean
  /** Someone else's login and PIN, sent once with a staff discount and never stored. */
  approval?: { login: string; pin: string }
  /** Optional originating customer message, validated in the order transaction. */
  chatMessageId?: number
  /** The browser tab sending the draft, refused once another tab has taken it over. */
  draftHolder?: string
  delivery?: DeliveryInput
  /** Save the delivery customer with the order: a new profile, a new address or a refreshed saved one. */
  remember?: { label: string }
  /** Already paid (Pix online, or at the counter): recorded as a receipt in the open Caixa shift with the order. */
  payment?: import("./cash.ts").PaidWith & { tendered: string }
}
