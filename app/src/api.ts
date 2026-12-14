import type { RestaurantOrder, OrderStatus } from "./domain"

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers)
  headers.set("content-type", "application/json")
  const response = await fetch(path, {
    ...init,
    headers,
  })
  const value: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const message = value && typeof value === "object" && "error" in value && typeof value.error === "string"
      ? value.error
      : `Falha na API (${response.status})`
    throw new Error(message)
  }
  return value as T
}

export function getOrders(): Promise<RestaurantOrder[]> {
  return request<RestaurantOrder[]>("/api/orders")
}

export function createOrder(order: Omit<RestaurantOrder, "number">): Promise<RestaurantOrder> {
  return request<RestaurantOrder>("/api/orders", { method: "POST", body: JSON.stringify(order) })
}

export function advanceOrder(id: string, status: OrderStatus): Promise<RestaurantOrder> {
  return request<RestaurantOrder>(`/api/orders/${encodeURIComponent(id)}/status`, {
    method: "PATCH",
    body: JSON.stringify({ status }),
  })
}

export function resetDemoOrders(): Promise<RestaurantOrder[]> {
  return request<RestaurantOrder[]>("/api/demo/reset", { method: "POST" })
}
