import type { NewRestaurantOrder, RestaurantOrder, OrderStatus, Station, StationTaskStatus } from "./domain"

const deviceTokenKey = "primos-device-token-v1"

export class ApiError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = "ApiError"
    this.status = status
  }
}

function storedDeviceToken(): string | null {
  try {
    return localStorage.getItem(deviceTokenKey)
  } catch {
    return null
  }
}

export function hasDeviceToken(): boolean {
  return Boolean(storedDeviceToken())
}

export function clearDeviceToken(): void {
  try {
    localStorage.removeItem(deviceTokenKey)
  } catch {
    // Keep the app usable in private browser modes with restricted storage.
  }
}

async function request<T>(path: string, init?: RequestInit, authenticated = true): Promise<T> {
  const headers = new Headers(init?.headers)
  headers.set("content-type", "application/json")
  const token = authenticated ? storedDeviceToken() : null
  if (token) headers.set("authorization", `Bearer ${token}`)
  const response = await fetch(path, {
    ...init,
    headers,
  })
  const value: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const message = value && typeof value === "object" && "error" in value && typeof value.error === "string"
      ? value.error
      : `Falha na API (${response.status})`
    throw new ApiError(message, response.status)
  }
  return value as T
}

export function getServerHealth(): Promise<{ ok: boolean; database: string; demo: boolean }> {
  return request<{ ok: boolean; database: string; demo: boolean }>("/api/health", undefined, false)
}

export async function pairDevice(pairingCode: string, deviceName: string): Promise<void> {
  const result = await request<{ token: string }>("/api/pair", {
    method: "POST",
    body: JSON.stringify({ pairingCode, deviceName }),
  }, false)
  try {
    localStorage.setItem(deviceTokenKey, result.token)
  } catch {
    throw new Error("Este navegador não permite salvar o pareamento. Ative o armazenamento local e tente novamente.")
  }
}

export function getOrders(): Promise<RestaurantOrder[]> {
  return request<RestaurantOrder[]>("/api/orders")
}

export function createOrder(order: NewRestaurantOrder): Promise<RestaurantOrder> {
  return request<RestaurantOrder>("/api/orders", { method: "POST", body: JSON.stringify(order) })
}

export function updateStationTask(id: string, station: Station, status: StationTaskStatus): Promise<RestaurantOrder> {
  return request<RestaurantOrder>(`/api/orders/${encodeURIComponent(id)}/stations/${encodeURIComponent(station)}`, {
    method: "PATCH",
    body: JSON.stringify({ status }),
  })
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
