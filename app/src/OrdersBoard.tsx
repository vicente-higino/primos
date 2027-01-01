import { HelpButton } from "./help/Help"
import ThermalPrint from "./ThermalPrint"
import LeftoverBox from "./LeftoverBox"
import { useLive } from "./live"
import type { Correct } from "./OrderCorrection"
import { canCancelOrder, canEditOrder, canRefundOrder, mayRequestCancel, mayRequestRefund } from "./review"
import type { Access } from "./permissions"
import { amountDue } from "./cash"
import { usePayments } from "./usePayments"
import SearchField from "./SearchField"
import { normalize } from "./search"
import { canCollect, states } from "./delivery"
import { awaitsCounterHandoff, byUrgency, cookingOnPaper, historyPage, isLate, newestFirst, readyHere, readyMinutes, readyWaitAlert, searchPage, serviceDate } from "./orderQueue"
import { ordersOnDay, searchOrders } from "./api"
import ReadyButton from "./ReadyButton"
import SlipAlerts from "./SlipAlerts"
import { useHistoryState } from "./navigation"
import { useEffect, useEffectEvent, useState } from "react"
import { holdUp, notable } from "./kitchenFlow"
import { useQueueGuard } from "./KitchenSummary"
import type { OrderStatus, RestaurantOrder, StationTaskStatus } from "./domain"
import { OrderNote, TicketLine } from "./Ingredients"
import { deadlineText, elapsedMinutes, money, sourceLabels, timeUntil, typeLabels, urgencyLevel } from "./ticketLabels"
import { useStations } from "./useStations"
import { BenefitLines } from "./crm/OrderBenefits"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { CloseButton, Empty, Field, FilterButton, FilterGroup, Modal, PageHeading, Loading } from "./ui"
import { actionLine, stateTone } from "./styles"

const detail = "block text-[.92rem] text-muted"

const filterTone = {
  "": { tone: "muted", className: "bg-kitchen text-muted" },
  late: { tone: "danger", className: "bg-danger/10 text-danger" },
  new: { tone: "new", className: "bg-new/10 text-new" },
  preparing: { tone: "info", className: "bg-info/10 text-info" },
  ready: { tone: "ok", className: "bg-ok/10 text-ok" },
} as const

const statusLabels: Record<OrderStatus, string> = {
  new: "Novo",
  preparing: "Em preparo",
  ready: "Pronto",
  completed: "Concluído",
}

const taskStatusLabels: Record<StationTaskStatus, string> = { pending: "Aguardando", preparing: "Em preparo", ready: "Concluída" }

function identification(order: RestaurantOrder) {
  if (!order.id.startsWith("demo-")) return order.customer
  return order.customer === "Walk-in" ? "Balcão" : order.customer.replace(/^Table /, "Mesa ")
}

type Actions = {
  reorder: (order: RestaurantOrder) => void; /** Says where a repeated order goes, when not to Novo pedido. */ reorderLabel?: string; access: Access; correct: Correct
  /** Left out where counter orders are not completed, as on the dedicated Delivery screen. */
  finish?: (id: string) => Promise<boolean>
  /** Opens the Caixa on this order; with finish, a ready counter order is completed once paid. */
  receive?: (id: string, finish?: boolean) => void
  openDelivery?: () => void
  /** Some product has packaging, so a box for leftovers can be recorded. */
  leftovers?: boolean
  /** An unfinished order waits in Novo pedido. */
  started?: boolean
}

const clockTime = (at: string) => new Date(at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })

function DeliveryDetails({ delivery, order }: { delivery: NonNullable<RestaurantOrder["delivery"]>; order: RestaurantOrder }) {
  const { couriers } = useLive()
  const { methodName } = usePayments()
  const courier = couriers.find(c => c.id === delivery.courierId)
  return <section className="border-t border-rule pt-2">
    <strong>Entrega · {states[delivery.state]}{courier && " · " + courier.name}</strong>
    <p>Até {new Date(delivery.arrival).toLocaleString("pt-BR")} · Taxa {money(delivery.fee)}</p>
    <p>{delivery.areaName && delivery.areaName + " · "}{delivery.address}</p>
    {delivery.reference && <p>Referência · {delivery.reference}</p>}
    {delivery.phone !== order.contactPhone && <p>Telefone · {delivery.phone}</p>}
    {delivery.localizer && <p>Localizador · {delivery.localizer}</p>}
    <p>{delivery.collection === "prepaid" ? order.onlinePaid ? "Pago no iFood" : order.paid ? "Pré-pago" : "Pagamento antes da saída" : "Na entrega · " + methodName(delivery.collection)}</p>
    {delivery.tendered !== null && <p>Dinheiro · {money(delivery.tendered)} · Troco {money(delivery.tendered - order.total)}</p>}
    {delivery.events.map(event => <small key={event.id} className={detail}>
      {new Date(event.createdAt).toLocaleString("pt-BR")} · {states[event.state]} · {event.actor}{event.reason && " · " + event.reason}
    </small>)}
  </section>
}

/** What a row of the queue and the dialog of the order both show. */
function useOrderView({ order, online, clock, finish, receive, access }: Pick<Actions, "finish" | "receive" | "access"> & { order: RestaurantOrder; online: boolean; clock: number }, close: () => void) {
  const { stationName } = useStations()
  const { paper } = useLive()
  const [saving, setSaving] = useState(false)
  const closed = order.canceled || order.status === "completed"
  const ready = order.status === "ready"
  const late = isLate(order, clock)
  const waited = readyMinutes(order, clock)
  const held = !closed && order.heldUntil
  const cooking = cookingOnPaper(order, paper)
  const dispatch = ready && !closed ? order.delivery?.state : undefined
  const away = readyHere(order) ? undefined : dispatch
  const settlement = away === "delivered" && !order.paid
  const label = settlement ? "Acerto pendente" : away ? states[away] : cooking ? "Na cozinha" : statusLabels[order.status]
  const since = held ? undefined : cooking ? order.createdAt : order.status === "new" ? order.createdAt : order.status === "preparing" ? order.preparingAt : undefined
  const minutes = since ? elapsedMinutes(since, clock) : waited
  const cold = waited !== undefined && waited >= readyWaitAlert
  // Completing an order needs orders.create on the server.
  const handoff = !!finish && awaitsCounterHandoff(order, paper) && access["orders.create"]
  const title = [`#${order.number}`, identification(order)].filter(Boolean).join(" ")
  const channel = <>{sourceLabels[order.source]}{order.marketplace && " #" + order.marketplace.displayId} · {typeLabels[order.orderType]}</>
  const tone = away === "failed" ? "text-danger" : settlement ? "text-warning" : away ? "text-info"
    : cooking ? stateTone.preparing : order.status === "new" && !closed ? "text-new" : stateTone[order.status]
  const status = <>
    <strong className={tone}>
      {order.canceled ? "Cancelado" : held ? order.pix ? "Aguardando Pix" : "Agendado"
        : minutes ? `${label} (${minutes}\u00a0min)` : label}
    </strong>
    {held && order.pix && <small className={detail}>{order.pix.saidAt ? "Cliente avisou às " + clockTime(order.pix.saidAt) : (Date.parse(order.pix.payBy) > clock ? "Prazo até " : "Prazo vencido às ") + clockTime(order.pix.payBy)}</small>}
    {held && !order.pix && <small className={detail}>Cozinha às {new Date(held).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</small>}
    {dispatch && (!away || settlement) && <small className={detail}>{states[dispatch]}</small>}
  </>
  const refunded = order.corrections?.reduce((sum, c) => c.action === "refund" ? sum + c.refund : sum, 0) ?? 0
  const paymentLabel = order.canceled ? "Cancelado"
    : closed && refunded > 0 ? "Reembolsado " + money(refunded)
    : closed && order.receipt && order.receipt.remaining < order.total ? "Recebido " + money(order.receipt.remaining)
    : closed && !order.paid ? "Sem recebimento"
    : <span className={`inline-block rounded px-2 py-0.5 font-bold ${order.paid ? "bg-green-100 text-ok" : "bg-amber-100 text-warning"}`}>
      {order.onlinePaid ? "Pago no iFood" : order.paid ? "Pago" : order.receipt ? "A receber " + money(amountDue(order)) : "A receber"}
    </span>
  // Nobody taps the stations on paper, so their states would say nothing.
  const holding = !paper && notable(order) ? holdUp(order, clock, stationName) : ""
  const stations = paper ? [] : [holding && <strong key="hold" className="block pb-1 text-ink">{holding}</strong>, ...order.stationTasks.map(item => <div key={item.station} className={`flex items-center justify-between gap-3 py-1 ${stateTone[item.status] ?? ""}`}>
    {stationName(item.station)} <span>{taskStatusLabels[item.status]}</span>
  </div>)]
  // A table usually pays when it leaves; whoever takes the food away often pays before it is ready.
  const collectOnly = cooking && order.orderType !== "Dine in"
  const paymentActions = <>
    {cooking && <ReadyButton order={order} online={online} access={access} />}
    {(!handoff || collectOnly) && !closed && !order.paid && canCollect(order.delivery) && receive &&
      <Button variant={cooking ? "outlined" : "contained"} color="success" disabled={!online} onClick={() => { close(); receive(order.id) }}>Receber</Button>}
    {handoff && !collectOnly && !order.paid && receive && <Button variant={cooking ? "outlined" : "contained"} color="success" disabled={!online}
      onClick={() => { close(); receive(order.id, true) }}>Receber e finalizar</Button>}
    {handoff && order.paid && <Button variant={cooking ? "outlined" : "contained"} color="primary" disabled={!online || saving} onClick={async () => {
      close()
      setSaving(true)
      try { await finish?.(order.id) } finally { setSaving(false) }
    }}>{saving ? "Finalizando…" : "Finalizar pedido"}</Button>}
  </>
  return { title, channel, status, paymentLabel, stations, paymentActions, saving, closed, ready, late, cold, cooking }
}

function OrderPanel({ order, online, view, access, correct, reorder, reorderLabel = "Repetir pedido", leftovers, box, close }: Pick<Actions, "access" | "correct" | "reorder" | "reorderLabel" | "leftovers"> & { order: RestaurantOrder; online: boolean; view: ReturnType<typeof useOrderView>; box: () => void; close: () => void }) {
  const { methodName } = usePayments()
  const { title, channel, status, paymentLabel, stations, paymentActions, saving, closed } = view
  return <Modal aria-label={`Pedido ${order.number}`} onClose={close} onCancel={close} variant="panel"
    className="max-h-[94dvh] w-[min(540px,95vw)] [overflow-wrap:anywhere]">
    <header className="sticky top-0 flex items-center justify-between gap-3 border-b border-rule bg-white px-4 py-2">
      <Typography variant="h2">{title}</Typography>
      <CloseButton onClick={close} />
    </header>
    <div className="grid gap-3 p-4">
      <div>{status}<small className={detail}>{channel}</small></div>
      <div>
        <p>Entrada · {new Date(order.createdAt).toLocaleString("pt-BR")}</p>
        <p>Prazo de preparo · {new Date(order.promisedAt).toLocaleString("pt-BR")}</p>
        {order.contactPhone && <p>Telefone · {order.contactPhone}</p>}
      </div>
      <ul className="border-y border-rule pt-3 pb-1">{order.lines.map(line => <TicketLine key={line.id} line={line} demo={order.id.startsWith("demo-")} />)}</ul>
      <OrderNote notes={order.notes} />
      <div>
        <BenefitLines benefits={order.benefits} />
        <strong>Total · {money(order.total)}</strong>
        {order.receipt && (order.receipt.parts ?? [order.receipt]).map(part =>
          <p key={part.id}>Recebido · {part.name}{part.terminal && " · " + part.terminal} · {money(part.remaining)}</p>)}
        {!!order.courtesy && <p>Cortesia · {money(order.courtesy)}</p>}
        <p>{paymentLabel}</p>
        {!order.receipt && order.preferredMethod && <p>Pagamento previsto · {methodName(order.preferredMethod)}</p>}
      </div>
      {!order.delivery && order.orderType === "Delivery" && <p>Pedido anterior ao controle de entregas.</p>}
      {order.delivery && <DeliveryDetails order={order} delivery={order.delivery} />}
      {stations.length > 0 && <div className="border-t border-rule pt-2">{stations}</div>}
      {order.corrections?.map((c, i) => <p key={c.at + ":" + i}>{new Date(c.at).toLocaleString("pt-BR")} · {c.actor} · {c.reason} · {money(c.beforeTotal)} → {money(c.afterTotal)}
        {c.refund > 0 && " · Devolvido " + money(c.refund)}{c.approvedBy && " · aprovado por " + c.approvedBy}</p>)}
      <ThermalPrint order={order} />
      <div className={actionLine}>
        {mayRequestCancel(access) && canCancelOrder(order) && <Button disabled={!online} color="error" onClick={() => { close(); correct(order, "cancel") }}>Cancelar pedido</Button>}
        {leftovers && order.orderType === "Dine in" && !order.canceled && access["orders.create"] && <Button disabled={!online} onClick={box}>Embalar sobras</Button>}
        {closed && access["orders.create"] && <Button disabled={!online} onClick={() => { close(); reorder(order) }}>{reorderLabel}</Button>}
        {mayRequestRefund(access) && canRefundOrder(order) &&
          <Button disabled={!online} color="error" onClick={() => { close(); correct(order, "refund") }}>Reembolsar</Button>}
      </div>
    </div>
    <footer className="sticky bottom-0 flex flex-wrap justify-end gap-2 border-t border-rule bg-white px-4 py-3 empty:hidden [&_button]:min-h-[52px] [&_button]:min-w-[min(140px,100%)] max-[540px]:[&_button]:flex-1 max-[540px]:[&_button]:px-1.5">
      {canEditOrder(order, access) && <Button disabled={!online || saving} onClick={() => { close(); correct(order, "edit") }}>Editar pedido</Button>}
      {paymentActions}
    </footer>
  </Modal>
}

/** One order opened from another screen, as Pedidos shows it. Closed orders of earlier days are not in the live list and load by number. */
export function OrderDialog({ id, number, close, ...actions }: Omit<Actions, "openDelivery" | "started"> & { id: string; number: string; close: () => void }) {
  const { orders, online, clock } = useLive()
  const live = orders.find(o => o.id === id)
  const [past, setPast] = useState<RestaurantOrder>()
  const [error, setError] = useState("")
  useEffect(() => {
    if (live || !online) return
    const controller = new AbortController()
    searchOrders(number, 0, controller.signal)
      .then(found => { if (controller.signal.aborted) return; const order = found.orders.find(o => o.id === id); setPast(order); setError(order ? "" : "Pedido não encontrado.") })
      .catch((e: Error) => { if (!controller.signal.aborted) setError(e.message) })
    return () => controller.abort()
    // The live list changes with every correction, which may be of this order.
  }, [live, orders, online, id, number])
  const order = live ?? past
  if (order) return <OpenedOrder order={order} online={online} clock={clock} close={close} {...actions} />
  return <Modal aria-label={"Pedido " + number} onClose={close} onCancel={close} variant="panel" className="w-[min(540px,95vw)]">
    <header className="flex items-center justify-between gap-3 border-b border-rule bg-white px-4 py-2"><Typography variant="h2">#{number}</Typography><CloseButton onClick={close} /></header>
    <div className="p-4">{error || !online ? <Empty>{error || "Sem conexão"}</Empty> : <Loading>Carregando pedido…</Loading>}</div>
  </Modal>
}

function OpenedOrder({ order, online, clock, close, ...actions }: Omit<Actions, "openDelivery" | "started"> & { order: RestaurantOrder; online: boolean; clock: number; close: () => void }) {
  const [boxing, setBoxing] = useState(false)
  const view = useOrderView({ order, online, clock, ...actions }, close)
  return boxing ? <LeftoverBox order={order} online={online} close={close} />
    : <OrderPanel order={order} online={online} view={view} box={() => setBoxing(true)} close={close} {...actions} />
}

function OrderRow({ order, online, clock, dated, finish, receive, access, correct, reorder, openDelivery, leftovers }: Actions & { order: RestaurantOrder; online: boolean; clock: number; /** Show the day it was placed: rows of several days. */ dated?: boolean }) {
  const [expanded, setExpanded] = useState(false)
  const [boxing, setBoxing] = useState(false)
  const close = () => setExpanded(false)
  const view = useOrderView({ order, online, clock, finish, receive, access }, close)
  const { title, channel, status, paymentLabel, stations, paymentActions, closed, ready, late, cold, cooking } = view
  const due = new Date(order.promisedAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
  const remaining = timeUntil(order.promisedAt, clock)
  // A scheduled order is not in the kitchen, so its deadline asks for nothing yet.
  const urgency = !ready && !closed && !order.heldUntil ? urgencyLevel(remaining) : null
  const count = order.lines.reduce((total, line) => total + line.quantity, 0)
  return <article data-ready={readyHere(order) && !cold || undefined} data-cold={cold || undefined} data-late={late || undefined}
    data-new={order.status === "new" && !cooking && !closed && !late || undefined}
    data-preparing={(cooking || order.status === "preparing") && !closed && !late || undefined} className={`relative grid grid-cols-[1.3fr_1fr_minmax(210px,1fr)_190px_120px] items-start gap-x-[22px] border-t border-rule bg-white px-5 py-4 [overflow-wrap:anywhere] data-moved:[&_button]:pointer-events-none
    data-ready:border-l-[6px] data-ready:border-l-ok data-ready:pl-[14px] max-[1000px]:data-ready:pl-2
    data-new:border-l-[6px] data-new:border-l-new data-new:pl-[14px] max-[1000px]:data-new:pl-2
    data-cold:border-l-[6px] data-cold:border-l-warning data-cold:pl-[14px] max-[1000px]:data-cold:pl-2
    data-late:border-l-[6px] data-late:border-l-danger data-late:pl-[14px]
    data-preparing:border-l-[6px] data-preparing:border-l-info data-preparing:pl-[14px] max-[1000px]:data-preparing:pl-2
    max-[1000px]:grid-cols-[1.15fr_1fr] max-[1000px]:gap-x-3 max-[1000px]:gap-y-2.5 max-[1000px]:px-3.5 max-[1000px]:data-late:pl-2`}>
    <div>
      <Typography variant="h2" className="text-[1.14rem]">{title}</Typography>
      <small className={detail}>{channel} <span className="whitespace-nowrap">· {count} {count === 1 ? "item" : "itens"}</span></small>
      {dated && <small className={detail}>{new Date(order.createdAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}</small>}
    </div>
    <div className={`max-[1000px]:text-right max-[420px]:text-sm ${ready ? "min-[1000px]:col-span-2" : ""}`}>
      {status}
      {!ready && !closed && <small className={late ? "block text-[.92rem] font-bold text-danger" : urgency ? "block text-[.92rem] font-bold text-warning" : detail}>
        {late || urgency ? deadlineText(remaining) : `${order.delivery ? "Preparo" : "Prazo"} ${due}`}
      </small>}
      {order.delivery && <small className={detail}>Entrega até {new Date(order.delivery.arrival).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</small>}
    </div>
    {!ready && !cooking && <div className="text-[.9em] text-muted max-[1000px]:col-span-full border-0 border-dashed max-[1000px]:border-t max-[1000px]:border-rule max-[1000px]:pt-1.5">
      {!closed && stations}
    </div>}
    <div className={`grid w-full gap-2 ${cooking ? "min-[1000px]:col-span-2 min-[1000px]:grid-cols-2 max-[1000px]:max-w-[190px]" : "max-w-[190px]"} justify-self-end [&_button]:z-10 [&_button]:min-h-[52px] max-[1000px]:[&_button]:px-1.5`}>
      {paymentActions}
      {!closed && ready && order.delivery && openDelivery && <Button onClick={openDelivery}>Ver em Entregas</Button>}
    </div>
    <div className="text-right text-[1.14rem] max-[1000px]:self-center"><strong>{money(order.total)}</strong><small className={detail}>{paymentLabel}</small></div>
    <button type="button" aria-haspopup="dialog" aria-label={`Detalhes do pedido ${order.number}`} onClick={() => setExpanded(true)}
      className="absolute inset-0 cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2" />
    {expanded && <OrderPanel order={order} online={online} view={view} access={access} correct={correct} reorder={reorder} leftovers={leftovers}
      box={() => { close(); setBoxing(true) }} close={close} />}
    {boxing && <LeftoverBox order={order} online={online} close={() => setBoxing(false)} />}
  </article>
}

/**
 * Closed orders of an earlier service day, loaded in pages. Reloads, keeping the pages already shown,
 * whenever the live list does, so refunds and corrections show up.
 */
function useDayHistory(day: string | undefined, reload: unknown, online: boolean) {
  const [pages, setPages] = useState({ day, count: 1 })
  const count = pages.day === day ? pages.count : 1
  const [loaded, setLoaded] = useState<{ day: string; orders: RestaurantOrder[]; more: boolean; error?: string }>()
  useEffect(() => {
    if (!day || !online) return
    const controller = new AbortController()
    Promise.all(Array.from({ length: count }, (_, page) => ordersOnDay(day, page * historyPage, controller.signal)))
      .then(results => { if (!controller.signal.aborted) setLoaded({ day, orders: results.flatMap(r => r.orders), more: !!results.at(-1)?.more }) })
      .catch((e: Error) => { if (!controller.signal.aborted) setLoaded({ day, orders: [], more: false, error: e.message }) })
    return () => controller.abort()
  }, [day, count, reload, online])
  const current = day && loaded?.day === day ? loaded : undefined
  return { orders: current?.orders, more: !!current?.more, error: current?.error, next: () => setPages({ day, count: count + 1 }) }
}

/** Closed orders of every day that match the search, in pages. Waits for a pause in typing. */
function useOrderSearch(query: string | undefined, reload: unknown, online: boolean) {
  const [settled, setSettled] = useState(query)
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(query), 300)
    return () => window.clearTimeout(timer)
  }, [query])
  const active = query === settled ? query : undefined
  const [pages, setPages] = useState({ query, count: 1 })
  const count = pages.query === active ? pages.count : 1
  const [loaded, setLoaded] = useState<{ query: string; orders: RestaurantOrder[]; more: boolean; error?: string }>()
  useEffect(() => {
    if (!active || !online) return
    const controller = new AbortController()
    Promise.all(Array.from({ length: count }, (_, page) => searchOrders(active, page * searchPage, controller.signal)))
      .then(results => { if (!controller.signal.aborted) setLoaded({ query: active, orders: results.flatMap(r => r.orders), more: !!results.at(-1)?.more }) })
      .catch((e: Error) => { if (!controller.signal.aborted) setLoaded({ query: active, orders: [], more: false, error: e.message }) })
    return () => controller.abort()
  }, [active, count, reload, online])
  const current = query && loaded?.query === query ? loaded : undefined
  return { orders: current?.orders, more: !!current?.more, error: current?.error, next: () => setPages({ query, count: count + 1 }) }
}

type Filters = { closed: boolean, status: OrderStatus | "late" | "", day: string, field: string }
const noFilters: Filters = { closed: false, status: "", day: "", field: "" }
const statusFilters = ["", "late", "new", "preparing", "ready"] as const
/** Filters.day while the search covers every day. */
const everyDay = "all"
const isDate = (value: unknown) => value === "" || (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value))
const isFilters = (value: unknown): value is Filters => !!value && typeof value === "object"
  && "closed" in value && typeof value.closed === "boolean" && "status" in value && statusFilters.some(s => s === value.status)
  && "day" in value && (value.day === everyDay || isDate(value.day)) && "field" in value && isDate(value.field)

export default function OrdersBoard({ customers, orders, history, create, find = "", leave, ...actions }: Actions & { customers: () => void; history: RestaurantOrder[]; orders: RestaurantOrder[]; create: () => void
  /** What another screen asked to find; `leave` forgets it, so the next visit shows the whole queue. */
  find?: string; leave?: () => void }) {
  const { online, clock, paper } = useLive()
  // Histórico, status and day are history steps (Back undoes them); the search text stays out of history.
  // An empty day follows the current service day; the live list already holds it. field is the date picked in Outro dia.
  const [filters, filter] = useHistoryState("pedidos", noFilters, isFilters)
  const { closed, day } = filters
  // On paper an order is only in the kitchen or ready, so both earlier filters are one.
  const status = paper && filters.status === "new" ? "preparing" : filters.status
  const [query, setQuery] = useState(find)
  const left = useEffectEvent(() => leave?.())
  useEffect(() => () => left(), [])
  // What the date field shows, kept apart from the day so a date still being typed is never reset.
  // Back and Forward bring the field back to the date of their step.
  const [typed, setTyped] = useState(filters.field)
  const [shownField, setShownField] = useState(filters.field)
  if (shownField !== filters.field) {
    setShownField(filters.field)
    setTyped(filters.field)
  }
  const today = serviceDate(clock)
  const yesterday = serviceDate(clock, 1)
  const chosen = day || today
  const every = closed && chosen === everyDay
  const search = normalize(query)
  const byDay = useDayHistory(closed && !every && chosen !== today ? chosen : undefined, history, online)
  const found = useOrderSearch(every && search ? search : undefined, history, online)
  const past = every ? found : byDay
  const loading = closed && chosen !== today && !past.orders && (!every || !!search)
  const shown = !closed ? orders : chosen === today ? history : past.orders ?? []
  const fits = (order: RestaurantOrder, value: typeof status) => !value || (value === "late" ? isLate(order, clock)
    : value === "ready" ? readyHere(order) : order.status === value || (paper && value === "preparing" && order.status === "new"))
  const lateCount = orders.filter(order => isLate(order, clock)).length
  // The server already searched every day.
  const matching = every ? shown : shown.filter(order => fits(order, status)
    && normalize("#" + order.number + " " + identification(order) + " " + (order.delivery?.phone ?? order.contactPhone ?? "")).includes(search))
  const visible = closed ? newestFirst(matching) : byUrgency(matching, clock)
  const section = useQueueGuard(closed ? [] : visible.map(order => order.id), JSON.stringify([closed, status, search]))
  const [finished, setFinished] = useState("")
  useEffect(() => {
    if (!finished) return
    const timer = window.setTimeout(() => setFinished(""), 3000)
    return () => window.clearTimeout(timer)
  }, [finished])
  const { finish } = actions
  const finalize = finish && (async (id: string) => {
    const done = await finish(id)
    if (done) setFinished(orders.find(order => order.id === id)?.number ?? "")
    return done
  })
  return <>
    <PageHeading title={closed ? "Histórico de pedidos" : "Pedidos"} help={<HelpButton place="orders" />}>
      <div className="flex flex-wrap gap-3">
        {actions.access["orders.create"] && <Button disabled={!online} onClick={customers}>Buscar cliente</Button>}
        <Button aria-pressed={closed} onClick={() => { filter({ ...noFilters, closed: !closed }); setQuery("") }}>{closed ? "Voltar à fila" : "Histórico"}</Button>
        {actions.access["orders.create"] && <Button variant="contained" color="primary" disabled={!online} onClick={create}>{actions.started ? "Continuar pedido" : "Novo pedido"}</Button>}
      </div>
    </PageHeading>
    {!closed && <SlipAlerts access={actions.access} />}
    <div className={`mb-[18px] flex flex-wrap gap-2.5 ${closed ? "items-end" : ""}`}>
      <SearchField className="flex-[1_1_280px] max-w-[460px] max-[540px]:max-w-none" label="Buscar pedido" placeholder="Número, nome, mesa ou telefone" value={query} update={setQuery} />
      {!closed && <FilterGroup label="Situação do pedido" className={`max-[540px]:grid max-[540px]:w-full max-[540px]:grid-cols-2 ${paper ? "" : "max-[540px]:[&>:last-child]:col-span-full"}`}>
        {statusFilters.filter(value => !paper || value !== "new").map(value =>
          <FilterButton key={value} pressed={status === value} onClick={() => filter({ ...filters, status: value })}
            tone={filterTone[value].tone} className={`min-h-[52px] ${filterTone[value].className}`}
            count={value === "late" ? lateCount : orders.filter(o => fits(o, value)).length}>
            {value === "late" ? "Atrasados" : paper && value === "preparing" ? "Na cozinha" : value ? statusLabels[value] : "Todos"}
          </FilterButton>)}
      </FilterGroup>}
      {closed && <div className="flex flex-wrap items-end gap-2.5 max-[540px]:grid max-[540px]:w-full max-[540px]:grid-cols-2">
        <FilterGroup label="Dia do histórico" className="max-[540px]:contents">
          {([[today, "Hoje"], [yesterday, "Ontem"]] as const).map(([value, label]) =>
            <FilterButton key={label} tone="muted" className="min-h-12 min-w-[96px] bg-kitchen" pressed={chosen === value} onClick={() => filter({ ...filters, day: value === today ? "" : value, field: "" })}>{label}</FilterButton>)}
          <FilterButton tone="muted" className="min-h-12 bg-kitchen max-[540px]:col-span-full" pressed={every} onClick={() => filter({ ...filters, day: everyDay, field: "" })}>Todos os dias</FilterButton>
        </FilterGroup>
        <Field type="date" label="Outro dia" className="w-[190px] max-[540px]:col-span-full max-[540px]:w-full" value={typed}
          input={{ min: "2020-01-01", max: today, "aria-label": "Outro dia" }}
          onChange={event => { const value = event.target.value; setTyped(value)
            // Changing a date already picked here replaces its step rather than adding one per edit.
            if (/^\d{4}-\d{2}-\d{2}$/.test(value) && value >= "2020-01-01" && value <= today) filter({ ...filters, day: value === today ? "" : value, field: value }, !!filters.field) }} />
      </div>}
    </div>
    {(search || status) && !loading && <div className="mb-3 flex items-center justify-between gap-3">
      <span role="status">{every ? `${visible.length}${past.more ? "+" : ""} ${visible.length === 1 ? "pedido" : "pedidos"}` : `${visible.length} de ${shown.length} pedidos`}</span>
      <Button onClick={() => { if (status) filter({ ...filters, status: "" }); setQuery("") }}>Ver todos</Button>
    </div>}
    {finished && !closed && <div role="status" className="fixed top-2 right-2 z-20 rounded bg-ok px-3 py-2 font-bold whitespace-nowrap text-white max-[540px]:text-sm min-[541px]:right-1/2 min-[541px]:translate-x-1/2">Pedido #{finished} finalizado</div>}
    <section ref={section} aria-label="Pedidos da fila">
      {visible.map(order => <OrderRow key={order.id} order={order} online={online} clock={clock} dated={every} {...actions} finish={finalize} />)}
      {!visible.length && (online && loading ? <Loading>{every ? "Buscando pedidos…" : "Carregando pedidos do dia…"}</Loading> : <Empty>{!online ? "Fila indisponível" : closed && past.error ? past.error : every ? search ? "Nenhum pedido encontrado." : "Busque por número, nome ou telefone." :
        shown.length ? "Nenhum pedido encontrado." : closed ? "Nenhum pedido concluído." : "Nenhum pedido pendente."}</Empty>)}
      {closed && past.more && <Button className="mt-3 min-h-[52px] w-full" disabled={!online} onClick={past.next}>Carregar mais</Button>}
    </section>
  </>
}
