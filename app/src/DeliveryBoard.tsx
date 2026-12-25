import { HelpButton } from "./help/Help"
import { useLive } from "./live"
import type { DeliveryPlan } from "./areas"
import type { Correct } from "./OrderCorrection"
import { canCancelOrder, canEditOrder, mayRequestCancel } from "./review"
import type { Access } from "./permissions"
import ThermalPrint from "./ThermalPrint"
import AreaManager from "./AreaManager"
import { LocalMap } from "./LocalMap"
import SearchField from "./SearchField"
import { normalize } from "./search"
import type { DeliveryTab } from "./features"
import { useEffect, useState } from "react"
import { amountDue, cents, unusualChange } from "./cash"
import { usePayments } from "./usePayments"
import { courierLogins, deliveryCommand } from "./api"
import { byNextStep, courierSettlement, departedAt, nextStep, states, type Courier, type Delivery, type DeliveryCommand } from "./delivery"
import type { RestaurantOrder } from "./domain"
import { orderTitle } from "./orderDetails"
import { money, timeUntil } from "./ticketLabels"
import { useStations } from "./useStations"
import Button from "@mui/material/Button"
import Checkbox from "@mui/material/Checkbox"
import Typography from "@mui/material/Typography"
import { ChoiceGroup, Empty, Field, FilterButton, FilterGroup, PageHeading, Loading } from "./ui"
import { Notice } from "./Shell"
import { summaryClass } from "./styles"
import ReasonField, { failReasons, returnReasons } from "./ReasonField"

const row = "grid items-start gap-[18px] border-0 border-t border-solid border-rule bg-white p-5 [overflow-wrap:anywhere] max-[900px]:grid-cols-2 max-[900px]:p-3.5 max-[560px]:grid-cols-1 max-[560px]:gap-3"
const searchClass = "clear-both my-4 max-w-[540px]"

type Job = RestaurantOrder & { delivery: Delivery }
type Props = {
  correct: Correct
  plan: DeliveryPlan; newId: () => string
  orders: RestaurantOrder[]; couriers: Courier[]; access: Access
  /** Show the delivery area editor (general screens only). */
  areas: boolean
  receive?: (id: string) => void
  /** receive takes the payment on this screen rather than in the Caixa (Delivery terminal). */
  here?: boolean
  /** The tab another screen asked for. */
  start?: DeliveryTab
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

/** Links the courier to an account that opens the courier screen, or removes the link. */
function LoginForm({ courier, online, busy, save, close }: { courier: Courier; online: boolean; busy: boolean
  save: (command: DeliveryCommand) => Promise<boolean>; close: () => void }) {
  const current = courier.login ?? ""
  const [login, setLogin] = useState(current)
  const [free, setFree] = useState<string[]>()
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!online) return
    const controller = new AbortController()
    courierLogins(controller.signal).then(logins => { setFree(logins); setFailed(false) })
      .catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [online, attempt])
  const names = [...new Set([...current ? [current] : [], ...free ?? []])]
  return <form className="col-span-full grid gap-3" onSubmit={async e => {
    e.preventDefault()
    if (await save({ action: "login", courierId: courier.id, login: login === "-" ? "" : login })) close()
  }}>
    {/* "-" is not a valid login, so it can stand for removing the link. */}
    {names.length > 0 && <ChoiceGroup label="Login no celular" value={login} change={setLogin} disabled={busy} maxButtons={6}
      options={[...names.map(name => [name, name] as const), ...current ? [["-", "Sem login"] as const] : []]} />}
    {!free && !failed && <Loading row>Carregando contas…</Loading>}
    {free && !names.length && <p role="status">Nenhuma conta de motoboy livre. Crie em Gestão → Equipe.</p>}
    {failed && <p role="alert" className="text-danger">Não foi possível carregar as contas.</p>}
    <div className="flex flex-wrap justify-end gap-2">
      <Button type="button" onClick={close}>Cancelar</Button>
      {failed && <Button type="button" disabled={!online} onClick={() => setAttempt(n => n + 1)}>Tentar novamente</Button>}
      {names.length > 0 && <Button type="submit" variant="contained" color="primary" disabled={!online || busy || login === current}>Salvar login</Button>}
    </div>
  </form>
}

function CourierRow({ courier, jobs, manage, online, receive, here }: { courier: Courier; jobs: Job[]; manage: boolean; online: boolean; receive?: (id: string) => void; here?: boolean }) {
  const { busy, error, save } = useDispatch()
  const { config } = usePayments()
  const [renaming, setRenaming] = useState(false)
  const [pricing, setPricing] = useState(false)
  const [linking, setLinking] = useState(false)
  const [pay, setPay] = useState(courier.pay ? courier.pay.toFixed(2).replace(".", ",") : "")
  const today = jobs.filter(o => o.delivery.courierId === courier.id && o.delivery.state === "delivered")
  const earned = today.reduce((sum, o) => sum + Math.round((o.delivery.courierPay ?? 0) * 100), 0)

  const [name, setName] = useState(courier.name)
  const assigned = jobs.filter(o => o.delivery.courierId === courier.id && o.status !== "completed")
  const pending = assigned.filter(o => o.delivery.state === "delivered" && !o.paid)
  const onRoad = assigned.filter(o => ["dispatched", "failed"].includes(o.delivery.state))
  const open = assigned.filter(o => o.delivery.state !== "waiting" && o.delivery.state !== "returned").length
  const floats = assigned.filter(o => o.delivery.courierId === courier.id && ["dispatched", "failed", "delivered"].includes(o.delivery.state))
    .reduce((sum, o) => sum + Math.round((o.delivery.changeFloat ?? 0) * 100), 0)
  return <div role="group" aria-label={courier.name} className={`${row} grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-center`}>
    <div><b>{courier.name}</b> · {courier.active ? "Disponível" : "Indisponível"}
      <p className="mt-1 text-muted">{onRoad.length} em rota · {pending.length} para acerto</p>
      <p className="mt-1 text-muted">Hoje · {today.length} {today.length === 1 ? "entrega" : "entregas"}{earned > 0 && <> · a pagar <b>{money(earned / 100)}</b></>}</p>
      {floats > 0 && <p className="mt-1 text-muted">Troco levado · <b>{money(floats / 100)}</b></p>}
    </div>
    <div>{config.methods.map(({ id, name }) => {
      const total = pending.filter(o => o.delivery.collection === id).reduce((sum, o) => sum + Math.round(amountDue(o) * 100), 0)
      return total > 0 && <p className="mt-1 text-muted" key={id}>{name} · <b>{money(total / 100)}</b></p>
    })}</div>
    {(manage || receive) && <div className="grid gap-2 max-[900px]:col-span-full">
      {receive && pending.length > 0 && <Button variant="contained" color="primary" onClick={() => receive(courierSettlement(pending, courier.id)[0].id)}>
        {here ? "Acertar" : "Acertar no caixa"} · {pending.length}</Button>}
      {manage && <><Button disabled={!online || busy} onClick={() => void save({ action: "availability", courierId: courier.id, active: !courier.active })}>
        {courier.active ? "Marcar indisponível" : "Marcar disponível"}</Button>
      {!renaming && <Button disabled={!online || busy} onClick={() => setRenaming(true)}>Renomear</Button>}
      {!pricing && <Button disabled={!online || busy} onClick={() => setPricing(true)}>{"Valor por entrega" + (courier.pay ? " · " + money(courier.pay) : "")}</Button>}
      {!linking && <Button disabled={!online || busy} onClick={() => setLinking(true)}>{"Login no celular" + (courier.login ? " · " + courier.login : "")}</Button>}
      {!courier.active && !open && !renaming && <div className="mt-2 grid border-0 border-t border-dashed border-rule pt-3">
        <Button color="error" disabled={!online || busy} onClick={() => void save({ action: "archive", courierId: courier.id, archived: true })}>Arquivar</Button>
      </div>}</>}
    </div>}
    {renaming && <form className="col-span-full flex flex-wrap items-end gap-2" onSubmit={async e => {
      e.preventDefault()
      if (await save({ action: "rename", courierId: courier.id, name })) setRenaming(false)
    }}>
      <Field className="min-w-0 flex-1 max-[560px]:basis-full" label="Novo nome" value={name} onChange={e => setName(e.target.value)} required input={{ maxLength: 60 }} />
      <Button type="button" onClick={() => { setRenaming(false); setName(courier.name) }}>Cancelar</Button>
      <Button type="submit" variant="contained" color="primary" disabled={!online || busy || !name.trim() || name.trim() === courier.name}>Salvar nome</Button>
    </form>}
    {linking && <LoginForm courier={courier} online={online} busy={busy} save={save} close={() => setLinking(false)} />}
    {pricing && <form className="col-span-full flex flex-wrap items-end gap-2" onSubmit={async e => {
      e.preventDefault()
      if (await save({ action: "pay", courierId: courier.id, amount: pay })) setPricing(false)
    }}>
      <Field className="min-w-0 flex-1 max-[560px]:basis-full" label="Valor por entrega (R$)" value={pay} onChange={e => setPay(e.target.value)}
        input={{ inputMode: "decimal", maxLength: 15 }} error={!!pay && cents(pay) === null} />
      <Button type="button" onClick={() => setPricing(false)}>Cancelar</Button>
      <Button type="submit" variant="contained" color="primary" disabled={!online || busy || (!!pay && cents(pay) === null)}>Salvar valor</Button>
    </form>}
    {error && <p role="alert" className="col-span-full text-danger">{error}</p>}
  </div>
}

function Roster({ couriers, online, access, jobs, receive, here }: Pick<Props, "couriers" | "access" | "receive" | "here"> & { online: boolean } & { jobs: Job[] }) {
  const manage = access["delivery.couriers"]
  const [query, setQuery] = useState("")
  const current = couriers.filter(person => !person.archived)
  const archived = couriers.filter(person => person.archived)
  const visible = current.filter(person => normalize(person.name).includes(normalize(query)))
  const [name, setName] = useState("")
  const { busy, error, save } = useDispatch()
  return <section className="max-w-[960px]">
    <Typography variant="h2">Motoboys</Typography>
    {manage && <form className="my-4 flex flex-wrap items-end gap-2" onSubmit={async e => {
      e.preventDefault()
      if (await save({ action: "add", name })) { setName(""); setQuery("") }
    }}>
      <Field className="min-w-0 flex-1 max-[560px]:basis-full" label="Nome do motoboy" value={name} onChange={e => setName(e.target.value)} required input={{ maxLength: 60 }} />
      <Button type="submit" variant="contained" color="primary" className="max-[560px]:w-full" disabled={!online || busy || !name.trim()}>Cadastrar motoboy</Button>
    </form>}
    {error && <Notice severity="error">{error}</Notice>}
    {!current.length && <p>Nenhum motoboy cadastrado.</p>}
    {(current.length > 4 || query) && <SearchField className={searchClass} label="Buscar motoboy" value={query} update={setQuery} />}
    {query && !visible.length && <p role="status">Nenhum motoboy encontrado.</p>}
    {visible.map(courier => <CourierRow key={courier.id + courier.name} courier={courier} jobs={jobs} manage={manage} online={online} receive={receive} here={here} />)}
    {archived.length > 0 && <details className="mt-6"><summary className={summaryClass}>Arquivados · {archived.length}</summary>
      {archived.map(courier => <div key={courier.id} className={`${row} grid-cols-[minmax(0,1fr)_auto] items-center`}>
        <b>{courier.name}</b>
        {manage && <Button disabled={!online || busy} onClick={() => void save({ action: "archive", courierId: courier.id, archived: false })}>Restaurar</Button>}
      </div>)}
    </details>}
  </section>
}

/** Change the customer asked for, as the starting value of Troco levado. */
function owedChange(order: Job) {
  const { tendered } = order.delivery
  const owed = tendered !== null ? Math.round(tendered * 100) - Math.round(order.total * 100) : 0
  return owed > 0 ? (owed / 100).toFixed(2).replace(".", ",") : ""
}

/** One courier leaving with several packed orders. Each cash order records the change it takes. */
function GroupDeparture({ name, orders, disabled, send }: { name?: string; orders: Job[]; disabled: boolean; send: (command: DeliveryCommand) => void }) {
  const [floats, setFloats] = useState<Record<string, string>>({})
  const cash = orders.filter(o => o.delivery.collection === "cash")
  const float = (o: Job) => floats[o.id] ?? owedChange(o)
  const invalid = (o: Job) => !!float(o) && cents(float(o)) === null
  const total = cash.reduce((sum, o) => sum + (cents(float(o)) ?? 0), 0)
  return <form aria-label={"Saída de " + name} className="mb-3 grid gap-3 border border-solid border-rule bg-white p-3" onSubmit={e => {
    e.preventDefault()
    if (cash.some(invalid)) return
    send({ action: "batch", step: "depart", orders: orders.map(o => ({ orderId: o.id, version: o.delivery.version,
      ...o.delivery.collection === "cash" ? { changeFloat: float(o) } : {} })) })
  }}>
    {cash.length > 0 && <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,13rem),1fr))] gap-3">
      {cash.map(o => <Field key={o.id} label={`Troco levado #${o.number} (R$)`} value={float(o)} onChange={e => setFloats(all => ({ ...all, [o.id]: e.target.value }))}
        input={{ inputMode: "decimal", maxLength: 15 }} error={invalid(o)} hint={invalid(o) && "Use reais e até duas casas decimais."} />)}
    </div>}
    <div className="flex flex-wrap items-center justify-between gap-3">
      <b>{name} · {orders.length} pedidos prontos para sair{total > 0 && " · Troco " + money(total / 100)}</b>
      <Button type="submit" variant="contained" color="primary" disabled={disabled || cash.some(invalid)}>Registrar saída de todos</Button>
    </div>
  </form>
}

type RowProps = Pick<Props, "couriers" | "receive" | "here" | "access" | "correct"> & { order: Job; online: boolean }

function DispatchControls({ order, couriers, online, receive, here, access, correct }: RowProps) {
  const dispatcher = access["delivery.dispatch"]
  const job = order.delivery
  const { busy, error, save } = useDispatch()
  const { methodName } = usePayments()
  const [selected, setSelected] = useState("")
  const [mode, setMode] = useState<"fail" | "deliver" | "return">()
  const [reason, setReason] = useState("")
  const [amount, setAmount] = useState(job.tendered?.toFixed(2).replace(".", ",") ?? "")
  const change = (cents(amount) ?? -1) - Math.round(order.total * 100)
  // The amount whose large change was confirmed: typing another one asks again.
  const [checked, setChecked] = useState("")
  const unusual = unusualChange(0, change)
  const [float, setFloat] = useState(() => owedChange(order))
  const floatInvalid = !!float && cents(float) === null
  const base = { orderId: order.id, version: job.version }
  const prepaid = job.collection === "prepaid"
  const packed = order.status === "ready"
  const available = couriers.filter(c => c.active && (job.state !== "assigned" || job.courierId !== c.id))
  return <fieldset disabled={!online || busy} className="m-0 grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 border-0 p-0 max-[900px]:col-span-full">
    {dispatcher && ["waiting", "assigned", "returned"].includes(job.state) && available.length > 0 &&
      <form className="flex flex-wrap items-end gap-2" onSubmit={e => {
        e.preventDefault()
        void save({ ...base, action: "assign", courierId: Number(selected) })
      }}>
        <ChoiceGroup className="basis-full" label="Escolher motoboy" value={selected} change={setSelected} maxButtons={6}
          placeholder="Escolher motoboy" options={available.map(c => [String(c.id), c.name] as const)} />
        <Button type="submit" className="ml-auto max-[560px]:basis-full" disabled={!available.some(c => c.id === Number(selected))}>{job.state === "assigned" ? "Reatribuir" : "Atribuir"}</Button>
      </form>}
    {dispatcher && job.state === "assigned" && job.collection === "cash" && packed &&
      <Field label="Troco levado (R$)" value={float} onChange={e => setFloat(e.target.value)} input={{ inputMode: "decimal", maxLength: 15 }}
        error={floatInvalid} hint={floatInvalid && "Use reais e até duas casas decimais."} />}
    {dispatcher && job.state === "assigned" && <Button variant="contained" color="primary" disabled={!packed || (prepaid && !order.paid) || floatInvalid}
      onClick={() => void save({ ...base, action: "depart", ...job.collection === "cash" ? { changeFloat: float } : {} })}>
      {!packed ? "Aguarda preparo" : prepaid && !order.paid ? "Aguarda pagamento" : "Registrar saída"}
    </Button>}
    {dispatcher && job.state === "dispatched" && !mode && <>
      <Button variant="contained" color="primary" onClick={() => setMode("deliver")}>Registrar entrega</Button>
      <Button color="error" className="mt-4" onClick={() => setMode("fail")}>Tentativa falhou</Button>
    </>}
    {dispatcher && job.state === "failed" && !mode && <Button onClick={() => setMode("return")}>Registrar retorno</Button>}
    {mode && <form className="flex flex-wrap items-end gap-3 border-0 border-t-2 border-solid border-rule pt-3 [&_button]:flex-auto" onSubmit={e => {
      e.preventDefault()
      void save({ ...base, action: mode, tendered: amount, reason: mode === "deliver" ? undefined : reason })
    }}>
      {mode !== "deliver" ? <ReasonField label={"Motivo " + (mode === "fail" ? "da falha" : "do retorno")}
          reasons={mode === "fail" ? failReasons : returnReasons} value={reason} change={setReason} />
        : job.collection === "cash" ? <Field className="w-full" label="Dinheiro recebido (R$)" required value={amount} input={{ inputMode: "decimal" }}
          onChange={e => setAmount(e.target.value)} error={change < 0 || unusual} hint={change >= 0 ? "Troco " + money(change / 100) : "Confira o valor recebido."} />
        : <p className="w-full">{job.collection === "prepaid" ? "Confirmar entrega e finalizar pedido?" : "Confira o pagamento em " + methodName(job.collection) + " com o motoboy."}</p>}
      {mode === "deliver" && job.collection === "cash" && unusual && <label className="flex min-h-12 w-full cursor-pointer items-center gap-1 font-semibold text-danger">
        <Checkbox color="error" checked={checked === amount} onChange={e => setChecked(e.target.checked ? amount : "")} />
        Troco alto. Confirmo {money((cents(amount) ?? 0) / 100)} recebidos em dinheiro.
      </label>}
      <Button onClick={() => setMode(undefined)} type="button">Cancelar</Button>
      <Button type="submit" variant="contained" color="primary" disabled={mode === "deliver" ? job.collection === "cash" && (change < 0 || (unusual && checked !== amount)) : !reason.trim()}>
        {mode === "deliver" ? "Confirmar entrega" : mode === "fail" ? "Confirmar falha" : "Confirmar retorno"}
      </Button>
    </form>}
    {receive && !order.paid && (prepaid || job.state === "delivered") &&
      <Button onClick={() => receive(order.id)}>{prepaid ? here ? "Receber" : "Receber no caixa" : here ? "Acertar" : "Acertar no caixa"}</Button>}
    {canEditOrder(order, access) && <Button onClick={() => correct(order, "edit")}>Editar pedido</Button>}
    {mayRequestCancel(access) && canCancelOrder(order) && !mode &&
      <div className="mt-3 grid border-0 border-t border-dashed border-rule pt-4">
        <Button color="error" onClick={() => correct(order, "cancel")}>Cancelar pedido</Button>
      </div>}
    {error && <p role="alert" className="text-danger">{error}</p>}
  </fieldset>
}

function DeliveryRow({ clock, picked, toggle, ...props }: RowProps & { clock: number; picked?: boolean; toggle?: () => void }) {
  const { stationName } = useStations()
  const { methodName } = usePayments()
  const { order, couriers } = props
  const job = order.delivery
  const name = (id: number | null) => couriers.find(c => c.id === id)?.name
  const remaining = timeUntil(job.arrival, clock)
  const late = job.state !== "delivered" && remaining < 0
  const left = job.state === "dispatched" ? departedAt(job) : undefined
  const gone = left ? Math.max(0, -timeUntil(left, clock)) : 0
  const waiting = order.stationTasks.filter(t => t.status !== "ready").map(t => stationName(t.station))
  return <article className={`${row} grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(290px,.9fr)] [&_p]:mt-1`}>
    <div>
      <Typography variant="h2" className="mb-1 text-[1.18rem]">{orderTitle(order)}{!!order.revision && " · Revisado"}</Typography>
      <b className={late ? "text-danger" : ""}>Até {dateTime(job.arrival)}{late && " · " + -remaining + " min de atraso"}</b>
      <p>{job.address}</p>
      {job.draft?.label && <p>Entrada · {job.draft.label}</p>}
      {job.reference && <p>{job.reference}</p>}
      <p>{order.simulatedChat ? "Conversa simulada · " + job.phone : <a className="inline-flex min-h-12 items-center font-bold" href={"tel:" + job.phone.replace(/[^\d+]/g, "")}>{job.phone}</a>}</p>
      {job.localizer && <p>Localizador iFood · <b>{job.localizer}</b></p>}
      {toggle && <FilterButton className="mt-2 min-h-12" pressed={!!picked} onClick={toggle}>{picked ? "Selecionado" : "Selecionar"}</FilterButton>}
    </div>
    <div>
      <b>{states[job.state]}{job.courierId && " · " + name(job.courierId)}</b>
      {left && <p>{gone > 0 ? `Saiu (${gone}\u00a0min)` : "Saiu"}</p>}
      <p>{waiting.length ? "Aguarda " + waiting.join(", ") : "Pedido pronto"}</p>
      <p><strong>{money(order.total)}</strong> · {order.onlinePaid ? "Pago no iFood" : order.paid ? order.receipt || !order.courtesy ? "Pago" : "Cortesia" : order.status === "completed" ? order.receipt ? "Recebido " + money(order.receipt.remaining) : "Estornado"
        : order.receipt ? "Saldo antes da saída · " + money(amountDue(order))
        : job.collection === "prepaid" ? "Pagar antes da saída" : methodName(job.collection) + (job.state === "delivered" ? " · Acerto pendente" : " na entrega")}</p>
      {job.tendered !== null && <p>{job.state === "delivered" ? "Recebido" : "Receber"} {money(job.tendered)} · Troco {money(job.tendered - order.total)}</p>}
      {!!job.changeFloat && <p>Troco levado {money(job.changeFloat)}</p>}
      <details className="mt-2 [&_p]:text-[.92rem]"><summary className={summaryClass}>Histórico da entrega</summary>
        <p>{job.areaName && job.areaName + " · "}Taxa incluída · {money(job.fee)}{job.estimatedMinutes && " · " + job.estimatedMinutes + " min de trajeto"}</p>
        {job.events.map(event => <p key={event.id}>{dateTime(event.createdAt)} · {states[event.state]} · {name(event.courierId)} · {event.actor}
          {event.reason && <strong> · {event.reason}</strong>}</p>)}
      </details>
      <div className="mt-2"><ThermalPrint order={order} dispatch /></div>
    </div>
    {order.status !== "completed" && <DispatchControls key={job.version} {...props} />}
  </article>
}

export default function DeliveryBoard({ plan, newId, orders, couriers, access, areas, receive, here, correct, start = "Em aberto" }: Props) {
  const { online, clock } = useLive()
  const [search, setSearch] = useState("")
  const [tab, setTab] = useState<DeliveryTab>(start)
  const [filter, setFilter] = useState("")
  const jobs = orders.filter((order): order is Job => Boolean(order.delivery))
  const active = jobs.filter(o => o.status !== "completed")
  const visible = jobs.filter(o => (tab === "Concluídas" ? o.status === "completed"
    : tab === "Para acerto" ? o.status !== "completed" && o.delivery.state === "delivered"
    : o.status !== "completed") && (!filter || o.delivery.courierId === Number(filter))
    && normalize(["#" + o.number, o.customer, o.delivery.address, o.delivery.phone].join(" ")).includes(normalize(search)))
  if (tab !== "Concluídas") visible.sort(byNextStep)
  const settle = active.filter(o => o.delivery.state === "delivered").length
  const counts: Record<string, number | undefined> = { "Em aberto": active.length, "Para acerto": settle }
  const dispatcher = access["delivery.dispatch"]
  const [picked, setPicked] = useState<string[]>([])
  const [target, setTarget] = useState("")
  const batch = useDispatch()
  const selectable = (o: Job) => dispatcher && o.status !== "completed" && ["waiting", "assigned", "returned"].includes(o.delivery.state)
  const chosen = active.filter(o => picked.includes(o.id) && selectable(o))
  const leaving = new Map<number, Job[]>()
  for (const o of active) if (nextStep(o) === 1 && o.delivery.courierId) leaving.set(o.delivery.courierId, [...leaving.get(o.delivery.courierId) ?? [], o])
  const send = async (command: DeliveryCommand) => { if (await batch.save(command)) { setPicked([]); setTarget("") } }
  const shown = couriers.filter(c => (c.active && !c.archived) || active.some(o => o.delivery.courierId === c.id) || String(c.id) === filter)
  const isLate = (o: Job) => o.delivery.state !== "delivered" && timeUntil(o.delivery.arrival, clock) < 0
  const late = active.filter(isLate)
  const pinned = active.filter(o => o.delivery.state !== "delivered" && typeof o.delivery.latitude === "number" && typeof o.delivery.longitude === "number")
  return <>
    <PageHeading title="Entregas" help={<HelpButton place={"delivery/" + tab} />}>
      <b className={late.length ? "text-danger" : ""}>{active.length} em aberto · {late.length} fora do prazo</b>
    </PageHeading>
    {tab !== "Motoboys" && tab !== "Áreas" && tab !== "Mapa" && <SearchField className={searchClass} label="Buscar entrega" placeholder="Pedido, cliente, endereço ou telefone" value={search} update={setSearch} />}
    <FilterGroup className="clear-both mb-5 max-[560px]:grid max-[560px]:grid-cols-2">
      {(["Em aberto", "Para acerto", "Concluídas", "Motoboys"] as const).map(label =>
        <FilterButton key={label} className="min-h-[52px]" pressed={tab === label} count={counts[label]} onClick={() => setTab(label)}>{label}</FilterButton>)}
      <FilterButton className="min-h-[52px]" pressed={tab === "Mapa"} onClick={() => setTab("Mapa")}>Mapa</FilterButton>
      {areas && <FilterButton className="min-h-[52px]" pressed={tab === "Áreas"} onClick={() => setTab("Áreas")}>Áreas</FilterButton>}
    </FilterGroup>
    {tab !== "Motoboys" && tab !== "Áreas" && tab !== "Mapa" && shown.length > 0 && <ChoiceGroup className="mb-5 max-w-[960px]" label="Motoboy" value={filter} change={setFilter} maxButtons={6}
      options={[["", "Todos"], ...shown.map(c => [String(c.id), c.name] as const)]} />}
    {tab === "Mapa" ? <section aria-label="Mapa das entregas em aberto" className="grid max-w-[960px] gap-3">
      <LocalMap mode="overview" areas={plan.areas} points={[]} mark={() => {}} stops={pinned.map(o => ({
        id: o.id, point: { lat: o.delivery.latitude!, lng: o.delivery.longitude! }, late: isLate(o),
        label: "#" + o.number + " · " + states[o.delivery.state] + (o.delivery.courierId ? " · " + (couriers.find(c => c.id === o.delivery.courierId)?.name ?? "") : ""),
        pick: () => { setSearch("#" + o.number); setFilter(""); setTab("Em aberto") },
      }))} />
      <b>{pinned.length} no mapa{active.length > pinned.length && " · " + (active.length - pinned.length) + " sem ponto"}</b>
    </section> : tab === "Áreas" && areas ? <AreaManager plan={plan} newId={newId} online={online} /> : tab === "Motoboys" ? <Roster couriers={couriers} online={online} access={access} jobs={jobs} receive={receive} here={here} /> : <>
      {(filter || search) && <div className="mb-3 flex items-center justify-between gap-3">
        <span role="status">{visible.length} {visible.length === 1 ? "entrega" : "entregas"}</span>
        <Button onClick={() => { setSearch(""); setFilter("") }}>Limpar filtros</Button>
      </div>}
      {tab === "Em aberto" && !couriers.some(c => c.active) && <Notice severity="warning">Nenhum motoboy disponível. Confira a aba Motoboys.</Notice>}
      {tab === "Em aberto" && dispatcher && [...leaving].filter(([, list]) => list.length > 1).map(([courierId, list]) =>
        <GroupDeparture key={courierId} name={couriers.find(c => c.id === courierId)?.name} orders={list} disabled={!online || batch.busy} send={command => void send(command)} />)}
      {batch.error && <Notice severity="error">{batch.error}</Notice>}
      {visible.map(order => <DeliveryRow key={order.id} order={order} couriers={couriers} clock={clock} online={online} receive={receive} here={here} correct={correct} access={access}
        picked={picked.includes(order.id)} toggle={selectable(order) ? () => setPicked(list => list.includes(order.id) ? list.filter(id => id !== order.id) : [...list, order.id]) : undefined} />)}
      {chosen.length > 0 && <form aria-label="Pedidos selecionados" className="sticky bottom-0 z-10 grid gap-3 border-0 border-t-2 border-solid border-rule bg-white p-3 shadow-lg" onSubmit={e => {
        e.preventDefault()
        void send({ action: "batch", step: "assign", courierId: Number(target), orders: chosen.map(o => ({ orderId: o.id, version: o.delivery.version })) })
      }}>
        <b>{chosen.length} {chosen.length === 1 ? "pedido selecionado" : "pedidos selecionados"}</b>
        <ChoiceGroup label="Atribuir a" value={target} change={setTarget} maxButtons={6} placeholder="Escolher motoboy"
          options={couriers.filter(c => c.active && !c.archived).map(c => [String(c.id), c.name] as const)} />
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={() => setPicked([])}>Limpar seleção</Button>
          <Button type="submit" variant="contained" color="primary" className="flex-auto" disabled={!online || batch.busy || !target}>Atribuir {chosen.length}</Button>
        </div>
      </form>}
      {!visible.length && <Empty>Nenhuma entrega nesta lista.</Empty>}
    </>}
  </>
}
