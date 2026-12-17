import type { Employee } from "./staff.ts"
import type { NewRestaurantOrder } from "./domain.ts"

export const terminals = ["Cashier", "Delivery", "Kiosk"] as const
export type Terminal = typeof terminals[number]
export const terminalLabels: Record<Terminal, string> = {
  Cashier: "Caixa", Delivery: "Delivery", Kiosk: "Totem de autoatendimento",
}

export function canSignIn(terminal: Terminal | null, role: Employee["role"]) {
  if (!terminal) return true
  if (terminal === "Kiosk") return false
  return role === "manager" || role === "cashier" || (terminal === "Delivery" && role === "attendant")
}

export function acceptsOrder(terminal: Terminal, order: NewRestaurantOrder) {
  if (terminal === "Delivery") return order.orderType === "Delivery" && !!order.delivery && order.source !== "Kiosk"
  if (terminal === "Cashier") return order.source === "Counter" && (order.orderType === "Delivery") === !!order.delivery
  return !order.delivery && order.orderType !== "Delivery" && order.source === "Kiosk"
}
