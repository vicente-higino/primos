import type { DeliveryPlan } from "./areas"
import type { Correct } from "./OrderCorrection"
import { canEditOrder } from "./review"
import AreaManager from "./AreaManager"
import SearchField from "./SearchField"
import { normalize } from "./search"
import { useState } from "react"
import { cents, methods } from "./cash"
import { deliveryCommand } from "./api"
import { states, type Courier, type Delivery, type DeliveryCommand } from "./delivery"
import type { RestaurantOrder } from "./domain"
import { money, stationNames, timeUntil } from "./ticketLabels"
import "./DeliveryBoard.css"

type Job = RestaurantOrder & { delivery: Delivery }
type Props = {
  correct: Correct
  plan: DeliveryPlan; newId: () => string
  orders: RestaurantOrder[]; couriers: Courier[]; manage: boolean; online: boolean; clock: number
  receive?: (id: string) => void
}

function dateTime(value: string) {
  return new Date(value).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
}

function useDispatch() {
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  async function save(command: DeliveryCommand) {
    if (busy) return false
    setError("")
    setBusy(true)
    try {
      await deliveryCommand(command)
      return true
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Confira a fila e tente novamente.")
      return false
    } finally { setBusy(false) }
  }
  return { busy, error, save }
}

function Roster({ couriers, online, manage, jobs }: Pick<Props, "couriers" | "online" | "manage"> & { jobs: Job[] }) {
  const [query, setQuery] = useState("")
  const visible = couriers.filter(person => normalize(person.name).includes(normalize(query)))
  const [name, setName] = useState("")
  const { busy, error, save } = useDispatch()
  return <section className="couriers">
    <h2>Motoboys</h2>
    {manage && <form onSubmit={async e => {
      e.preventDefault()
      if (await save({ action: "add", name })) { setName(""); setQuery("") }
    }}>
      <label className="field-label">Nome do motoboy<input value={name} onChange={e => setName(e.target.value)} maxLength={60} required /></label>
      <button disabled={!online || busy || !name.trim()} className="primary">Cadastrar motoboy</button>
    </form>}
    {error && <p className="alert" role="alert">{error}</p>}
    {!couriers.length && <p>Nenhum motoboy cadastrado. O gerente pode adicionar a equipe aqui.</p>}
    {(couriers.length > 4 || query) && <SearchField label="Buscar motoboy" value={query} update={setQuery} />}
    {query && !visible.length && <p role="status">Nenhum motoboy encontrado.</p>}
    {visible.map(courier => {
      const assigned = jobs.filter(o => o.delivery.courierId === courier.id && o.status !== "completed")
      const pending = assigned.filter(o => o.delivery.state === "delivered" && !o.paid)
      const onRoad = assigned.filter(o => ["dispatched", "failed"].includes(o.delivery.state))
      return <div key={courier.id} className="courier-row">
        <div><b>{courier.name}</b> · {courier.active ? "Disponível" : "Indisponível"}
          <p>{onRoad.length} em rota · {pending.length} para acerto</p>
        </div>
        <div>{(["cash", "pix", "card"] as const).map(method => {
          const total = pending.filter(o => o.delivery.collection === method).reduce((sum, o) => sum + Math.round(o.total * 100), 0)
          return total > 0 && <p key={method}>{methods[method]} · <b>{money(total / 100)}</b></p>
        })}</div>
        {manage && <button disabled={!online || busy} onClick={() => void save({
          action: "availability", courierId: courier.id, active: !courier.active,
        })}>{courier.active ? "Marcar indisponível" : "Marcar disponível"}</button>}
      </div>
    })}
  </section>
}

type RowProps = Pick<Props, "couriers" | "online" | "receive" | "manage" | "correct"> & { order: Job }

function DispatchControls({ order, couriers, online, receive, manage, correct }: RowProps) {
  const job = order.delivery
  const { busy, error, save } = useDispatch()
  const [selected, setSelected] = useState("")
  const [mode, setMode] = useState<"fail" | "deliver" | "return">()
  const [reason, setReason] = useState("")
  const [amount, setAmount] = useState(job.tendered?.toFixed(2).replace(".", ",") ?? "")
  const change = (cents(amount) ?? -1) - Math.round(order.total * 100)
  const base = { orderId: order.id, version: job.version }
  const prepaid = job.collection === "prepaid"
  const packed = order.status === "ready"
  const available = couriers.filter(c => c.active && (job.state !== "assigned" || job.courierId !== c.id))
  return <fieldset disabled={!online || busy} className="dispatch-controls">
    {["waiting", "assigned", "returned"].includes(job.state) && available.length > 0 &&
      <form onSubmit={e => {
        e.preventDefault()
        void save({ ...base, action: "assign", courierId: Number(selected) })
      }}>
        <select required aria-label="Escolher motoboy" value={selected} onChange={e => setSelected(e.target.value)}>
          <option value="">Escolher motoboy</option>
          {available.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <button disabled={!available.some(c => c.id === Number(selected))}>{job.state === "assigned" ? "Reatribuir" : "Atribuir"}</button>
      </form>}
    {job.state === "assigned" && <button className="primary" disabled={!packed || (prepaid && !order.paid)}
      onClick={() => void save({ ...base, action: "depart" })}>
      {!packed ? "Aguarda embalagem" : prepaid && !order.paid ? "Aguarda pagamento" : "Registrar saída"}
    </button>}
    {job.state === "dispatched" && !mode && <>
      <button className="primary" onClick={() => setMode("deliver")}>Registrar entrega</button>
      <button className="caution" onClick={() => setMode("fail")}>Tentativa falhou</button>
    </>}
    {job.state === "failed" && !mode && <button onClick={() => setMode("return")}>Registrar retorno</button>}
    {mode && <form className="dispatch-confirm" onSubmit={e => {
      e.preventDefault()
      void save({ ...base, action: mode, tendered: amount, reason: mode === "deliver" ? undefined : reason })
    }}>
      {mode !== "deliver" ? <label className="field-label">Motivo {mode === "fail" ? "da falha" : "do retorno"}
        <input required maxLength={240} value={reason} onChange={e => setReason(e.target.value)} /></label>
        : job.collection === "cash" ? <label className="field-label">Dinheiro recebido (R$)
          <input inputMode="decimal" required value={amount} onChange={e => setAmount(e.target.value)} />
          <span>{change >= 0 ? "Troco " + money(change / 100) : "Confira o valor recebido."}</span></label>
        : <p>{job.collection === "prepaid" ? "Confirmar entrega e finalizar pedido?" : "Confira o pagamento em " + methods[job.collection] + " com o motoboy."}</p>}
      <button onClick={() => setMode(undefined)} type="button">Cancelar</button>
      <button className="primary" disabled={mode === "deliver" ? job.collection === "cash" && change < 0 : !reason.trim()}>
        {mode === "deliver" ? "Confirmar entrega" : mode === "fail" ? "Confirmar falha" : "Confirmar retorno"}
      </button>
    </form>}
    {receive && !order.paid && (prepaid || job.state === "delivered") &&
      <button onClick={() => receive(order.id)}>{prepaid ? "Receber no caixa" : "Acertar no caixa"}</button>}
    {canEditOrder(order, manage) && <button onClick={() => correct(order, "edit")}>Editar pedido</button>}
    {error && <p role="alert" className="late">{error}</p>}
  </fieldset>
}

function DeliveryRow({ clock, ...props }: RowProps & { clock: number }) {
  const { order, couriers } = props
  const job = order.delivery
  const name = (id: number | null) => couriers.find(c => c.id === id)?.name
  const remaining = timeUntil(job.arrival, clock)
  const late = job.state !== "delivered" && remaining < 0
  const waiting = order.stationTasks.filter(t => t.status !== "ready").map(t => stationNames[t.station])
  return <article className="delivery-row">
    <div>
      <h2>#{order.number} · {order.customer}{!!order.revision && " · Revisado"}</h2>
      <b className={late ? "late" : ""}>Até {dateTime(job.arrival)}{late && " · " + -remaining + " min de atraso"}</b>
      <p>{job.address}</p>
      {job.draft?.label && <p>Entrada · {job.draft.label}</p>}
      {job.reference && <p>{job.reference}</p>}
      <p>{job.phone}</p>
    </div>
    <div>
      <b>{states[job.state]}{job.courierId && " · " + name(job.courierId)}</b>
      <p>{waiting.length ? "Aguarda " + waiting.join(", ") : "Embalagem pronta"}</p>
      <p><strong>{money(order.total)}</strong> · {order.paid ? "Pago" : order.status === "completed" ? "Estornado"
        : job.collection === "prepaid" ? "Pagar antes da saída" : methods[job.collection] + (job.state === "delivered" ? " · Acerto pendente" : " na entrega")}</p>
      {job.tendered !== null && <p>{job.state === "delivered" ? "Recebido" : "Receber"} {money(job.tendered)} · Troco {money(job.tendered - order.total)}</p>}
      <details><summary>Histórico da entrega</summary>
        <p>{job.areaName && job.areaName + " · "}Taxa incluída · {money(job.fee)}{job.estimatedMinutes && " · " + job.estimatedMinutes + " min"}</p>
        {job.events.map(event => <p key={event.id}>{dateTime(event.createdAt)} · {states[event.state]} · {name(event.courierId)} · {event.actor}
          {event.reason && <strong> · {event.reason}</strong>}</p>)}
      </details>
    </div>
    {order.status !== "completed" && <DispatchControls key={job.version} {...props} />}
  </article>
}

export default function DeliveryBoard({ plan, newId, orders, couriers, manage, clock, online, receive, correct }: Props) {
  const [search, setSearch] = useState("")
  const [tab, setTab] = useState("Em aberto")
  const [filter, setFilter] = useState("")
  const jobs = orders.filter((order): order is Job => Boolean(order.delivery))
  const active = jobs.filter(o => o.status !== "completed")
  const visible = jobs.filter(o => (tab === "Concluídas" ? o.status === "completed"
    : tab === "Para acerto" ? o.status !== "completed" && o.delivery.state === "delivered"
    : o.status !== "completed") && (!filter || o.delivery.courierId === Number(filter))
    && normalize(["#" + o.number, o.customer, o.delivery.address, o.delivery.phone].join(" ")).includes(normalize(search)))
  if (tab !== "Concluídas") visible.sort((a, b) => Date.parse(a.delivery.arrival) - Date.parse(b.delivery.arrival))
  const late = active.filter(o => o.delivery.state !== "delivered" && timeUntil(o.delivery.arrival, clock) < 0)
  return <>
    <div className="heading"><h1>Entregas</h1>
      <b className={late.length ? "late" : ""}>{active.length} em aberto · {late.length} fora do prazo</b>
    </div>
    {tab !== "Motoboys" && tab !== "Áreas" && <SearchField label="Buscar entrega" placeholder="Pedido, cliente, endereço ou telefone" value={search} update={setSearch} />}
    <div className="stations delivery-tabs">
      {["Em aberto", "Para acerto", "Concluídas", "Motoboys"].map(label =>
        <button key={label} aria-pressed={tab === label} onClick={() => setTab(label)}>{label}</button>)}
      {manage && receive && <button aria-pressed={tab === "Áreas"} onClick={() => setTab("Áreas")}>Áreas</button>}
      {tab !== "Motoboys" && tab !== "Áreas" && <select aria-label="Filtrar por motoboy" value={filter} onChange={e => setFilter(e.target.value)}>
        <option value="">Todos os motoboys</option>
        {couriers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>}
    </div>
    {tab === "Áreas" && manage && receive ? <AreaManager plan={plan} newId={newId} online={online} /> : tab === "Motoboys" ? <Roster couriers={couriers} online={online} manage={manage} jobs={jobs} /> : <>
      {(filter || search) && <div className="filter-result">
        <span role="status">{visible.length} {visible.length === 1 ? "entrega" : "entregas"}</span>
        <button onClick={() => { setSearch(""); setFilter("") }}>Limpar filtros</button>
      </div>}
      {tab === "Em aberto" && !couriers.some(c => c.active) && <p className="alert">Nenhum motoboy disponível. Confira a aba Motoboys.</p>}
      {visible.map(order => <DeliveryRow key={order.id} order={order} couriers={couriers} clock={clock} online={online} receive={receive} correct={correct} manage={manage} />)}
      {!visible.length && <p className="empty">Nenhuma entrega nesta lista.</p>}
    </>}
  </>
}
