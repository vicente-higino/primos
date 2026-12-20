import type { Employee } from "./staff.ts"
import type { NewRestaurantOrder } from "./domain.ts"

export const terminals = ["Cashier", "Delivery", "Kiosk"] as const
export type Terminal = typeof terminals[number]
export const terminalLabels: Record<Terminal, string> = {
  Cashier: "Caixa", Delivery: "Delivery", Kiosk: "Totem de autoatendimento",
}

// Dedicated terminals admit only employees who can do that terminal's work.
export function canSignIn(terminal: Terminal | null, staff: Pick<Employee, "permissions">) {
  if (!terminal) return true
  if (terminal === "Kiosk") return false
  const has = (permission: Employee["permissions"][number]) => staff.permissions.includes(permission)
  if (!has("orders.view")) return false
  if (terminal === "Cashier") return has("cash.operate")
  return has("orders.create") && has("delivery.dispatch")
}

export function acceptsOrder(terminal: Terminal, order: NewRestaurantOrder) {
  if (terminal === "Delivery") return order.orderType === "Delivery" && !!order.delivery && order.source !== "Kiosk"
  if (terminal === "Cashier") return order.source === "Counter" && (order.orderType === "Delivery") === !!order.delivery
  return !order.delivery && order.orderType !== "Delivery" && order.source === "Kiosk"
}
