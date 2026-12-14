import { demoOrders } from "./demoData"
import type { RestaurantOrder } from "./domain"

const storageKey = "primos-restaurant-orders-v1"

export function loadOrders(): RestaurantOrder[] {
  try {
    const saved = localStorage.getItem(storageKey)
    if (!saved) return demoOrders
    const value: unknown = JSON.parse(saved)
    return Array.isArray(value) ? (value as RestaurantOrder[]) : demoOrders
  } catch {
    return demoOrders
  }
}

export function saveOrders(orders: RestaurantOrder[]): void {
  try {
    localStorage.setItem(storageKey, JSON.stringify(orders))
  } catch {
    // Keep the current session usable when browser storage is unavailable.
  }
}
