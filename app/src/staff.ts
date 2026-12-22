import { accessFrom, type Access, type Permission } from "./permissions.ts"
import type { Terminal } from "./terminals.ts"

export type Employee = {
  login: string
  role: { id: number; name: string; system?: boolean }
  /** Resolved by the server from the employee's current role on every request. */
  permissions: Permission[]
}

export function permissions(staff: Employee): Access {
  return accessFrom(staff.permissions)
}

export function canOperateShift(staff: Employee, openedBy: string) {
  const access = permissions(staff)
  return access["cash.allShifts"] || (access["cash.operate"] && staff.login === openedBy)
}

/**
 * Recording a receipt in the open drawer. On the Delivery screen anyone with cash.operate may,
 * whoever opened the drawer (owner request, 2026-12-21). Each receipt keeps who recorded it.
 */
export function canReceive(staff: Employee, openedBy: string, terminal: Terminal | null) {
  return canOperateShift(staff, openedBy) || (terminal === "Delivery" && permissions(staff)["cash.operate"])
}
