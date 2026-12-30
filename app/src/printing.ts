import type { Station } from "./domain.ts"

/** A USB printer on another computer: "agent:<PrintAgent id>:<Windows queue>". */
export function agentTarget(target: string) {
  const [, id, queue] = /^agent:([1-9]\d{0,8}):(.*)$/s.exec(target) ?? []
  return id ? { id: Number(id), queue } : null
}
export function targetName(target: string, agents: PrintAgent[] = []) {
  const remote = agentTarget(target)
  if (remote) return (agents.find(a => a.id === remote.id)?.name ?? "PC removido") + " · " + remote.queue
  return target === "virtual" ? "Virtual" : target.replace("tcp:", "Rede · ").replace("windows:", "Windows · ")
}
export const triggers = ["kitchen", "addition", "correction", "cancel", "packing", "receipt", "refund", "delivery", "closing"] as const
export type Trigger = typeof triggers[number]
export const printLabels = {
  kitchen: "Comanda", addition: "Acréscimo", correction: "Correção", cancel: "Cancelamento",
  packing: "Conferência", receipt: "Comprovante", refund: "Devolução", delivery: "Saída para entrega",
  closing: "Fechamento", test: "Teste",
}
export const simulations = ["normal", "offline", "paper", "failure", "unknown"] as const
export type Simulation = typeof simulations[number]
export type PrinterSettings = {
  name: string; target: string; width: 58 | 80; copies: number; large: boolean; spacing: number; cut: boolean
  enabled: boolean; stations: Station[]; triggers: Trigger[]; backupId: number | null; simulation: Simulation
}
export type PrinterConfig = PrinterSettings & { id: number; version: number }
export const printStates = {
  pending: "Na fila", sending: "Enviando", retry: "Nova tentativa", failed: "Falha", uncertain: "Conferir impressão",
  sent: "Enviado", captured: "Simulado", dismissed: "Encerrado", redirected: "Redirecionado", obsolete: "Superado",
}
/** A kitchen slip that did not come out, or may not have, shown in Pedidos while the kitchen has no screens. */
export type FailedSlip = { id: number; label: string; printer: string; uncertain: boolean; /** Waits because somebody paused the printer. */ paused?: boolean }
export type SlipCommand = { id: number; action: "again" | "printed" }
export type QueueEntry = {
  id: number; printerId: number; target: string; label: string; status: keyof typeof printStates
  note: string; attempts: number; createdAt: string; updatedAt: string
}
export function privateIPv4(ip: string) {
  const parts = ip.split(".")
  if (parts.length !== 4 || parts.some(v => !/^(0|[1-9]\d{0,2})$/.test(v) || Number(v) > 255)) return false
  const [a, b] = parts.map(Number)
  return a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31)
}

export type WindowsQueue = { name: string; supported: boolean }
/** installed: the agent enrolled with its installer at least once. online: it is waiting for jobs now. */
export type PrintAgent = { id: number; name: string; installed: boolean; online: boolean; queues: WindowsQueue[] }
export type PrintPanel = {
  agents: PrintAgent[]
  /** Private IPv4 addresses of the server, for the installer. */
  addresses: string[]; /** HTTPS address of the installed Primos. */ origin: string | null
  localSetup: boolean
  printers: PrinterConfig[]; jobs: QueueEntry[]; problems: number; pending: number; more: boolean
}
