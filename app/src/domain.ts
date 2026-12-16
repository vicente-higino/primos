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

export const menuItems: Array<Pick<OrderLine, "name" | "stations"> & { price: number }> = [
  { name: "Smash burger", price: 32, stations: ["Grill", "Packing"] },
  { name: "Chicken sandwich", price: 29, stations: ["Fryer", "Packing"] },
  { name: "Fries", price: 12, stations: ["Fryer", "Packing"] },
  { name: "House lemonade", price: 9, stations: ["Drinks", "Packing"] },
  { name: "Cachorro-quente", price: 15, stations: ["HotDog", "Packing"] },
  { name: "Pizza", price: 40, stations: ["Pizza", "Packing"] },
  { name: "Cheeseburger combo", price: 42, stations: ["Grill", "Fryer", "Drinks", "Packing"] },
]

export function stationsForOrder(order: RestaurantOrder): Station[] {
  const assigned = new Set(order.lines.flatMap((line) => line.stations))
  return stations.filter((station) => assigned.has(station))
}
