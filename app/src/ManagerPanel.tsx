import { useLive } from "./live"
import { useEffect, useState } from "react"
import { getManagement } from "./api"
import { useHistoryState } from "./navigation"
import { methods, type Drawer } from "./cash"
import type { RestaurantOrder } from "./domain"
import { permissions, type Employee } from "./staff"
import RolesPanel from "./RolesPanel"
import type { ManagerData } from "./manager"
import { kitchenQueue } from "./kitchen"
import { money, timeUntil } from "./ticketLabels"
import { useStations } from "./useStations"
import { History, Statement } from "./ShiftStatement"
import AccessPanel from "./AccessPanel"
import PrinterPanel from "./PrinterPanel"
import StationsPanel from "./StationsPanel"
import SettingsPanel from "./SettingsPanel"
import DataPanel from "./DataPanel"
import FinancePanel from "./FinancePanel"
import TimesPanel from "./TimesPanel"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { FilterButton, FilterGroup, PageHeading } from "./ui"
import { Notice } from "./Shell"
import { managementPanel, managementRow, summaryClass } from "./styles"

const total = "my-2 mb-2.5 block text-[clamp(1.8rem,4vw,2.4rem)] text-ok"
const card = `${managementPanel} [&>button]:mt-3 max-[760px]:[&>button]:w-full`

type Props = {
  staff: Employee
  orders: RestaurantOrder[]
  drawer: Drawer | null
  open: (view: "orders" | "kitchen" | "cash") => void
}
const businessDay = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" })
const pages = ["Hoje", "Financeiro", "Turnos", "Tempos", "Equipe", "Funções", "Dispositivos", "Estações", "Impressoras", "Integrações", "Dados", "Registro"] as const
const needs = { Hoje: "reports.view", Financeiro: "reports.view", Turnos: "reports.view", Tempos: "reports.view", Equipe: "staff.manage", Funções: "staff.manage", Dispositivos: "devices.manage", Estações: "stations.manage", Impressoras: "printers.manage", Integrações: "settings.manage", Dados: "data.manage", Registro: "audit.view" } as const

function Overview({ data, orders, drawer, clock, open, staff }: Props & { clock: number; data: NonNullable<ManagerData["report"]> }) {
  const { stations, stationName } = useStations()
  const access = permissions(staff)
  const queue = kitchenQueue(orders)
  const overdue = queue.filter(item => timeUntil(item.order.promisedAt, clock) < 0)
  const ready = orders.filter(order => order.status === "ready" && (!order.delivery || ["waiting", "assigned"].includes(order.delivery.state))).length
  const dispatched = orders.filter(order => order.delivery?.state === "dispatched").length
  const pending = orders.filter(order => order.delivery?.state === "delivered" && !order.paid).length
  const active = drawer && !drawer.closedAt ? drawer : null
  return <div className="grid grid-cols-2 gap-5 max-[760px]:grid-cols-1 max-[760px]:gap-3.5">
    <section className={card}>
      <Typography variant="h2">Vendas do dia</Typography>
      <strong className={total}>{money(data.total)}</strong>
      {(["cash", "pix", "card"] as const).map(method => <div className={managementRow} key={method}>
        <span>{methods[method]} ({data.sales[method].count})</span><b>{money(data.sales[method].amount)}</b>
      </div>)}
      <small>Pagamentos de {data.day.split("-").reverse().join("/")} no horário de Brasília, descontados os estornos.</small>
    </section>
    <section className={card}>
      <Typography variant="h2">Caixa {active ? "aberto" : "fechado"}</Typography>
      {active ? <>
        <strong className={total}>{money(active.expected)}</strong>
        <div className={managementRow}>Dinheiro esperado <b>#{active.id} · {active.openedBy}</b></div>
        <div className={managementRow}>Fundo inicial <b>{money(active.opening)}</b></div>
      </> : <p>{drawer ? "Último turno #" + drawer.id + " · Diferença " + money(drawer.difference ?? 0) : "Nenhum turno registrado."}</p>}
      {access["orders.view"] && (access["cash.operate"] || access["cash.allShifts"]) && <Button onClick={() => open("cash")}>Ver caixa</Button>}
    </section>
    <section className={card}>
      <div className={managementRow}><Typography variant="h2">Pedidos em aberto</Typography><strong>{orders.length}</strong></div>
      <div className={managementRow}>Prontos para entrega <b>{ready}</b></div>
      {dispatched > 0 && <div className={managementRow}>Em rota <b>{dispatched}</b></div>}
      {pending > 0 && <div className={managementRow}>Acertos pendentes <b>{pending}</b></div>}
      <div className={managementRow}>A receber <b>{orders.filter(o => !o.paid).length}</b></div>
      {access["orders.view"] && <Button onClick={() => open("orders")}>Ver pedidos</Button>}
    </section>
    <section className={card}>
      <div className={managementRow}><Typography variant="h2">Tarefas em atraso</Typography><strong className={overdue.length ? "text-danger" : ""}>{overdue.length}</strong></div>
      {overdue.length === 0 && <p>Nenhuma tarefa em atraso.</p>}
      {stations.map(station => {
        const tasks = overdue.filter(task => task.station === station)
        if (!tasks.length) return null
        return <div key={station} className={managementRow}>
          <span>{stationName(station)} ({tasks.length})</span>
          <b>#{tasks[0].order.number} · {-timeUntil(tasks[0].order.promisedAt, clock)} min</b>
        </div>
      })}
      {access["kitchen.view"] && (access["orders.view"] || !access["delivery.own"]) && <Button onClick={() => open("kitchen")}>Ver cozinha</Button>}
    </section>
  </div>
}

export default function ManagerPanel(props: Props) {
  const { online, clock } = useLive()
  const access = permissions(props.staff)
  const available = pages.filter(name => access[needs[name]])
  // Each section is a history step, so Back returns to the previous one.
  const [page, setPage] = useHistoryState("gestao", available[0] ?? "Hoje", (value): value is typeof pages[number] => available.some(name => name === value))
  const [data, setData] = useState<ManagerData>()
  const [retry, setRetry] = useState(0)
  const [failed, setFailed] = useState(false)
  const day = businessDay.format(clock)
  const { orders } = props
  // Each SSE snapshot replaces orders. Also refresh at local midnight without polling.
  useEffect(() => {
    if (!online) return
    const controller = new AbortController()
    getManagement(controller.signal).then(result => {
      if (!controller.signal.aborted) {
        setData(result)
        setFailed(false)
      }
    }).catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [orders, day, online, retry])
  return <div className="mx-auto max-w-[1180px] [overflow-wrap:anywhere] max-[760px]:[&_h2]:text-[1.23rem]">
    <PageHeading title="Painel do gerente">
      <Button className="max-[760px]:w-full" disabled={!online} onClick={() => setRetry(n => n + 1)}>Atualizar painel</Button>
    </PageHeading>
    <FilterGroup label="Seções da gestão" className="mb-[22px] max-[760px]:grid max-[760px]:grid-cols-2">
      {available.map((name, index) => <FilterButton key={name} className={index === 0 && available.length % 2 === 1 ? "max-[760px]:col-span-full" : ""} pressed={name === page} onClick={() => { if (name !== page) setPage(name) }}>{name}</FilterButton>)}
    </FilterGroup>
    {failed && <Notice severity="error">Falha ao atualizar. Os dados podem estar desatualizados.</Notice>}
    {!data && !failed && online && <p role="status">Carregando painel…</p>}
    {data?.report && page === "Hoje" && <Overview {...props} clock={clock} data={data.report} />}
    {page === "Estações" && <StationsPanel online={online} refresh={retry} />}
    {page === "Impressoras" && <PrinterPanel online={online} refresh={retry} />}
    {page === "Integrações" && <SettingsPanel online={online} refresh={retry} />}
    {page === "Dados" && <DataPanel online={online} refresh={retry} />}
    {page === "Financeiro" && <FinancePanel refresh={retry} />}
    {page === "Turnos" && <>
      {props.drawer && !props.drawer.closedAt && <details className="mb-[18px]">
        <summary className={summaryClass}>Turno aberto #{props.drawer.id} · {props.drawer.openedBy}</summary>
        <div className="max-w-[640px]"><Statement drawer={props.drawer} /></div>
      </details>}
      <History manager online={online} />
    </>}
    {page === "Tempos" && <TimesPanel online={online} />}
    {data && page === "Funções" && <RolesPanel data={data} roleId={props.staff.role.id} online={online && !failed} refresh={() => setRetry(n => n + 1)} />}
    {data && (page === "Equipe" || page === "Dispositivos" || page === "Registro") && <AccessPanel key={page} page={page} data={data}
      login={props.staff.login} online={online && !failed} refresh={() => setRetry(n => n + 1)} />}
  </div>
}
