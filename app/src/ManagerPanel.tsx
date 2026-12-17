import { useEffect, useState } from "react"
import { getManagement } from "./api"
import { methods, type Drawer } from "./cash"
import { stations, type RestaurantOrder } from "./domain"
import type { Employee } from "./staff"
import type { ManagerData } from "./manager"
import { kitchenQueue } from "./kitchen"
import { money, stationNames, timeUntil } from "./ticketLabels"
import { History, Statement } from "./ShiftStatement"
import AccessPanel from "./AccessPanel"
import "./ManagerPanel.css"

type Props = {
  staff: Employee
  orders: RestaurantOrder[]
  drawer: Drawer | null
  online: boolean
  clock: number
  open: (view: "orders" | "kitchen" | "cash") => void
}
const businessDay = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" })
const pages = ["Hoje", "Turnos", "Equipe", "Dispositivos", "Registro"] as const

function Overview({ data, orders, drawer, clock, open }: Props & { data: ManagerData }) {
  const queue = kitchenQueue(orders)
  const overdue = queue.filter(item => timeUntil(item.order.promisedAt, clock) < 0)
  const ready = orders.filter(order => order.status === "ready" && (!order.delivery || ["waiting", "assigned"].includes(order.delivery.state))).length
  const dispatched = orders.filter(order => order.delivery?.state === "dispatched").length
  const pending = orders.filter(order => order.delivery?.state === "delivered" && !order.paid).length
  const active = drawer && !drawer.closedAt ? drawer : null
  return <div className="manager-grid">
    <section>
      <h2>Vendas do dia</h2>
      <strong className="daily-total">{money(data.total)}</strong>
      {(["cash", "pix", "card"] as const).map(method => <div className="management-row" key={method}>
        <span>{methods[method]} ({data.sales[method].count})</span><b>{money(data.sales[method].amount)}</b>
      </div>)}
      <small>Pagamentos de {data.day.split("-").reverse().join("/")} no horário de Brasília, descontados os estornos.</small>
    </section>
    <section>
      <h2>Caixa {active ? "aberto" : "fechado"}</h2>
      {active ? <>
        <strong className="daily-total">{money(active.expected)}</strong>
        <div className="management-row">Dinheiro esperado <b>#{active.id} · {active.openedBy}</b></div>
        <div className="management-row">Fundo inicial <b>{money(active.opening)}</b></div>
      </> : <p>{drawer ? "Último turno #" + drawer.id + " · Diferença " + money(drawer.difference ?? 0) : "Nenhum turno registrado."}</p>}
      <button onClick={() => open("cash")}>Ver caixa</button>
    </section>
    <section>
      <div className="management-row"><h2>Pedidos em aberto</h2><strong>{orders.length}</strong></div>
      <div className="management-row">Prontos para entrega <b>{ready}</b></div>
      {dispatched > 0 && <div className="management-row">Em rota <b>{dispatched}</b></div>}
      {pending > 0 && <div className="management-row">Acertos pendentes <b>{pending}</b></div>}
      <div className="management-row">A receber <b>{orders.filter(o => !o.paid).length}</b></div>
      <button onClick={() => open("orders")}>Ver pedidos</button>
    </section>
    <section>
      <div className="management-row"><h2>Tarefas em atraso</h2><strong className={overdue.length ? "late" : ""}>{overdue.length}</strong></div>
      {overdue.length === 0 && <p>Nenhuma tarefa em atraso.</p>}
      {stations.map(station => {
        const tasks = overdue.filter(task => task.station === station)
        if (!tasks.length) return null
        return <div key={station} className="management-row">
          <span>{stationNames[station]} ({tasks.length})</span>
          <b>#{tasks[0].order.number} · {-timeUntil(tasks[0].order.promisedAt, clock)} min</b>
        </div>
      })}
      <button onClick={() => open("kitchen")}>Ver cozinha</button>
    </section>
  </div>
}

export default function ManagerPanel(props: Props) {
  const [page, setPage] = useState<typeof pages[number]>("Hoje")
  const [data, setData] = useState<ManagerData>()
  const [retry, setRetry] = useState(0)
  const [failed, setFailed] = useState(false)
  const day = businessDay.format(props.clock)
  const { orders, online } = props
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
  return <div className="management">
    <div className="heading">
      <h1>Painel do gerente</h1>
      <button disabled={!online} onClick={() => setRetry(n => n + 1)}>Atualizar painel</button>
    </div>
    <div className="stations" role="group" aria-label="Seções da gestão">
      {pages.map(name => <button key={name} aria-pressed={name === page} onClick={() => setPage(name)}>{name}</button>)}
    </div>
    {failed && <p className="alert" role="alert">Falha ao atualizar. Os dados podem estar desatualizados.</p>}
    {!data && !failed && online && <p role="status">Carregando painel…</p>}
    {data && page === "Hoje" && <Overview {...props} data={data} />}
    {page === "Turnos" && <>
      {props.drawer && !props.drawer.closedAt && <details className="current-shift">
        <summary>Turno aberto #{props.drawer.id} · {props.drawer.openedBy}</summary>
        <div className="cash-layout"><Statement drawer={props.drawer} /></div>
      </details>}
      <History manager online={online} />
    </>}
    {data && page !== "Hoje" && page !== "Turnos" && <AccessPanel key={page} page={page} data={data}
      login={props.staff.login} online={online && !failed} refresh={() => setRetry(n => n + 1)} />}
  </div>
}
