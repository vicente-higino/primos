import type { Choice, Part } from "./recipes.ts"
export { menuItems } from "./recipes.ts"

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
  id: string
  name: string
  quantity: number
  notes?: string
  changes?: Record<string, Choice>
  parts?: Part[]
  stations: Station[]
}

export interface RestaurantOrder {
  id: string
  number: string
  source: OrderSource
  customer: string
  orderType: "Dine in" | "Pickup" | "Delivery"
  lines: OrderLine[]
  status: OrderStatus
  createdAt: string
  promisedAt: string
  total: number
  stationTasks: StationTask[]
}

export type NewRestaurantOrder = Omit<RestaurantOrder, "number" | "stationTasks">


export function stationsForOrder(order: RestaurantOrder): Station[] {
  const assigned = new Set(order.lines.flatMap((line) => line.stations))
  return stations.filter((station) => assigned.has(station))
}
