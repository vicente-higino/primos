import { useLive } from "./live"
import type { Correct } from "./OrderCorrection"
import { canCancelOrder, canEditOrder, canRefundOrder, mayRequestCancel, mayRequestRefund } from "./review"
import type { Access } from "./permissions"
import { methods } from "./cash"
import SearchField from "./SearchField"
import { normalize } from "./search"
import { canCollect, states } from "./delivery"
import { awaitsCounterHandoff, byUrgency, isLate, newestFirst } from "./orderQueue"
import { useState } from "react"
import type { OrderStatus, RestaurantOrder, StationTaskStatus } from "./domain"
import { TicketLine } from "./Ingredients"
import { elapsedMinutes, money, sourceLabels, stationNames, timeUntil } from "./ticketLabels"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { Empty, FilterButton, FilterGroup, PageHeading } from "./ui"
import { actionLine, stateTone, summaryClass } from "./styles"

const detail = "block text-[.92rem] text-muted"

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
  reorder: (order: RestaurantOrder) => void; access: Access; correct: Correct; finish: (id: string) => Promise<unknown>
  /** Opens the Caixa on this order; with finish, a ready counter order is completed once paid. */
  receive?: (id: string, finish?: boolean) => void
  openDelivery: () => void
}

function OrderRow({ order, online, clock, finish, receive, access, correct, reorder, openDelivery }: Actions & { order: RestaurantOrder; online: boolean; clock: number }) {
  const [saving, setSaving] = useState(false)
  const closed = order.canceled || order.status === "completed"
  const ready = order.status === "ready"
  const late = isLate(order, clock)
  // Completing an order needs orders.create on the server.
  const handoff = awaitsCounterHandoff(order) && access["orders.create"]
  const due = new Date(order.promisedAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
  const count = order.lines.reduce((total, line) => total + line.quantity, 0)
  return <article data-late={late || undefined} className="grid grid-cols-[1.3fr_1fr_minmax(210px,1fr)_.7fr_165px] items-start gap-x-[22px] border-t border-rule bg-white px-5 pt-4 [overflow-wrap:anywhere]
    data-late:border-l-[6px] data-late:border-l-danger data-late:pl-[14px]
    max-[1000px]:grid-cols-2 max-[1000px]:gap-x-4 max-[1000px]:gap-y-2.5 max-[1000px]:px-3.5 max-[1000px]:data-late:pl-2">
    <div>
      <Typography variant="h2" className="text-[1.14rem]">#{order.number} {identification(order)}</Typography>
      <small className={detail}>{sourceLabels[order.source]} · {order.orderType === "Dine in" ? "No local" : order.orderType === "Pickup" ? "Retirada" : "Entrega"}</small>
    </div>
    <div className="max-[1000px]:text-right">
      <strong className={stateTone[order.status]}>{order.canceled ? "Cancelado" : order.delivery && ready ? states[order.delivery.state] : statusLabels[order.status]}</strong>
      {order.delivery && <small className={detail}>Entrega até {new Date(order.delivery.arrival).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</small>}
      {!closed && <small className={detail}>Há {elapsedMinutes(order.createdAt, clock)} min · <span className={late ? "font-bold text-danger" : ""}>
        {late ? `${-timeUntil(order.promisedAt, clock)} min de atraso` : `${order.delivery ? "Preparo" : "Prazo"} ${due}`}
      </span></small>}
    </div>
    <div className="text-[.9em] text-muted max-[1000px]:col-span-full border-0 border-dashed max-[1000px]:border-t max-[1000px]:border-rule max-[1000px]:pt-1.5">
      {!closed && order.stationTasks.map(item => <div key={item.station} className={`flex items-center justify-between gap-3 py-1 ${stateTone[item.status] ?? ""}`}>
        {stationNames[item.station]} <span>{taskStatusLabels[item.status]}</span>
      </div>)}
    </div>
    <div className="text-right text-[1.14rem] max-[1000px]:self-center max-[1000px]:text-left"><strong>{money(order.total)}</strong><small className={`${detail} ${order.paid ? "text-ok" : ""}`}>{order.canceled ? "Cancelado" : order.receipt && order.receipt.remaining < order.total ? "Reembolsado " + money(order.total - order.receipt.remaining) : order.paid ? "Pago" : closed ? "Sem recebimento" : order.delivery?.state === "delivered" ? "Acerto pendente" : "A receber"}</small></div>
    <div className="grid gap-2 [&_button]:min-h-[52px] max-[1000px]:[&_button]:px-1.5">
      {handoff && !order.paid && receive ? <Button variant="contained" color="primary" disabled={!online} onClick={() => receive(order.id, true)}>Receber e finalizar</Button>
        : !closed && !order.paid && canCollect(order.delivery) && receive && <Button disabled={!online} onClick={() => receive(order.id)}>Receber</Button>}
      {!closed && ready && order.delivery && <Button onClick={openDelivery}>Ver em Entregas</Button>}
      {handoff && order.paid && <Button variant="contained" color="primary" disabled={!online || saving} onClick={async () => {
        setSaving(true)
        try { await finish(order.id) } finally { setSaving(false) }
      }}>{saving ? "Finalizando…" : "Finalizar pedido"}</Button>}
      {canEditOrder(order, access) && <Button disabled={!online || saving} onClick={() => correct(order, "edit")}>Editar pedido</Button>}
    </div>
    <details className="col-span-full">
      <summary className={summaryClass}>{count} {count === 1 ? "item" : "itens"} · Detalhes</summary>
      {order.contactPhone && <p>Telefone · {order.contactPhone}</p>}
      {order.receipt ? <p>Pago · {methods[order.receipt.method]}</p>
        : order.preferredMethod && <p>Pagamento previsto · {methods[order.preferredMethod]}</p>}
      {!order.delivery && order.orderType === "Delivery" && <p>Pedido anterior ao controle de entregas.</p>}
      {order.delivery && <p>{order.delivery.areaName && order.delivery.areaName + " · "}{order.delivery.address} · {order.delivery.phone} · Taxa {money(order.delivery.fee)}</p>}
      <ul className="m-0 mb-[18px] p-0">{order.lines.map(line => <TicketLine key={line.id} line={line} demo={order.id.startsWith("demo-")} />)}</ul>
      {order.corrections?.map(c => <p key={c.at}>{new Date(c.at).toLocaleString("pt-BR")} · {c.actor} · {c.reason} · {money(c.beforeTotal)} → {money(c.afterTotal)}
        {c.refund > 0 && " · Devolvido " + money(c.refund)}{c.approvedBy && " · aprovado por " + c.approvedBy}</p>)}
      <div className={actionLine}>
        {mayRequestCancel(access) && canCancelOrder(order) && <Button disabled={!online} color="error" onClick={() => correct(order, "cancel")}>Cancelar pedido</Button>}
        {closed && !order.customerId && <Button disabled={!online} onClick={() => reorder(order)}>Repetir pedido</Button>}
        {mayRequestRefund(access) && canRefundOrder(order) &&
          <Button disabled={!online} color="error" onClick={() => correct(order, "refund")}>Reembolsar</Button>}
      </div>
    </details>
  </article>
}

export default function OrdersBoard({ customers, orders, history, create, ...actions }: Actions & { customers: () => void; history: RestaurantOrder[]; orders: RestaurantOrder[]; create: () => void }) {
  const { online, clock } = useLive()
  const [closed, setClosed] = useState(false)
  const [query, setQuery] = useState("")
  const [status, setStatus] = useState<OrderStatus | "late" | "">("")
  const search = normalize(query)
  const shown = closed ? history : orders
  const fits = (order: RestaurantOrder, value: typeof status) => !value || (value === "late" ? isLate(order, clock) : order.status === value)
  const lateCount = orders.filter(order => isLate(order, clock)).length
  const matching = shown.filter(order => fits(order, status)
    && normalize("#" + order.number + " " + identification(order) + " " + (order.delivery?.phone ?? order.contactPhone ?? "")).includes(search))
  const visible = closed ? newestFirst(matching) : byUrgency(matching, clock)
  return <>
    <PageHeading title={closed ? "Histórico de pedidos" : "Pedidos"}>
      <div className="flex flex-wrap gap-3">
        {actions.access["orders.create"] && <Button disabled={!online} onClick={customers}>Clientes</Button>}
        <Button aria-pressed={closed} onClick={() => { setClosed(!closed); setStatus(""); setQuery("") }}>{closed ? "Voltar à fila" : "Histórico"}</Button>
        {actions.access["orders.create"] && <Button variant="contained" color="primary" disabled={!online} onClick={create}>Novo pedido</Button>}
      </div>
    </PageHeading>
    <div className="mb-[18px] flex flex-wrap gap-2.5">
      <SearchField className="flex-[1_1_280px] max-w-[460px] max-[540px]:max-w-none" label="Buscar pedido" placeholder="Número, nome, mesa ou telefone" value={query} update={setQuery} />
      {!closed && <FilterGroup label="Situação do pedido" className="max-[540px]:grid max-[540px]:w-full max-[540px]:grid-cols-2 max-[540px]:[&>:last-child]:col-span-full">
        {(["", "late", "new", "preparing", "ready"] as const).map(value =>
          <FilterButton key={value} pressed={status === value} onClick={() => setStatus(value)}
            className={`min-h-[52px] ${value === "late" && lateCount ? "text-danger" : value === "ready" && orders.some(o => o.status === "ready") ? "text-ok" : ""}`}
            count={value === "late" ? lateCount : orders.filter(o => fits(o, value)).length}>
            {value === "late" ? "Atrasados" : value ? statusLabels[value] : "Todos"}
          </FilterButton>)}
      </FilterGroup>}
    </div>
    {(search || status) && <div className="mb-3 flex items-center justify-between gap-3">
      <span role="status">{visible.length} de {closed ? history.length : orders.length} pedidos</span>
      <Button onClick={() => { setStatus(""); setQuery("") }}>Ver todos</Button>
    </div>}
    <section aria-label="Pedidos da fila">
      {visible.map(order => <OrderRow key={order.id} order={order} online={online} clock={clock} {...actions} />)}
      {!visible.length && <Empty>{!online ? "Fila indisponível" :
        shown.length ? "Nenhum pedido encontrado." : closed ? "Nenhum pedido concluído." : "Nenhum pedido pendente."}</Empty>}
    </section>
  </>
}
