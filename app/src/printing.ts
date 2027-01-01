import type { RestaurantOrder, Station } from "./domain.ts"
import { packingStation, type StationInfo } from "./stations.ts"
import { typeLabels } from "./ticketLabels.ts"

/** Existing tcp: destinations remain write-only. Only an explicitly selected profile may send a status command. */
export const paperPrefix = "tcp:paper:"
export const networkIP = (target: string) => target.slice(target.startsWith(paperPrefix) ? paperPrefix.length : 4)
export const paperLabels = {
  present: "Com papel", low: "Pouco papel", empty: "Sem papel", unknown: "Sensor sem resposta válida", offline: "Sem conexão",
}
export type Paper = keyof typeof paperLabels
export type PaperReading = { state: Paper; at: string }
export const agentVersion = 2
export type AgentInfo = { version: number; startup: "boot" | "login"; spooler?: boolean }
export function agentDescription(info?: AgentInfo) {
  if (!info) return ""
  if (info.version < agentVersion) return "Agente desatualizado"
  return "Agente v" + info.version + (info.startup === "boot" ? " · Inicia com o Windows" : " · Inicia ao entrar no Windows")
}

/** A USB printer on another computer: "agent:<PrintAgent id>:<Windows queue>". */
export function agentTarget(target: string) {
  const [, id, queue] = /^agent:([1-9]\d{0,8}):(.*)$/s.exec(target) ?? []
  return id ? { id: Number(id), queue } : null
}
export function targetName(target: string, agents: PrintAgent[] = []) {
  const remote = agentTarget(target)
  if (remote) return (agents.find(a => a.id === remote.id)?.name ?? "PC removido") + " · " + remote.queue
  if (target.startsWith(paperPrefix)) return "Rede · " + networkIP(target) + " · Sensor de papel"
  return target === "virtual" ? "Virtual" : target.replace("tcp:", "Rede · ").replace("windows:", "Windows · ")
}
export const triggers = ["order", "kitchen", "addition", "correction", "cancel", "packing", "receipt", "refund", "delivery", "closing"] as const
export type Trigger = typeof triggers[number]
export const printLabels = {
  order: "Pedido",
  kitchen: "Comanda", addition: "Acréscimo", correction: "Correção", cancel: "Cancelamento",
  packing: "Conferência", receipt: "Comprovante", refund: "Devolução", delivery: "Saída para entrega",
  closing: "Fechamento", test: "Teste",
}
export type OrderType = RestaurantOrder["orderType"]
export const orderTypes = ["Dine in", "Pickup", "Delivery"] as const satisfies readonly OrderType[]
/** Slips to prepare, pack or check an order. Only these follow the order types of a printer. */
export const typedTriggers: readonly Trigger[] = ["order", "kitchen", "addition", "correction", "cancel", "packing"]
export const simulations = ["normal", "offline", "paper", "failure", "unknown"] as const
export type Simulation = typeof simulations[number]
export type PrinterSettings = {
  name: string; target: string; width: 58 | 80; copies: number; large: boolean; spacing: number; cut: boolean
  enabled: boolean; stations: Station[]; triggers: Trigger[]; orderTypes: OrderType[]; joined: boolean; backupId: number | null; simulation: Simulation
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
export type PrintAgent = { id: number; name: string; installed: boolean; online: boolean; queues: WindowsQueue[]; info?: AgentInfo }
export type PrintPanel = {
  agents: PrintAgent[]
  paper?: Record<number, PaperReading>
  /** Private IPv4 addresses of the server, for the installer. */
  addresses: string[]; /** HTTPS address of the installed Primos. */ origin: string | null
  localSetup: boolean
  printers: PrinterConfig[]; jobs: QueueEntry[]; problems: number; pending: number; more: boolean
}

/** The ready-made arrangement: one printer at the counter, one for deliveries and one in the kitchen. */
export const roles = ["counter", "delivery", "kitchen"] as const
export type Role = typeof roles[number]
export const roleLabels: Record<Role, string> = { counter: "Caixa", delivery: "Entrega", kitchen: "Cozinha" }
type Rules = Pick<PrinterSettings, "stations" | "triggers" | "orderTypes" | "joined">
export function roleRules(role: Role, stations: StationInfo[]): Rules {
  if (role === "kitchen") return { triggers: ["kitchen", "addition", "correction", "cancel"], orderTypes: [...orderTypes], joined: true,
    stations: stations.filter(s => !s.archived && s.id !== packingStation).map(s => s.id) }
  return role === "counter" ? { triggers: ["order", "receipt", "refund", "closing"], orderTypes: ["Dine in", "Pickup"], stations: [], joined: false }
    : { triggers: ["order"], orderTypes: ["Delivery"], stations: [], joined: false }
}

/** Order types left without a slip that other types have. Stations no printer serves at all are told in Estações. */
export function routeWarnings(printers: Pick<PrinterConfig, "enabled" | "triggers" | "orderTypes" | "stations">[], stations: StationInfo[]) {
  const active = printers.filter(p => p.enabled)
  const missing = (list: typeof active) => list.length ? orderTypes.filter(type => !list.some(p => p.orderTypes.includes(type))) : []
  const say = (what: string, types: OrderType[]) => types.length ? [what + " · Nenhuma impressora ativa para " + types.map(t => typeLabels[t]).join(" e ") + "."] : []
  return [...say(printLabels.order, missing(active.filter(p => p.triggers.includes("order")))),
    ...stations.filter(s => !s.archived).flatMap(s => say(printLabels.kitchen + " de " + s.name,
      missing(active.filter(p => p.triggers.includes("kitchen") && p.stations.includes(s.id)))
        // Whoever packs reads the whole order on the Pedido slip.
        .filter(type => s.id !== packingStation || !active.some(p => p.triggers.includes("order") && p.orderTypes.includes(type)))))]
}

/** Tell the team once per computer when several destinations share the same problem. */
export function equipmentWarnings(printers: Pick<PrinterConfig, "id" | "name" | "target" | "enabled">[], agents: PrintAgent[], paper: PrintPanel["paper"]) {
  const issues = new Set<string>()
  for (const agent of agents) {
    if (!agent.installed || !agent.online) continue
    if (agent.info && agent.info.version < agentVersion) issues.add(agent.name + " · Agente desatualizado. Toque em Reinstalar.")
    if (agent.info?.spooler === false) issues.add(agent.name + " · Confira o serviço de impressão do Windows.")
  }
  for (const printer of printers) {
    if (!printer.enabled) continue
    const remote = agentTarget(printer.target)
    if (remote) {
      const agent = agents.find(a => a.id === remote.id)
      if (!agent?.installed) issues.add(printer.name + " · Configure o computador da impressora.")
      else if (!agent.online) issues.add(agent.name + " · Confira a rede e se o agente está em execução.")
      else if (agent.info?.spooler !== false && !agent.queues.some(q => q.name === remote.queue && q.supported))
        issues.add(printer.name + " · Confira a fila no Windows de " + agent.name + ".")
    }
    const state = paper?.[printer.id]?.state
    if (state && state !== "present") issues.add(printer.name + " · " + paperLabels[state] + ". " + (
      state === "low" ? "Separe outra bobina." : state === "empty" ? "Troque a bobina e feche a tampa."
        : state === "offline" ? "Confira a rede e a alimentação." : "Confira se o modelo aceita a consulta de papel."))
  }
  return [...issues]
}
