import type { Terminal } from "./terminals.ts"
import type { Employee } from "./staff.ts"
import type { Station } from "./domain.ts"
import type { Method } from "./cash.ts"
import type { Permission } from "./permissions.ts"

/** The roster entry of a courier account: one that has no login yet, or a new one. */
export type CourierChoice = { id: number } | { name: string }

export type ManagementCommand =
  | { action: "add"; login: string; roleId: number; password?: string; courier?: CourierChoice }
  | { action: "reset"; login: string; password?: string }
  | { action: "role"; login: string; roleId: number; courier?: CourierChoice }
  | { action: "disable"; login: string }
  | { action: "clearPin"; login: string }
  | { action: "revokeSession"; id: number }
  | { action: "revokeDevice"; id: string }
  | { action: "rename"; id: string; name: string }
  | { action: "stations"; id: string; stations: Station[] }
  | { action: "approveOutside"; id: string; login: string }
  | { action: "createRole"; name: string; permissions: Permission[] }
  | { action: "updateRole"; id: number; version: number; name: string; permissions: Permission[] }
  | { action: "archiveRole"; id: number; version: number; archived: boolean }
  | { action: "deleteRole"; id: number; version: number }

export type RoleSummary = {
  id: number; name: string; permissions: Permission[]; system: boolean; archived: boolean; version: number; accounts: number
}

/** Each section is null when the employee's role does not include it. */
export type ManagerData = {
  /** Own drawer still open and not counted: sales totals stay hidden until it closes. */
  blind?: boolean
  report: { day: string; total: number; sales: Record<Method, { name: string; amount: number; count: number }> } | null
  accounts: (Pick<Employee, "login" | "role"> & { enabled: boolean; pin: boolean; pinLocked: boolean; courier: string | null })[] | null
  /** Couriers on the roster without a login. */
  couriers: { id: number; name: string }[] | null
  roles: RoleSummary[] | null
  devices: {
    id: string; name: string; station: Station | null; otherStations?: Station[]; terminal: Terminal | null; createdAt: string; current: boolean
    /** A phone that asked to be used outside the restaurant, and for whom. manager: with everything that login's role opens. */
    outside: "pending" | "approved" | null; outsideLogin: string | null; manager: boolean
    logins: { id: number; login: string; expiresAt: string; current: boolean }[]
  }[] | null
  events: {
    id: number; actor: string; action: string; target: string; detail: string; createdAt: string
  }[] | null
}
