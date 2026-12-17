import SearchField from "./SearchField"
import { normalize } from "./search"
import { canCollect, states } from "./delivery"
import { useState } from "react"
import type { OrderStatus, RestaurantOrder, StationTaskStatus } from "./domain"
import { TicketLine } from "./Ingredients"
import { elapsedMinutes, money, sourceLabels, stationNames, timeUntil } from "./ticketLabels"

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

type Actions = { receive?: (id: string) => void; online: boolean; clock: number; finish: (id: string) => Promise<void> }

function OrderRow({ order, online, clock, finish, receive }: Actions & { order: RestaurantOrder }) {
  const [saving, setSaving] = useState(false)
  const ready = order.status === "ready"
  const remaining = timeUntil(order.promisedAt, clock)
  const due = new Date(order.promisedAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
  const count = order.lines.reduce((total, line) => total + line.quantity, 0)
  return <article className="order-row">
    <div>
      <h2>#{order.number} {identification(order)}</h2>
      <small>{sourceLabels[order.source]} · {order.orderType === "Dine in" ? "No local" : order.orderType === "Pickup" ? "Retirada" : "Entrega"}</small>
    </div>
    <div>
      <strong className={order.status}>{order.delivery && ready ? states[order.delivery.state] : statusLabels[order.status]}</strong>
      {order.delivery && <small>Entrega até {new Date(order.delivery.arrival).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</small>}
      <small>Há {elapsedMinutes(order.createdAt, clock)} min · <span className={!ready && remaining < 0 ? "late" : ""}>
        {!ready && remaining < 0 ? `${-remaining} min de atraso` : `${order.delivery ? "Preparo" : "Prazo"} ${due}`}
      </span></small>
    </div>
    <div className="tasks">
      {order.stationTasks.map(item => <div key={item.station} className={item.status}>
        {stationNames[item.station]} <span>{taskStatusLabels[item.status]}</span>
      </div>)}
    </div>
    <div className="order-total"><strong>{money(order.total)}</strong><small className={order.paid ? "paid" : ""}>{order.paid ? "Pago" : order.delivery?.state === "delivered" ? "Acerto pendente" : "A receber"}</small></div>
    {!order.paid && canCollect(order.delivery) && receive && <button disabled={!online} onClick={() => receive(order.id)}>Receber</button>}
    {!order.delivery && ready && order.paid && <button className="primary" disabled={!online || saving} onClick={async () => {
      setSaving(true)
      try { await finish(order.id) } finally { setSaving(false) }
    }}>{saving ? "Finalizando…" : "Finalizar pedido"}</button>}
    <details>
      <summary>{count} {count === 1 ? "item" : "itens"} · Detalhes</summary>
      {!order.delivery && order.orderType === "Delivery" && <p>Pedido anterior ao controle de entregas. Confira a entrega manualmente.</p>}
      {order.delivery && <p>{order.delivery.address} · {order.delivery.phone} · Taxa {money(order.delivery.fee)}</p>}
      <ul>{order.lines.map(line => <TicketLine key={line.id} line={line} demo={order.id.startsWith("demo-")} />)}</ul>
    </details>
  </article>
}

export default function OrdersBoard({ orders, create, ...actions }: Actions & { orders: RestaurantOrder[]; create: () => void }) {
  const [query, setQuery] = useState("")
  const [status, setStatus] = useState<OrderStatus | "">("")
  const search = normalize(query)
  const visible = orders.filter(order => (!status || order.status === status)
    && normalize("#" + order.number + " " + identification(order)).includes(search))
    .sort((a, b) => Number(b.status === "ready") - Number(a.status === "ready") || Date.parse(a.createdAt) - Date.parse(b.createdAt))
  return <>
    <div className="heading">
      <h1>Pedidos</h1>
      <button className="primary" disabled={!actions.online} onClick={create}>Novo pedido</button>
    </div>
    <div className="order-search">
      <SearchField label="Buscar pedido" placeholder="Número, nome ou mesa" value={query} update={setQuery} />
      <div className="stations" role="group" aria-label="Situação do pedido">
        {(["", "new", "preparing", "ready"] as const).map(value =>
          <button key={value} aria-pressed={status === value} onClick={() => setStatus(value)}>
            {value ? statusLabels[value] : "Todos"} <b>{orders.filter(o => !value || o.status === value).length}</b>
          </button>)}
      </div>
    </div>
    {(search || status) && <div className="filter-result">
      <span role="status">{visible.length} de {orders.length} pedidos</span>
      <button onClick={() => { setStatus(""); setQuery("") }}>Ver todos</button>
    </div>}
    <section aria-label="Pedidos da fila">
      {visible.map(order => <OrderRow key={order.id} order={order} {...actions} />)}
      {!visible.length && <p className="empty" role="status">{!actions.online ? "Fila indisponível" :
        orders.length ? "Nenhum pedido encontrado." : "Nenhum pedido pendente."}</p>}
    </section>
  </>
}
