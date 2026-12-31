import { HelpButton } from "./help/Help"
import { useLive } from "./live"
import { lazy, Suspense, useEffect, useState, type ReactNode } from "react"
import { getManagement } from "./api"
import { useHistoryState } from "./navigation"
import type { Drawer } from "./cash"
import type { RestaurantOrder } from "./domain"
import ManagementHome, { AreaPage, StoreHome } from "./ManagementHome"
import { managementAreas, openPages, openPlaces, openStoreTabs, storeLabel, type Place } from "./management"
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
import { settingGroups } from "./settings"
import DataPanel from "./DataPanel"
import FinancePanel from "./FinancePanel"
import type { Focus, Section } from "./financial/context"
import { FinanceSummary } from "./financial/Overview"
import { ProfitSummary } from "./financial/Profit"
import CrmSummary from "./crm/CrmSummary"
import type { CustomerSection, Focus as CrmFocus, PromotionSection } from "./crm/context"
import TimesPanel from "./TimesPanel"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { PageHeading, Loading } from "./ui"
import { Notice } from "./Shell"
import { managementPanel, managementRow, summaryClass } from "./styles"
import type { StockStart } from "./features"
import ScreenGuard from "./ScreenGuard"

const OnlinePaymentsPanel = lazy(() => import("./OnlinePaymentsPanel"))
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
  /** The order's own dialog, as in Pedidos. Missing for whoever does not see orders. */
  order?: (opened: { id: string; number: string }, close: () => void) => ReactNode
  crm?: (section: CustomerSection | PromotionSection, focus?: CrmFocus) => void
  open: (view: "orders" | "kitchen" | "cash" | "delivery" | "stock", section?: StockStart, /** An order for Pedidos or Entregas, such as "#1248", or a station for Cozinha. */ find?: string) => void
}
const businessDay = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" })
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

/** Goes before the title, like the back button of a phone screen. */
function Back({ to, open, className = "" }: { to: string; open: () => void; className?: string }) {
  return <Button aria-label={"Voltar para " + to} className={`order-first ${className}`} onClick={open}>‹ {to}</Button>
}

export default function ManagerPanel(props: ManagerProps) {
  const { online, clock } = useLive()
  const access = permissions(props.staff)
  const available = openPages(access), places = openPlaces(access)
  // Someone with a single section goes straight to it, as in Loja online with a single part.
  const only = available.length === 1 ? available[0] : undefined
  // Each place is a history step, so Back returns to the previous one. A permission change can take the open one away.
  const [chosen, setPlace] = useHistoryState<Place>("gestao", "home", (value): value is Place => places.some(place => place === value))
  const storeTabs = openStoreTabs(access)
  const asked = !places.includes(chosen) || (chosen === "home" && only) ? only ?? "home" : chosen
  const place: Place = asked === "Loja online" && storeTabs.length === 1 ? `store/${storeTabs[0]}` : asked
  const tab = storeTabs.find(t => place === `store/${t}`), service = settingGroups.find(s => place === `integrations/${s.id}`)
  const page = tab ? "Loja online" : service ? "Integrações" : available.find(name => name === place)
  const area = managementAreas.find(a => page ? a.pages.includes(page) : place === `area/${a.name}`)
  const go = (next: Place) => { if (next !== place) { setPlace(next); window.scrollTo({ top: 0 }) } }
  // Phones reach a section through its area, larger screens straight from the home page.
  const viaArea = !!page && !tab && !service && !!area && available.filter(name => area.pages.includes(name)).length > 1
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
    <PageHeading title={tab ? storeLabel(tab) : service ? service.title : page ?? area?.name ?? "Painel do gerente"}
      className={place !== "home" && !only ? "max-[760px]:[&>[data-title]]:order-last max-[760px]:[&>[data-title]]:basis-full" : ""}
      help={<HelpButton key={place} place={place === "home" ? "manager" : "manager/" + (service?.demo || service?.installed ? "Integrações" : place)} />}>
      {tab && storeTabs.length > 1 ? <Back to="Loja online" open={() => go("Loja online")} />
        : service ? <Back to="Integrações" open={() => go("Integrações")} />
        : place !== "home" && !only && <>
          {viaArea && <Back to={area.name} className="min-[761px]:hidden" open={() => go(`area/${area.name}`)} />}
          <Back to="Gestão" className={viaArea ? "max-[760px]:hidden" : ""} open={() => go("home")} />
        </>}
      <Button aria-label="Atualizar painel" disabled={!online} onClick={() => setRetry(n => n + 1)}>Atualizar</Button>
    </PageHeading>
    {failed && <Notice severity="error">Falha ao atualizar. Os dados podem estar desatualizados.</Notice>}
    {!data && !failed && online && (page === "Hoje" || page === "Equipe" || page === "Funções" || page === "Dispositivos" || page === "Registro") && <Loading page>Carregando painel…</Loading>}
    {page === "Hoje" && access["reports.view"] && <>
      <Operations {...props} refresh={retry} section={go} />
      {props.finance && access["finance.view"] && !data?.blind && <FinanceSummary access={access} refresh={retry} open={props.finance} />}
      {props.finance && access["finance.costs"] && access["finance.results"] && !data?.blind && <ProfitSummary access={access} refresh={retry} open={props.finance} />}
      {props.crm && (access["customers.view"] || access["promotions.view"]) && <CrmSummary access={access} refresh={retry} open={props.crm} />}
      {data?.report && <Overview {...props} data={data.report} />}
      {data?.blind && <Notice severity="info">Vendas do dia aparecem depois que você fechar seu caixa.</Notice>}
    </>}
    {place === "home" && <ManagementHome access={access} go={go} data={data} orders={orders} refresh={retry} />}
    {!page && area && <AreaPage name={area.name} access={access} go={go} />}
    {page === "Loja online" && !tab && <StoreHome access={access} go={go} />}
    {tab && <ScreenGuard key={tab}><Suspense fallback={<Loading page>Abrindo a loja online…</Loading>}><StorePanel key={tab} tab={tab} access={access} refresh={retry} status={() => go("store/status")} /></Suspense></ScreenGuard>}
    {page === "Formas de pagamento" && <PaymentsPanel online={online} refresh={retry} />}
    {page === "Pagamentos online" && <ScreenGuard><Suspense fallback={<Loading page>Abrindo os pagamentos…</Loading>}><OnlinePaymentsPanel access={access} refresh={retry} order={props.order} /></Suspense></ScreenGuard>}
    {page === "Repasses" && <ReceivablesPanel refresh={retry} />}
    {page === "Fiado" && <CreditPanel online={online} refresh={retry} />}
    {page === "Estações" && <StationsPanel online={online} refresh={retry} />}
    {page === "Impressoras" && <PrinterPanel online={online} refresh={retry} />}
    {page === "Integrações" && <SettingsPanel service={service?.id} open={id => go(`integrations/${id}`)} online={online} refresh={retry} />}
    {page === "Dados" && <DataPanel online={online} refresh={retry} />}
    {page === "Diagnóstico" && <HealthPanel refresh={retry} section={go} />}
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
