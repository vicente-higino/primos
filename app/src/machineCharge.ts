import type { Category } from "./payments.ts"

/** Charges the Caixa sends to a card machine of Mercado Pago (owner request, 2026-12-27). */
export type MachineChargeState = "creating" | "waiting" | "check" | "paid" | "refused" | "canceled" | "expired" | "failed"
/** While one is open, nothing else may receive, change or cancel its order, and the shift stays open. */
export const openStates = ["creating", "waiting", "check"] as const satisfies MachineChargeState[]
export const isOpen = (state: MachineChargeState) => (openStates as readonly string[]).includes(state)

export type MachineCharge = {
  id: string; orderId: string; number: string; terminalId: string; machine: string; methodId: string; method: string; cents: number; state: MachineChargeState
  cancelAsked: boolean
  /** Money that arrived and was not recorded. */
  problem: string | null
  /** One part of a split payment. */
  part: boolean; at: string
}
export const chargeDecisions = ["cancel", "approved", "declined", "resolved"] as const
export type ChargeDecision = typeof chargeDecisions[number]

/** A machine in the restaurant's Mercado Pago account. */
export type PointMachine = { id: string; model: string; serial: string; mode: "integrated" | "alone" | "unknown"; /** Our machine it is connected to. */ terminalId: string | null }

/** What the machine should ask for. Undefined lets the customer choose there. */
export function machineType(category: Category) {
  return category === "credit" ? "credit_card" : category === "debit" ? "debit_card" : category === "meal" || category === "food" ? "voucher_card"
    : category === "pix" || category === "wallet" ? "qr" : undefined
}

/** "NEWLAND_N950__N950NCB123" as its model and the serial number on the label. */
export function machineName(id: string) {
  const at = id.indexOf("__")
  return at < 0 ? { model: "Point", serial: id } : { model: id.slice(0, at).replaceAll("_", " "), serial: id.slice(at + 2) }
}

export const endedText: Partial<Record<MachineChargeState, string>> = {
  refused: "Pagamento recusado na maquininha. Cobre de novo ou escolha outra forma.",
  canceled: "Cobrança cancelada. Nada foi recebido.",
  expired: "O tempo da cobrança acabou. Nada foi recebido.",
  failed: "A cobrança não foi feita. Confira se a maquininha está ligada e com internet.",
}
