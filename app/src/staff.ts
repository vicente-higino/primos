export const roles = {
  manager: "Gerente", cashier: "Caixa", attendant: "Atendente", kitchen: "Cozinha",
}
export type Employee = { login: string; role: keyof typeof roles }

export function canOperateShift(staff: Employee, openedBy: string) {
  return staff.role === "manager" || (staff.role === "cashier" && staff.login === openedBy)
}

export function permissions({ role }: Employee) {
  return {
    manage: role === "manager",
    sell: role !== "kitchen",
    prepare: role === "manager" || role === "kitchen",
    cash: role === "manager" || role === "cashier",
  }
}
