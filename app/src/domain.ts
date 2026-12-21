import type { Delivery, DeliveryInput } from "./delivery.ts"
import type { Choices, Part } from "./recipes.ts"

export const stations = ["Grill", "Fryer", "Drinks", "HotDog", "Pizza", "Packing"] as const

export type Station = (typeof stations)[number]
export type OrderSource = "Counter" | "WhatsApp" | "iFood" | "Kiosk" | "Phone"
export type OrderStatus = "new" | "preparing" | "ready" | "completed"
export type StationTaskStatus = "pending" | "preparing" | "ready"

export interface StationTask {
  station: Station
  status: StationTaskStatus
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
  delivery?: Delivery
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
}

export type NewRestaurantOrder = Omit<RestaurantOrder, "number" | "stationTasks" | "paid" | "delivery"> & {
  /** Optional originating customer message, validated in the order transaction. */
  chatMessageId?: number
  delivery?: DeliveryInput
  /** Save the delivery customer with the order: a new profile, a new address or a refreshed saved one. */
  remember?: { label: string }
  /** Already paid (Pix online, or at the counter): recorded as a receipt in the open Caixa shift with the order. */
  payment?: { method: import("./cash.ts").Method; tendered: string }
}


export function stationsForOrder(order: RestaurantOrder): Station[] {
  const assigned = new Set(order.lines.flatMap((line) => line.stations))
  return stations.filter((station) => assigned.has(station))
}
