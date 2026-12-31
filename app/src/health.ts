import type { BackupHealth, OutsideProblem } from "./backups.ts"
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
export type UpdateHealth = { supported: boolean; available: string | null; checkedAt: string | null; phase: "idle" | "downloading" | "installing"; problem: string }

/** Sections are null without their permission. "unavailable": the server could not read it. */
export type HealthView = {
  store: { local: "off" | "running" | "failed"; tunnel: TunnelStatus["phase"] | "unset" } | "unavailable" | null
  mercadoPago: { automaticPix: boolean; credentials: boolean } | null
  /** What someone has to act on, or null while it is off. */
  whatsapp?: { stopped: boolean; warnings: string[]; heardAt: string | null } | null
  now: string; startedAt: string; version: string
  devices: { list: DeviceHealth[]; revoked: { id: string; name: string; at: string }[] } | null
  printing: { printers: PrinterHealth[]; agents: AgentHealth[]; failed: number; uncertain: number; retry: number; pending: number } | null
  data: { backups: BackupHealth | "unavailable"; /** When Primos came back by itself after a power cut or a fault, for a day. */ interruptedAt: string | null; update: UpdateHealth; disk: { free: number; total: number; low: boolean } | "unavailable" } | null
}

export type HealthWarning = { text: string; severity: "error" | "warning"; /** What to do about it. */ next?: string; page: "Dispositivos" | "Impressoras" | "Dados" | "Loja online" | "Integrações" }

const days = (from: string, now: number) => Math.floor((now - Date.parse(from)) / 86_400_000)
const outsideSteps: Record<OutsideProblem, string> = {
  missing: "Conecte a unidade ou confira a rede. As cópias locais continuam funcionando.",
  denied: "O Primos não pode gravar nessa pasta. Confira a permissão da unidade.",
  space: "Libere espaço na unidade ou use outra.",
  damaged: "Escolha a pasta e a senha de novo. Se repetir, troque a unidade.",
  failed: "Confira a unidade e toque em Enviar agora.",
}

/** Problems with the copies, the same in Diagnóstico and in Dados. */
export function backupWarnings(backups: BackupHealth | "unavailable", now: number): Pick<HealthWarning, "text" | "severity" | "next">[] {
  if (backups === "unavailable") return [{ severity: "error", text: "Não foi possível ler as cópias", next: "Confira o disco deste computador antes de continuar o dia." }]
  const list: ReturnType<typeof backupWarnings> = [], { rehearsal: test, attempt, outside } = backups
  if (test && test.result !== "passed" && test.result !== "running") list.push(test.result === "space"
    ? { severity: "error", text: "Sem espaço para o ensaio de restauração", next: "Libere espaço no disco e toque em Salvar e testar cópia." }
    : { severity: "error", text: "Ensaio de restauração não concluído", next: "Guarde as cópias anteriores e toque em Salvar e testar cópia. Se falhar de novo, chame o suporte." })
  // Weekly, with some days for a computer that was off.
  else if (backups.daily && test?.lastSuccess && days(test.lastSuccess, now) > 10) list.push({ severity: "warning", text: `Recuperação sem teste há ${days(test.lastSuccess, now)} dias`, next: "Toque em Salvar e testar cópia." })
  const save = attempt?.problem === "space" ? "Libere espaço no disco e toque em Salvar cópia agora." : "Toque em Salvar cópia agora."
  if (backups.scheduleDamaged) list.push({ severity: "error", text: "Horário das cópias ilegível", next: "Só a cópia diária foi mantida. Salve o horário de novo em Dados." })
  if (backups.dailyFailed) list.push({ severity: "error", text: "Falha na cópia diária", next: save })
  else if (backups.overdue) list.push({ severity: "error", text: "Cópia diária atrasada", next: save })
  else if (backups.hourlyFailed) list.push({ severity: "error", text: "Falha na cópia por hora", next: save })
  else if (backups.hourlyOverdue) list.push({ severity: "error", text: "Cópia por hora atrasada", next: save })
  else if (attempt?.problem) list.push({ severity: "error", text: "A última cópia local falhou", next: save })
  const age = outside?.sentAt ? days(outside.sentAt, now) : 0
  if (outside?.failed) list.push({ severity: "error", text: "Falha na cópia externa" + (age > 0 ? ` · Desatualizada há ${age} ${age === 1 ? "dia" : "dias"}` : ""), next: outsideSteps[outside.problem ?? "failed"] })
  else if (outside?.late) list.push({ severity: "warning", text: "Cópia externa atrasada", next: "Toque em Enviar agora." })
  return list
}

export function healthWarnings({ devices, printing, data, store, whatsapp, now }: HealthView): HealthWarning[] {
  const list: HealthWarning[] = []
  const add = (page: HealthWarning["page"], severity: HealthWarning["severity"], text: string, next?: string) => list.push({ page, severity, text, next })
  // Closing a browser tab or signing out of a till is normal. A dedicated screen that vanished is not.
  for (const device of devices?.list ?? [])
    if ((device.station || device.terminal) && device.state === "disconnected" && !device.signedOut)
      add("Dispositivos", "warning", device.name + " · Sem conexão")
  if (printing) {
    for (const printer of printing.printers) if (printer.state === "unavailable")
      add("Impressoras", "error", printer.name + " · " + (printer.note || "Indisponível"), "Confira se está ligada, com papel e fechada.")
    if (printing.failed) add("Impressoras", "error", "Impressões com falha · " + printing.failed, "Confira a impressora e tente de novo cada uma.")
    if (printing.uncertain) add("Impressoras", "warning", "Impressões para conferir no papel · " + printing.uncertain, "Veja se cada uma saiu antes de imprimir de novo.")
  }
  if (store === "unavailable") add("Loja online", "warning", "Não foi possível consultar a loja")
  else if (store?.local === "failed") add("Loja online", "error", "Loja online indisponível no servidor")
  else if (store?.local === "running" && store.tunnel === "failed") add("Loja online", "error", "Falha na conexão da loja com a internet")
  for (const text of whatsapp?.warnings ?? []) add("Integrações", "error", "WhatsApp · " + text)
  if (data) {
    const { backups, disk, update, interruptedAt } = data
    for (const warning of backupWarnings(backups, Date.parse(now) || Date.now())) list.push({ page: "Dados", ...warning })
    if (interruptedAt) add("Dados", "warning", "O servidor voltou a funcionar após uma interrupção", "Confira os últimos pedidos, os pagamentos e as impressões para conferir.")
    if (disk === "unavailable") add("Dados", "warning", "Não foi possível consultar o espaço em disco", "Confira no Windows quanto espaço está livre.")
    else if (disk.low) add("Dados", "error", "Pouco espaço em disco", "Apague arquivos que não são do Primos. Sem espaço, a base de dados para.")
    if (update.problem) add("Dados", "error", "A última atualização falhou", "A versão anterior continua. Veja o motivo em Dados antes de tentar de novo.")
    else if (update.available) add("Dados", "warning", "Versão " + update.available + " disponível")
  }
  return list.sort((a, b) => Number(b.severity === "error") - Number(a.severity === "error"))
}
