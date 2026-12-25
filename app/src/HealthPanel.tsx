import type { ReactNode } from "react"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { healthWarnings, type Connection, type DeviceHealth, type HealthView, type PrinterHealth } from "./health"
import { useLive } from "./live"
import { Notice } from "./Shell"
import { managementPanel, managementRow, summaryClass } from "./styles"
import { terminalLabels } from "./terminals"
import { Loading } from "./ui"
import { usePolling } from "./usePolling"
import { useStations } from "./useStations"

export type HealthPage = "Dispositivos" | "Impressoras" | "Dados"
const when = (date: string) => new Date(date).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })
const gigabytes = (bytes: number) => (bytes / 1024 ** 3).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " GB"
const connections: Record<Connection, readonly [label: string, tone: string]> = {
  active: ["Ativo", "text-ok"], disconnected: ["Desconectado", "text-warning"], inactive: ["Inativo", "text-muted"],
}
const printerStates: Record<PrinterHealth["state"], readonly [label: string, tone: string]> = {
  ok: ["Último envio concluído", "text-ok"], unavailable: ["Indisponível", "text-danger"], check: ["Conferir papel", "text-warning"],
  unknown: ["Sem envio recente", "text-muted"], paused: ["Pausada", "text-muted"],
}
const order: Connection[] = ["disconnected", "active", "inactive"]

function Row({ title, detail, state, tone = "" }: { title: string; detail?: ReactNode; state: string; tone?: string }) {
  return <div className={managementRow}>
    <div><b>{title}</b>{detail && <small>{detail}</small>}</div>
    <b className={tone}>{state}</b>
  </div>
}

function Panel({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return <section aria-label={title} className={managementPanel}>
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><Typography variant="h2">{title}</Typography>{action}</div>
    {children}
  </section>
}

const seen = (at: string | null) => at ? "Última comunicação em " + when(at) : "Sem comunicação registrada"

function Devices({ devices, open }: { devices: NonNullable<HealthView["devices"]>; open: () => void }) {
  const { screenName } = useStations()
  const kind = (device: DeviceHealth) => device.station ? "KDS · " + screenName(device)
    : device.terminal ? terminalLabels[device.terminal] : device.outsideLogin ? "Fora do restaurante · " + device.outsideLogin : "Painel geral"
  const row = (device: DeviceHealth) => <Row key={device.id} title={device.name}
    detail={<>{kind(device)}{device.signedOut && " · Sem login"}<br />{seen(device.lastSeenAt)}</>}
    state={connections[device.state][0]} tone={connections[device.state][1]} />
  const current = devices.list.filter(device => device.state !== "inactive").sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state))
  const dedicated = current.filter(device => device.station || device.terminal)
  const others = current.filter(device => !device.station && !device.terminal)
  const inactive = devices.list.filter(device => device.state === "inactive")
  return <Panel title="Dispositivos" action={<Button onClick={open}>Ver dispositivos</Button>}>
    <p className="!my-0 !text-current">Ativos agora · {devices.list.filter(device => device.state === "active").length}</p>
    {dedicated.length > 0 && <><h3 className="mt-5 mb-2 font-bold">Cozinha e terminais</h3>{dedicated.map(row)}</>}
    {others.length > 0 && <><h3 className="mt-5 mb-2 font-bold">Outras telas</h3>{others.map(row)}</>}
    {inactive.length > 0 && <details className="mt-3"><summary className={summaryClass}>Inativos há mais de 24 h · {inactive.length}</summary>{inactive.map(row)}</details>}
    {devices.revoked.length > 0 && <details><summary className={summaryClass}>Revogados recentemente · {devices.revoked.length}</summary>
      {devices.revoked.map(device => <Row key={device.id + device.at} title={device.name} detail={"Revogado em " + when(device.at)} state="Revogado" tone="text-muted" />)}
    </details>}
  </Panel>
}

function Printing({ printing, open }: { printing: NonNullable<HealthView["printing"]>; open: () => void }) {
  return <Panel title="Impressão" action={<Button onClick={open}>Ver impressoras</Button>}>
    <Row title="Impressões com falha" state={String(printing.failed)} tone={printing.failed ? "text-danger" : ""} />
    <Row title="Para conferir no papel" state={String(printing.uncertain)} tone={printing.uncertain ? "text-warning" : ""} />
    <Row title="Na fila" detail={printing.retry > 0 && printing.retry + " em nova tentativa"} state={String(printing.pending)} />
    <h3 className="mt-5 mb-2 font-bold">Impressoras</h3>
    {printing.printers.map(printer => <Row key={printer.id} title={printer.name + (printer.virtual ? " · Virtual" : "")}
      detail={[printer.note, printer.lastAt && "Último envio em " + when(printer.lastAt)].filter(Boolean).join(" · ")}
      state={printerStates[printer.state][0]} tone={printerStates[printer.state][1]} />)}
    {printing.agents.length > 0 && <><h3 className="mt-5 mb-2 font-bold">Computadores de impressão</h3>
      {printing.agents.map(agent => <Row key={agent.id} title={agent.name} detail={seen(agent.lastSeenAt)}
        state={agent.installed ? connections[agent.state][0] : "Não instalado"} tone={agent.installed ? connections[agent.state][1] : "text-muted"} />)}</>}
  </Panel>
}

function Stored({ data: { backups, disk, update }, version, open }: { data: NonNullable<HealthView["data"]>; version: string; open: () => void }) {
  const updateState = update.phase === "downloading" ? "Baixando" : update.phase === "installing" ? "Instalando"
    : update.problem ? "Falhou" : update.available ? update.available + " disponível"
    : !update.supported ? "Só no Primos instalado" : update.checkedAt ? "Atualizado" : "Não verificado"
  return <Panel title="Dados e versão" action={<Button onClick={open}>Ver dados</Button>}>
    {backups === "unavailable" ? <Row title="Cópias" state="Indisponível" tone="text-danger" /> : <>
      <Row title="Cópia diária" detail={backups.latest ? "Última cópia local em " + when(backups.latest) : "Nenhuma cópia local"}
        state={!backups.daily ? "Desligada na demonstração" : backups.dailyFailed ? "Falhou" : backups.overdue ? "Atrasada" : "Em dia"}
        tone={!backups.daily ? "text-muted" : backups.dailyFailed || backups.overdue ? "text-danger" : "text-ok"} />
      <Row title="Cópia externa" detail={backups.outside && (backups.outside.sentAt ? "Último envio em " + when(backups.outside.sentAt) : "Nenhum envio")}
        state={!backups.outside ? "Não configurada" : backups.outside.failed ? "Falhou" : backups.outside.late ? "Atrasada" : backups.outside.sentAt ? "Em dia" : "Aguardando"}
        tone={!backups.outside ? "text-muted" : backups.outside.failed ? "text-danger" : backups.outside.late ? "text-warning" : backups.outside.sentAt ? "text-ok" : ""} />
    </>}
    <Row title={"Versão " + version} detail={update.problem || (update.checkedAt && "Verificado em " + when(update.checkedAt))}
      state={updateState} tone={update.problem ? "text-danger" : update.available ? "text-warning" : ""} />
    <Row title="Espaço livre no disco" detail={disk !== "unavailable" && "De " + gigabytes(disk.total)}
      state={disk === "unavailable" ? "Indisponível" : gigabytes(disk.free)} tone={disk !== "unavailable" && disk.low ? "text-danger" : ""} />
  </Panel>
}

export default function HealthPanel({ refresh, section }: { refresh: number; section: (page: HealthPage) => void }) {
  const { online } = useLive()
  // Keeps asking while disconnected: this screen has to tell a stopped server from a stopped database. Reads again at once on reconnection.
  const { data, failed, status } = usePolling<HealthView>("/api/manager/health", true, 15_000, refresh * 2 + Number(online))
  if (status === 403) return <Notice severity="warning">Sua função não permite ver a saúde do sistema.</Notice>
  const database = failed && status === 503
  const down = failed ? !database : !online
  if (!data && !failed) return <Loading page>Consultando o sistema…</Loading>
  const current = data && !failed && online ? data : undefined
  const warnings = current ? healthWarnings(current) : []
  return <div className="grid gap-5">
    <Panel title="Saúde do sistema">
      <Row title="Servidor" detail={current && "Ligado desde " + when(current.startedAt)} state={down ? "Sem conexão" : "Disponível"} tone={down ? "text-danger" : "text-ok"} />
      <Row title="Banco de dados" state={database ? "Indisponível" : down ? "Sem leitura" : "Disponível"} tone={database ? "text-danger" : down ? "text-muted" : "text-ok"} />
      {current && !current.data && <Row title="Versão" state={current.version} />}
      {!current && <Notice severity="error">{data ? "Última leitura em " + when(data.now) + ". " : ""}Tentando novamente…</Notice>}
      {current && (warnings.length ? <ul aria-label="Avisos" className="m-0 mt-4 list-none border-0 border-t border-solid border-rule p-0 pt-3">
        {warnings.map(({ text, severity, page }) => <li key={page + text} className={managementRow}>
          <b className={severity === "error" ? "text-danger" : "text-warning"}>{text}</b>
          <Button aria-label={`Abrir ${page} · ${text}`} onClick={() => section(page)}>Abrir {page}</Button>
        </li>)}
      </ul> : <p className="!mb-0 font-semibold !text-ok">Nenhum aviso</p>)}
    </Panel>
    {current && <div className="grid grid-cols-2 items-start gap-5 max-[960px]:grid-cols-1">
      {current.devices && <Devices devices={current.devices} open={() => section("Dispositivos")} />}
      {(current.printing || current.data) && <div className="grid gap-5">
        {current.printing && <Printing printing={current.printing} open={() => section("Impressoras")} />}
        {current.data && <Stored data={current.data} version={current.version} open={() => section("Dados")} />}
      </div>}
    </div>}
  </div>
}
