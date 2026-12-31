import type { ReactNode } from "react"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { rehearsalLabels } from "./backups"
import { agentDescription, paperLabels } from "./printing"
import { healthWarnings, type Connection, type DeviceHealth, type HealthView, type PrinterHealth } from "./health"
import { useLive } from "./live"
import { Notice } from "./Shell"
import { managementPanel, managementRow, summaryClass } from "./styles"
import { terminalLabels } from "./terminals"
import { Loading } from "./ui"
import { explainUpdate, updateFailure } from "./updates"
import { usePolling } from "./usePolling"
import { useStations } from "./useStations"

type HealthPage = "Dispositivos" | "Impressoras" | "Dados" | "Loja online" | "store/status" | "integrations/mercado-pago" | "integrations/whatsapp-live"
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
  const active = others.filter(device => device.state === "active")
  const closed = others.filter(device => device.state === "disconnected")
  const inactive = devices.list.filter(device => device.state === "inactive")
  return <Panel title="Dispositivos" action={<Button onClick={open}>Ver dispositivos</Button>}>
    <p className="!my-0 !text-current">Ativos agora · {devices.list.filter(device => device.state === "active").length}</p>
    {dedicated.length > 0 && <><h3 className="mt-5 mb-2 font-bold">Cozinha e terminais</h3>{dedicated.map(row)}</>}
    {active.length > 0 && <><h3 className="mt-5 mb-2 font-bold">Outras telas</h3>{active.map(row)}</>}
    {closed.length > 0 && <details className="mt-3"><summary className={summaryClass}>Outras telas desconectadas · {closed.length}</summary>{closed.map(row)}</details>}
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
      detail={[printer.paper && paperLabels[printer.paper.state] + " em " + when(printer.paper.at), printer.note, printer.lastAt && "Último envio em " + when(printer.lastAt)].filter(Boolean).join(" · ")}
      state={printerStates[printer.state][0]} tone={printerStates[printer.state][1]} />)}
    {printing.agents.length > 0 && <><h3 className="mt-5 mb-2 font-bold">Computadores de impressão</h3>
      {printing.agents.map(agent => <Row key={agent.id} title={agent.name} detail={[seen(agent.lastSeenAt), agentDescription(agent.info)].filter(Boolean).join(" · ")}
        state={agent.installed ? connections[agent.state][0] : "Não instalado"} tone={agent.installed ? connections[agent.state][1] : "text-muted"} />)}</>}
  </Panel>
}

function Stored({ data: { backups, disk, update }, version, open }: { data: NonNullable<HealthView["data"]>; version: string; open: () => void }) {
  const failure = updateFailure(update.last, version), ended = failure && explainUpdate(failure)
  const updateState = update.phase === "downloading" ? "Baixando" : update.phase === "waiting" ? "Pronta para instalar" : update.phase === "installing" ? "Instalando"
    : failure ? failure.outcome === "returned" ? "Voltou à anterior" : "Falhou" : update.available ? update.available + " disponível"
    : !update.supported ? "Só no Primos instalado" : update.checkedAt ? "Atualizado" : "Não verificado"
  return <Panel title="Dados e versão" action={<Button onClick={open}>Ver dados</Button>}>
    {backups === "unavailable" ? <Row title="Cópias" state="Indisponível" tone="text-danger" /> : <>
      <Row title="Cópia diária" detail={backups.latest ? "Última cópia local em " + when(backups.latest) : "Nenhuma cópia local"}
        state={!backups.daily ? "Desligada na demonstração" : backups.dailyFailed ? "Falhou" : backups.overdue ? "Atrasada" : "Em dia"}
        tone={!backups.daily ? "text-muted" : backups.dailyFailed || backups.overdue ? "text-danger" : "text-ok"} />
      {(backups.hourlyFailed || backups.hourlyOverdue || backups.scheduleDamaged) &&
        <Row title="Cópia por hora" state={backups.scheduleDamaged ? "Horário ilegível" : backups.hourlyFailed ? "Falhou" : "Atrasada"} tone="text-danger" />}
      <Row title="Ensaio de restauração" state={backups.rehearsal ? rehearsalLabels[backups.rehearsal.result] : "Ainda não realizado"}
        detail={backups.rehearsal?.lastSuccess && "Último sucesso em " + when(backups.rehearsal.lastSuccess) + (backups.latestTested ? " · Cópia mais recente" : "")}
        tone={!backups.rehearsal || backups.rehearsal.result === "running" ? "text-muted" : backups.rehearsal.result === "passed" ? "text-ok" : "text-danger"} />
      <Row title="Cópia externa" detail={backups.outside && (backups.outside.sentAt ? "Último envio em " + when(backups.outside.sentAt) : "Nenhum envio")}
        state={!backups.outside ? "Não configurada" : backups.outside.failed ? "Falhou" : backups.outside.late ? "Atrasada" : backups.outside.sentAt ? "Em dia" : "Aguardando"}
        tone={!backups.outside ? "text-warning" : backups.outside.failed ? "text-danger" : backups.outside.late ? "text-warning" : backups.outside.sentAt ? "text-ok" : ""} />
    </>}
    <Row title={"Versão em uso " + version} detail={[ended && ended.why, update.last && "Última tentativa em " + when(update.last.at), update.checkedAt && "Verificado em " + when(update.checkedAt)].filter(Boolean).join(" · ")}
      state={updateState} tone={failure ? "text-danger" : update.available ? "text-warning" : ""} />
    <Row title="Espaço livre no disco" detail={disk !== "unavailable" && "De " + gigabytes(disk.total)}
      state={disk === "unavailable" ? "Indisponível" : gigabytes(disk.free)} tone={disk === "unavailable" ? "text-warning" : disk.low ? "text-danger" : ""} />
  </Panel>
}

const tunnelStates = {
  unset: "Sem endereço", off: "Desligado", working: "Conectando…", ready: "Conectado", failed: "Falhou",
}

function Services({ store, mercadoPago, whatsapp, section }: Pick<HealthView, "store" | "mercadoPago" | "whatsapp"> & { section: (page: HealthPage) => void }) {
  return <>
    {store && <Panel title="Loja online" action={<Button onClick={() => section("store/status")}>Ver situação da loja</Button>}>
      {store === "unavailable" ? <Notice severity="warning">Sem leitura da loja.</Notice> : <>
        <Row title="Serviço local" state={store.local === "running" ? "Em execução" : store.local === "off" ? "Desligado" : "Indisponível"}
          tone={store.local === "running" ? "text-ok" : store.local === "off" ? "text-muted" : "text-danger"} />
        {store.local !== "off" && <Row title="Túnel de internet" state={tunnelStates[store.tunnel]}
          tone={store.tunnel === "failed" ? "text-danger" : store.tunnel === "ready" ? "text-ok" : "text-muted"} />}
        <small>Para conferir se a loja aceita pedidos, veja a situação da loja.</small>
      </>}
    </Panel>}
    {mercadoPago && <Panel title="Mercado Pago" action={<Button onClick={() => section("integrations/mercado-pago")}>Ver configuração</Button>}>
      <Row title="Credenciais" state={mercadoPago.credentials ? "Configuradas" : "Incompletas ou ausentes"} />
      <Row title="Confirmação automática do Pix" state={mercadoPago.automaticPix ? "Configurada" : "Desligada"} />
      <small>Leitura local. A conexão com o Mercado Pago não foi testada.</small>
    </Panel>}
    {whatsapp && <Panel title="Atendente do WhatsApp" action={<Button onClick={() => section("integrations/whatsapp-live")}>Ver configuração</Button>}>
      <Row title="Atendente" state={whatsapp.stopped ? "Parado" : "Ligado"} tone={whatsapp.stopped ? "text-danger" : "text-ok"} />
      <Row title="Avisos do WhatsApp" detail={whatsapp.heardAt ? "Último em " + when(whatsapp.heardAt) : "Nenhum ainda"} state={whatsapp.warnings.length ? "Com avisos" : "Funcionando"} tone={whatsapp.warnings.length ? "text-warning" : "text-ok"} />
    </Panel>}
  </>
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
    <Panel title="Situação agora" action={current && <small>Leitura às {new Date(current.now).toLocaleTimeString("pt-BR")} · A cada 15 s</small>}>
      {current && <div role="status" className={warnings.length ? "font-bold text-warning" : "font-bold text-ok"}>
        {warnings.length ? warnings.length + (warnings.length === 1 ? " aviso" : " avisos") : "Nenhum aviso nas áreas consultadas"}
      </div>}
      {warnings.length > 0 && <ul aria-label="Avisos" className="m-0 mb-3 list-none p-0">
        {warnings.map(({ text, severity, page, next }, index) => <li key={page + text + index} className={managementRow}>
          <div><b className={severity === "error" ? "text-danger" : "text-warning"}>{text}</b>{next && <small>{next}</small>}</div>
          <Button aria-label={`Abrir ${page} · ${text}`} onClick={() => section(page === "Loja online" ? "store/status" : page === "Integrações" ? "integrations/whatsapp-live" : page)}>Abrir {page}</Button>
        </li>)}
      </ul>}
      <Row title="Servidor" detail={current && "Ligado desde " + when(current.startedAt)} state={down ? "Sem conexão" : "Disponível"} tone={down ? "text-danger" : "text-ok"} />
      <Row title="Banco de dados" state={database ? "Indisponível" : down ? "Sem leitura" : "Disponível"} tone={database ? "text-danger" : down ? "text-muted" : "text-ok"} />
      {current && !current.data && <Row title="Versão" state={current.version} />}
      {!current && <Notice severity="error">{data ? "Última leitura em " + when(data.now) + ". " : ""}Tentando novamente…</Notice>}
    </Panel>
    {current && <div className="grid grid-cols-2 items-start gap-5 max-[960px]:grid-cols-1">
      {(current.devices || current.store || current.mercadoPago) && <div className="grid gap-5">
        {current.devices && <Devices devices={current.devices} open={() => section("Dispositivos")} />}
        <Services store={current.store} mercadoPago={current.mercadoPago} whatsapp={current.whatsapp} section={section} />
      </div>}
      {(current.printing || current.data) && <div className="grid gap-5">
        {current.printing && <Printing printing={current.printing} open={() => section("Impressoras")} />}
        {current.data && <Stored data={current.data} version={current.version} open={() => section("Dados")} />}
      </div>}
    </div>}
  </div>
}
