import type { Terminal } from "./terminals.ts"
import type { Employee } from "./staff.ts"
import type { Station } from "./domain.ts"
import type { Method } from "./cash.ts"

export type ManagementCommand =
  | { action: "add" | "role"; login: string; role: Employee["role"] }
  | { action: "disable" | "reset"; login: string }
  | { action: "revokeSession"; id: number }
  | { action: "revokeDevice"; id: string }
  | { action: "rename"; id: string; name: string }

export type ManagerData = {
  day: string
  total: number
  sales: Record<Method, { amount: number; count: number }>
  accounts: (Employee & { enabled: boolean })[]
  devices: {
    id: string; name: string; station: Station | null; terminal: Terminal | null; createdAt: string; current: boolean
    logins: { id: number; login: string; expiresAt: string; current: boolean }[]
  }[]
  events: {
    id: number; actor: string; action: string; target: string; detail: string; createdAt: string
  }[]
}
