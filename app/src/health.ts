import type { Rehearsal } from "./backups.ts"
import type { Station } from "./domain.ts"
import type { TunnelStatus } from "./network.ts"
import type { Terminal } from "./terminals.ts"

export type Connection = "active" | "disconnected" | "inactive"
/** Screens confirm the server's heartbeat about every 30 seconds, so this allows one lost confirmation. */
export const freshFor = 75_000
/** Longer than a night closed. */
export const inactiveAfter = 24 * 3600_000

/**
 * An open stream alone proves little: a sleeping or unplugged tablet can leave it open. A screen counts as active only
 * while it also confirms. Phones outside have no confirmation route, so their stream decides.
 */
export function connection(open: boolean, seenAt: number | null, now: number, outside = false): Connection {
  if (open && (outside || (seenAt !== null && now - seenAt <= freshFor))) return "active"
  return seenAt !== null && now - seenAt <= inactiveAfter ? "disconnected" : "inactive"
}

export type DeviceHealth = {
  id: string; name: string; station: Station | null; otherStations?: Station[]; terminal: Terminal | null
  /** Login of a phone approved for use outside. */
  outsideLogin: string | null
  state: Connection; lastSeenAt: string | null
  /** A Caixa or Delivery terminal, or a general screen, where nobody is signed in. */
  signedOut: boolean
}
export type PrinterHealth = {
  id: number; name: string; virtual: boolean
  /** ok: the last slip was handed over. Nothing confirms the paper, so it is never called available. */
  state: "ok" | "unavailable" | "check" | "unknown" | "paused"
  note: string; lastAt: string | null
}
export type AgentHealth = { id: number; name: string; installed: boolean; state: Connection; lastSeenAt: string | null }
export type BackupHealth = {
  rehearsal?: Rehearsal
  latest: string | null; daily: boolean; dailyFailed: boolean; overdue: boolean
  outside: { sentAt: string | null; failed: boolean; late: boolean } | null
}
export type UpdateHealth = { supported: boolean; available: string | null; checkedAt: string | null; phase: "idle" | "downloading" | "installing"; problem: string }

/** Sections are null without their permission. "unavailable": the server could not read it. */
export type HealthView = {
  store: { local: "off" | "running" | "failed"; tunnel: TunnelStatus["phase"] | "unset" } | "unavailable" | null
  mercadoPago: { automaticPix: boolean; credentials: boolean } | null
  /** What someone has to act on, or null while it is off. */
  whatsapp?: { stopped: boolean; warnings: string[]; pulledAt: string | null } | null
  now: string; startedAt: string; version: string
  devices: { list: DeviceHealth[]; revoked: { id: string; name: string; at: string }[] } | null
  printing: { printers: PrinterHealth[]; agents: AgentHealth[]; failed: number; uncertain: number; retry: number; pending: number } | null
  data: { backups: BackupHealth | "unavailable"; update: UpdateHealth; disk: { free: number; total: number; low: boolean } | "unavailable" } | null
}

export type HealthWarning = { text: string; severity: "error" | "warning"; page: "Dispositivos" | "Impressoras" | "Dados" | "Loja online" | "Integrações" }

export function healthWarnings({ devices, printing, data, store, whatsapp }: HealthView): HealthWarning[] {
  const list: HealthWarning[] = []
  const add = (page: HealthWarning["page"], severity: HealthWarning["severity"], text: string) => list.push({ page, severity, text })
  // Closing a browser tab or signing out of a till is normal. A dedicated screen that vanished is not.
  for (const device of devices?.list ?? [])
    if ((device.station || device.terminal) && device.state === "disconnected" && !device.signedOut)
      add("Dispositivos", "warning", device.name + " · Sem conexão")
  if (printing) {
    for (const printer of printing.printers) if (printer.state === "unavailable")
      add("Impressoras", "error", printer.name + " · " + (printer.note || "Indisponível"))
    if (printing.failed) add("Impressoras", "error", "Impressões com falha · " + printing.failed)
    if (printing.uncertain) add("Impressoras", "warning", "Impressões para conferir no papel · " + printing.uncertain)
  }
  if (store === "unavailable") add("Loja online", "warning", "Não foi possível consultar a loja")
  else if (store?.local === "failed") add("Loja online", "error", "Loja online indisponível no servidor")
  else if (store?.local === "running" && store.tunnel === "failed") add("Loja online", "error", "Falha na conexão da loja com a internet")
  for (const text of whatsapp?.warnings ?? []) add("Integrações", "error", "WhatsApp · " + text)
  if (data) {
    const { backups, disk, update } = data
    if (backups === "unavailable") add("Dados", "error", "Não foi possível ler as cópias")
    else {
      const test = backups.rehearsal
      if (test && test.result !== "passed" && test.result !== "running")
        add("Dados", "error", test.result === "space" ? "Sem espaço para o ensaio de restauração" : "Ensaio de restauração não concluído")
      if (backups.dailyFailed) add("Dados", "error", "Falha na cópia diária")
      else if (backups.overdue) add("Dados", "error", "Cópia diária atrasada")
      if (backups.outside?.failed) add("Dados", "error", "Falha na cópia externa")
      else if (backups.outside?.late) add("Dados", "warning", "Cópia externa atrasada")
    }
    if (disk === "unavailable") add("Dados", "warning", "Não foi possível consultar o espaço em disco")
    else if (disk.low) add("Dados", "error", "Pouco espaço em disco")
    if (update.problem) add("Dados", "error", "A última atualização falhou")
    else if (update.available) add("Dados", "warning", "Versão " + update.available + " disponível")
  }
  return list.sort((a, b) => Number(b.severity === "error") - Number(a.severity === "error"))
}
