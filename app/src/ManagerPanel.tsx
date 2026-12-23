import { useLive } from "./live"
import { lazy, Suspense, useEffect, useState } from "react"
import { getManagement } from "./api"
import { useHistoryState } from "./navigation"
import type { Drawer } from "./cash"
import type { RestaurantOrder } from "./domain"
import { permissionList, type Access } from "./permissions"
import { permissions, type Employee } from "./staff"
import RolesPanel from "./RolesPanel"
import type { ManagerData } from "./manager"
import HealthPanel from "./HealthPanel"
import Operations from "./Operations"
import { money } from "./ticketLabels"
import { History, Statement } from "./ShiftStatement"
import AccessPanel from "./AccessPanel"
import CreditPanel from "./CreditPanel"
import PaymentsPanel from "./PaymentsPanel"
import PrinterPanel from "./PrinterPanel"
import ReceivablesPanel from "./ReceivablesPanel"
import StationsPanel from "./StationsPanel"
import SettingsPanel from "./SettingsPanel"
import DataPanel from "./DataPanel"
import FinancePanel from "./FinancePanel"
import type { Focus, Section } from "./financial/context"
import { FinanceSummary } from "./financial/Overview"
import CrmSummary from "./crm/CrmSummary"
import type { CustomerSection, PromotionSection } from "./crm/context"
import TimesPanel from "./TimesPanel"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { FilterButton, FilterGroup, PageHeading, Loading } from "./ui"
import { Notice } from "./Shell"
import { managementPanel, managementRow, summaryClass } from "./styles"
import type { StockTab } from "./StockBoard"

const StorePanel = lazy(() => import("./store/StorePanel"))
const total = "my-2 mb-2.5 block text-[clamp(1.8rem,4vw,2.4rem)] text-ok"
const card = `${managementPanel} [&>button]:mt-3 max-[760px]:[&>button]:w-full`

export type ManagerProps = {
  stockAlert?: React.ReactNode
  staff: Employee
  orders: RestaurantOrder[]
  drawer: Drawer | null
  /** Opens Financeiro at a section. Missing where it is not offered. */
  finance?: (section: Section, focus?: Focus) => void
  crm?: (section: CustomerSection | PromotionSection) => void
  open: (view: "orders" | "kitchen" | "cash" | "delivery" | "stock", section?: StockTab) => void
}
const businessDay = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" })
const pages = ["Hoje", "Vendas", "Turnos", "Pagamentos", "Tempos", "Equipe", "Funções", "Dispositivos", "Estações", "Impressoras", "Integrações", "Dados", "Loja online", "Saúde do sistema", "Registro"] as const
const needs = { Hoje: "reports.view", Vendas: "reports.view", Turnos: "reports.view", "Loja online": permissionList.filter(p => p.startsWith("store.")), Pagamentos: ["payments.manage", "payments.reconcile", "credit.view", "credit.manage"], Tempos: "reports.view", Equipe: "staff.manage", Funções: "staff.manage", Dispositivos: "devices.manage", Estações: "stations.manage", Impressoras: "printers.manage", Integrações: "settings.manage", Dados: "data.manage", "Saúde do sistema": ["devices.manage", "printers.manage", "data.manage"], Registro: "audit.view" } as const

function Overview({ data, orders, drawer, open, staff }: ManagerProps & { data: NonNullable<ManagerData["report"]> }) {
  const access = permissions(staff)
  const ready = orders.filter(order => order.status === "ready" && (!order.delivery || ["waiting", "assigned"].includes(order.delivery.state))).length
  const dispatched = orders.filter(order => order.delivery?.state === "dispatched").length
  const pending = orders.filter(order => order.delivery?.state === "delivered" && !order.paid).length
  const active = drawer && !drawer.closedAt ? drawer : null
  return <div className="grid grid-cols-3 gap-5 max-[960px]:grid-cols-1 max-[760px]:gap-3.5">
    <section className={card}>
      <Typography variant="h2">Vendas do dia</Typography>
      <strong className={total}>{money(data.total)}</strong>
      {Object.entries(data.sales).map(([method, { name, count, amount }]) => <div className={managementRow} key={method}>
        <span>{name} ({count})</span><b>{money(amount)}</b>
      </div>)}
      <small>Pagamentos de {data.day.split("-").reverse().join("/")} no horário de Brasília, descontados os estornos.</small>
    </section>
    <section className={card}>
      <Typography variant="h2">Caixa {active ? "aberto" : "fechado"}</Typography>
      {active ? <>
        {active.expected !== null && <strong className={total}>{money(active.expected)}</strong>}
        <div className={managementRow}>{active.expected === null ? "Dinheiro esperado após o fechamento" : "Dinheiro esperado"} <b>#{active.id} · {active.openedBy}</b></div>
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
  </div>
}

const moneyViews = [["methods", "Formas de pagamento", ["payments.manage"]], ["deposits", "Repasses", ["payments.reconcile"]], ["credit", "Fiado", ["credit.view", "credit.manage"]]] as const
type MoneyView = typeof moneyViews[number][0]

/** Settings, provider deposits and customer debts, each for those who may open it. */
function Payments({ access, online, refresh }: { access: Access; online: boolean; refresh: number }) {
  const allowed = moneyViews.filter(([, , needed]) => needed.some(permission => access[permission]))
  const [chosen, setView] = useHistoryState<MoneyView>("pagamentos", allowed[0][0], (value): value is MoneyView => allowed.some(([key]) => key === value))
  const view = allowed.some(([key]) => key === chosen) ? chosen : allowed[0][0]
  return <>
    {allowed.length > 1 && <FilterGroup label="Pagamentos" className="mb-4">{allowed.map(([key, label]) =>
      <FilterButton key={key} pressed={view === key} onClick={() => { if (view !== key) setView(key) }}>{label}</FilterButton>)}</FilterGroup>}
    {view === "methods" ? <PaymentsPanel online={online} refresh={refresh} /> : view === "deposits" ? <ReceivablesPanel refresh={refresh} /> : <CreditPanel online={online} refresh={refresh} />}
  </>
}

export default function ManagerPanel(props: ManagerProps) {
  const { online, clock } = useLive()
  const access = permissions(props.staff)
  const available = pages.filter(name => [needs[name]].flat().some(permission => access[permission]))
  // Each section is a history step, so Back returns to the previous one.
  const [chosen, setPage] = useHistoryState("gestao", available[0] ?? "Hoje", (value): value is typeof pages[number] => available.some(name => name === value))
  // A permission change can take the open section away while it is on screen.
  const page = available.find(name => name === chosen) ?? available[0]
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
    {page !== "Hoje" && props.stockAlert}
    <PageHeading title="Painel do gerente">
      <Button disabled={!online} onClick={() => setRetry(n => n + 1)}>Atualizar painel</Button>
    </PageHeading>
    <FilterGroup label="Seções da gestão" className="mb-[22px]">
      {available.map(name => <FilterButton key={name} className="max-[540px]:min-w-0 max-[540px]:flex-auto max-[540px]:px-1 max-[540px]:text-[.86rem]" pressed={name === page} onClick={() => { if (name !== page) setPage(name) }}>{name}</FilterButton>)}
    </FilterGroup>
    {failed && <Notice severity="error">Falha ao atualizar. Os dados podem estar desatualizados.</Notice>}
    {!data && !failed && online && (page === "Hoje" || page === "Equipe" || page === "Funções" || page === "Dispositivos" || page === "Registro") && <Loading page>Carregando painel…</Loading>}
    {page === "Hoje" && access["reports.view"] && <>
      <Operations {...props} refresh={retry} section={setPage} />
      {props.finance && access["finance.view"] && !data?.blind && <FinanceSummary access={access} refresh={retry} open={props.finance} />}
      {props.crm && (access["customers.view"] || access["promotions.view"]) && <CrmSummary access={access} refresh={retry} open={props.crm} />}
      {data?.report && <Overview {...props} data={data.report} />}
      {data?.blind && <Notice severity="info">Vendas do dia aparecem depois que você fechar seu caixa.</Notice>}
    </>}
    {page === "Loja online" && <Suspense fallback={<Loading page>Abrindo a loja online…</Loading>}><StorePanel access={access} refresh={retry} /></Suspense>}
    {page === "Pagamentos" && <Payments access={access} online={online} refresh={retry} />}
    {page === "Estações" && <StationsPanel online={online} refresh={retry} />}
    {page === "Impressoras" && <PrinterPanel online={online} refresh={retry} />}
    {page === "Integrações" && <SettingsPanel online={online} refresh={retry} />}
    {page === "Dados" && <DataPanel online={online} refresh={retry} />}
    {page === "Saúde do sistema" && <HealthPanel refresh={retry} section={setPage} />}
    {page === "Vendas" && <FinancePanel refresh={retry} />}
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
