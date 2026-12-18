import { accessFrom, type Access, type Permission } from "./permissions.ts"

export type Employee = {
  login: string
  role: { id: number; name: string }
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
