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
import { Fragment, useEffect, useEffectEvent, useRef, useState } from "react"
import { holdUp, readySince, readyWait } from "./kitchenFlow"
import { amountDue, cents, unusualChange } from "./cash"
import { usePayments } from "./usePayments"
import { courierLogins, deliveryCommand } from "./api"
import ReadyButton from "./ReadyButton"
import SlipAlerts from "./SlipAlerts"
import { cookingOnPaper } from "./orderQueue"
import { byNextStep, canAssign, courierLoad, courierSettlement, departedAt, stageOf, stages, states, type Courier, type Delivery, type DeliveryCommand } from "./delivery"
import type { RestaurantOrder } from "./domain"
import { orderTitle } from "./orderDetails"
import { duration, lateLabel, money, timeUntil, urgencyLevel } from "./ticketLabels"
import { useStations } from "./useStations"
import Button from "@mui/material/Button"
import Checkbox from "@mui/material/Checkbox"
import Typography from "@mui/material/Typography"
import { ChoiceGroup, Empty, Field, FilterButton, FilterGroup, PageHeading, Loading } from "./ui"
import { Notice } from "./Shell"
import { summaryClass } from "./styles"
import { CashNotes } from "./CashInput"
import ReasonField, { failReasons, returnReasons } from "./ReasonField"

const row = "grid items-start gap-[18px] border-0 border-t border-solid border-rule bg-white p-5 [overflow-wrap:anywhere] max-[900px]:grid-cols-2 max-[900px]:p-3.5 max-[560px]:grid-cols-1 max-[560px]:gap-3"
const searchClass = "clear-both my-4 max-w-[540px]"
const list = "overflow-hidden rounded-md border border-solid border-rule bg-white"
/** The form or the other actions of one order, below its line. */
const under = "mt-2.5 flex flex-wrap gap-2 border-0 border-t border-dashed border-rule pt-2.5"
/** Keeps a group's label for screen readers where the buttons speak for themselves. */
const hiddenLabel = "[&>label]:sr-only [&>span]:sr-only"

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
  /** The order another screen asked for; `leave` forgets it, so the next visit shows every delivery. */
  find?: string
  leave?: () => void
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
    {free && !names.length && <p role="status">Nenhuma conta de entregador livre. Crie em Gestão → Equipe.</p>}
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
    <Typography variant="h2">Entregadores</Typography>
    {manage && <form className="my-4 flex flex-wrap items-end gap-2" onSubmit={async e => {
      e.preventDefault()
      if (await save({ action: "add", name })) { setName(""); setQuery("") }
    }}>
      <Field className="min-w-0 flex-1 max-[560px]:basis-full" label="Nome do entregador" value={name} onChange={e => setName(e.target.value)} required input={{ maxLength: 60 }} />
      <Button type="submit" variant="contained" color="primary" className="max-[560px]:w-full" disabled={!online || busy || !name.trim()}>Cadastrar entregador</Button>
    </form>}
    {error && <Notice severity="error">{error}</Notice>}
    {!current.length && <p>Nenhum entregador cadastrado.</p>}
    {(current.length > 4 || query) && <SearchField className={searchClass} label="Buscar entregador" value={query} update={setQuery} />}
    {query && !visible.length && <p role="status">Nenhum entregador encontrado.</p>}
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

const invalidFloat = (value: string) => !!value && cents(value) === null

/** One courier leaving with several packed orders. Each cash order records the change typed on its own row. */
function GroupDeparture({ name, orders, float, disabled, send }: { name: string; orders: Job[]; float: (order: Job) => string; disabled: boolean; send: (command: DeliveryCommand) => void }) {
  const cash = orders.filter(o => o.delivery.collection === "cash")
  const total = cash.reduce((sum, o) => sum + (cents(float(o)) ?? 0), 0)
  return <div role="group" aria-label={"Saída de " + name} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-0 border-t border-solid border-rule bg-kitchen px-3 py-2 first:border-t-0">
    <b>{name} · {orders.length} pedidos{total > 0 && " · Troco " + money(total / 100)}</b>
    <Button variant="contained" color="primary" disabled={disabled || cash.some(o => invalidFloat(float(o)))}
      onClick={() => send({ action: "batch", step: "depart", orders: orders.map(o => ({ orderId: o.id, version: o.delivery.version,
        ...o.delivery.collection === "cash" ? { changeFloat: float(o) } : {} })) })}>Registrar saída de todos</Button>
  </div>
}

/** The orders never left: they go back to Prontos para sair with the same courier. */
const undoDeparture = (orders: Job[]): DeliveryCommand => ({ action: "batch", step: "undo", orders: orders.map(o => ({ orderId: o.id, version: o.delivery.version })) })
const undone = (orders: Job[]) => (orders.length === 1 ? `Saída de #${orders[0].number} desfeita` : orders.length + " saídas desfeitas")
  + (orders.some(o => o.marketplace) ? ". O iFood pode já ter avisado o cliente." : "")

/** What the message above the list offers to undo: a departure, or a choice of courier, which goes back to `from`. */
type Undo = { ids: string[]; chosen?: { to: number; from: number | null } }
const unassign = (orders: Job[]): DeliveryCommand => ({ action: "batch", step: "unassign", orders: orders.map(o => ({ orderId: o.id, version: o.delivery.version })) })
const taken = (orders: Job[]) => orders.length === 1 ? `#${orders[0].number} sem entregador` : orders.length + " pedidos sem entregador"

type RowProps = Pick<Props, "couriers" | "receive" | "here" | "access" | "correct"> & {
  order: Job; online: boolean; clock: number; loads: (id: number) => string
  /** Troco levado, kept by the list so that leaving alone or with the group uses the same value. */
  float: string; setFloat: (value: string) => void
  picked: boolean; toggle?: () => void
  done: (message: string, undo?: Undo) => void
  /** Claims a tap on a courier. False right after another one: the next order may have moved under a second tap. */
  claim: () => boolean
}

function clockTime(value: string, now: number) {
  const date = new Date(value)
  return date.toDateString() === new Date(now).toDateString() ? date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : dateTime(value)
}

function Deadline({ order, clock }: { order: Job; clock: number }) {
  const { state, arrival } = order.delivery
  const over = state === "delivered" || order.status === "completed"
  const remaining = timeUntil(arrival, clock)
  const level = over ? null : urgencyLevel(remaining), late = remaining < 0
  return <div className={"w-[88px] flex-none rounded-md px-1 py-1.5 text-center leading-tight " + (!level ? "bg-chip" : late ? "bg-danger text-white" : "bg-[#fbe3c4] text-[#6e3505]")}>
    <b className="block text-[1.12rem]">{over ? "Entregue" : remaining ? duration(Math.abs(remaining)) : "Agora"}</b>
    <span className="block text-[.875rem]">{level && late ? "de atraso" : "até " + clockTime(arrival, clock)}</span>
  </div>
}

function DeliveryRow({ order, couriers, online, clock, loads, float, setFloat, picked, toggle, done, claim, receive, here, access, correct }: RowProps) {
  const { stationName } = useStations()
  const { paper } = useLive()
  const { methodName } = usePayments()
  const { busy, error, save } = useDispatch()
  const dispatcher = access["delivery.dispatch"]
  const job = order.delivery
  const [open, setOpen] = useState(false)
  const [choosing, setChoosing] = useState(false)
  const [selected, setSelected] = useState("")
  const [mode, setMode] = useState<"fail" | "deliver" | "return">()
  const [reason, setReason] = useState("")
  const [amount, setAmount] = useState(job.tendered?.toFixed(2).replace(".", ",") ?? "")
  // The amount whose large change was confirmed: typing another one asks again.
  const [checked, setChecked] = useState("")
  const name = (id: number | null) => couriers.find(c => c.id === id)?.name ?? ""
  const off = !online || busy
  const closed = order.status === "completed"
  const step = stageOf(order)
  const cash = job.collection === "cash", prepaid = job.collection === "prepaid"
  const change = (cents(amount) ?? -1) - Math.round(order.total * 100)
  const unusual = unusualChange(0, change)
  const floatInvalid = invalidFloat(float)
  const base = { orderId: order.id, version: job.version }
  const available = couriers.filter(c => c.active && !c.archived && (job.state !== "assigned" || job.courierId !== c.id))
  const assignable = !closed && dispatcher && canAssign(job.state) && available.length > 0
  // Orders with nobody show the couriers at once; the others on request.
  const choice = assignable && (choosing || step === "assign")
  const run = async (command: DeliveryCommand, message: string, undo?: Undo) => { if (await save(command)) done(message, undo) }
  const assign = (id: number) => {
    if (!id || !claim()) return
    void run({ ...base, action: "assign", courierId: id }, `#${order.number} atribuído a ${name(id)}`,
      { ids: [order.id], chosen: { to: id, from: job.state === "assigned" ? job.courierId : null } })
  }
  const start = (next: typeof mode) => { setMode(next); setOpen(false) }

  const left = job.state === "dispatched" ? departedAt(job) : undefined
  const gone = left ? Math.max(0, -timeUntil(left, clock)) : 0
  const cooking = cookingOnPaper(order, paper)
  // On paper the departure itself says that the food was ready.
  const leaves = step === "leave" || (cooking && step === "kitchen" && job.state === "assigned" && !(prepaid && !order.paid))
  const wait = readyWait(order, clock)
  const situation = [
    closed ? states[job.state] : step === "kitchen" ? cooking ? "Na cozinha" : holdUp(order, clock, stationName) || (order.heldUntil ? "Agendado" : "Aguarda preparo") : "",
    // The title of its group already says what it waits for.
    !closed && wait && readySince(wait.minutes),
    job.state === "returned" && !closed && states.returned,
    name(job.courierId),
    left && !closed && (gone > 0 ? `saiu há ${gone}\u00a0min` : "saiu agora"),
  ].filter(Boolean).join(" · ")
  const payment = order.onlinePaid ? "Pago no iFood" : order.paid ? order.receipt || !order.courtesy ? "Pago" : "Cortesia"
    : closed ? order.receipt ? "Recebido " + money(order.receipt.remaining) : "Estornado"
    : order.receipt ? "Saldo antes da saída · " + money(amountDue(order))
    : prepaid ? "Pagar antes da saída" : methodName(job.collection) + (job.state === "delivered" ? " · Acerto pendente" : "")

  return <article className="border-0 border-t border-solid border-rule px-3 py-2.5 [overflow-wrap:anywhere] first:border-t-0">
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      {toggle && <label className="-ml-1.5 grid size-12 flex-none cursor-pointer place-items-center">
        <Checkbox checked={picked} onChange={toggle} slotProps={{ input: { "aria-label": "Selecionar #" + order.number } }} />
      </label>}
      <Deadline order={order} clock={clock} />
      <div className="min-w-0 flex-[1_1_140px]">
        <Typography variant="h2" component="h3" className="my-0! text-[1.06rem]">{orderTitle(order)}{!!order.revision && " · Revisado"}</Typography>
        <div>{job.address}</div>
        {job.draft?.label && <div>Entrada · {job.draft.label}</div>}
        {(job.reference || job.areaName) && <div className="text-muted">{[job.reference, job.areaName].filter(Boolean).join(" · ")}</div>}
      </div>
      <div className="min-w-0 flex-[1_1_190px]">
        <b className={wait?.cold && !closed ? "text-warning" : ""}>{situation}</b>
        <div><strong>{money(order.total)}</strong> · {payment}</div>
        {job.tendered !== null && (job.state === "delivered" ? <div>Recebido {money(job.tendered)} · Troco {money(job.tendered - order.total)}</div>
          : job.tendered > order.total && <div>Paga com {money(job.tendered)} · Troco {money(job.tendered - order.total)}</div>)}
        {!!job.changeFloat && <div>Troco levado {money(job.changeFloat)}</div>}
      </div>
      <div className="flex min-w-0 flex-[2_1_500px] flex-wrap items-end justify-end gap-2">
        {choice && available.length <= 6 && <div role="group" aria-label="Escolher entregador" className="flex flex-[1_1_280px] flex-wrap gap-2">
          {available.map(c => <Button key={c.id} className="min-h-12 flex-[1_1_96px] flex-col gap-0 px-3 leading-tight [overflow-wrap:break-word]" disabled={off} onClick={() => assign(c.id)}>
            <span>{c.name}</span><small className="font-normal text-inherit!">{loads(c.id)}</small></Button>)}
        </div>}
        {/* A long list is a select, which changes with every arrow key, so it keeps its own button. */}
        {choice && available.length > 6 && <form className="contents" onSubmit={e => { e.preventDefault(); assign(Number(selected)) }}>
          <ChoiceGroup className={`flex-[1_1_280px] ${hiddenLabel}`} label="Escolher entregador" value={selected} change={setSelected} maxButtons={6} disabled={off}
            placeholder="Escolher entregador" options={available.map(c => [String(c.id), c.name, { detail: loads(c.id) }] as const)} />
          <Button type="submit" disabled={off || !available.some(c => c.id === Number(selected))}>{job.state === "assigned" ? "Reatribuir" : "Atribuir"}</Button>
        </form>}
        {!choice && assignable && step === "kitchen" && job.state !== "assigned" && <Button disabled={off} onClick={() => setChoosing(true)}>Escolher entregador</Button>}
        {cooking && !choice && <ReadyButton order={order} online={!off} access={access} quiet={leaves} />}
        {!choice && dispatcher && leaves && <>
          {cash && <Field className="w-[118px] flex-none [&>label]:text-[.875rem] [&>label]:font-normal" label="Troco levado (R$)" value={float} disabled={off} onChange={e => setFloat(e.target.value)}
            input={{ inputMode: "decimal", maxLength: 15 }} error={floatInvalid} hint={floatInvalid && "Confira o valor."} />}
          <Button variant="contained" color="primary" disabled={off || (cash && floatInvalid)}
            onClick={() => void run({ ...base, action: "depart", ...cash ? { changeFloat: float } : {} }, `Saída de #${order.number} registrada`, { ids: [order.id] })}>Registrar saída</Button>
        </>}
        {dispatcher && !closed && job.state === "dispatched" && !mode && <>
          <Button color="error" className="mr-4" disabled={off} onClick={() => start("fail")}>Falhou</Button>
          <Button variant="contained" color="primary" disabled={off} onClick={() => start("deliver")}>Registrar entrega</Button>
        </>}
        {dispatcher && !closed && job.state === "failed" && !mode && <Button variant="contained" color="primary" disabled={off} onClick={() => start("return")}>Registrar retorno</Button>}
        {receive && !closed && !order.paid && (prepaid || job.state === "delivered") &&
          <Button disabled={off} onClick={() => receive(order.id)}>{prepaid ? here ? "Receber" : "Receber no caixa" : here ? "Acertar" : "Acertar no caixa"}</Button>}
        <Button aria-expanded={open} aria-label={"Mais ações de #" + order.number} onClick={() => { setOpen(!open); setMode(undefined); setChoosing(false) }}>Mais</Button>
      </div>
    </div>
    {mode && <form className={`${under} items-end [&_button]:flex-auto`} onSubmit={e => {
      e.preventDefault()
      void run({ ...base, action: mode, tendered: amount, reason: mode === "deliver" ? undefined : reason },
        mode === "deliver" ? `#${order.number} entregue` : mode === "fail" ? `Falha de #${order.number} registrada` : `Retorno de #${order.number} registrado`)
    }}>
      {mode !== "deliver" ? <ReasonField label={"Motivo " + (mode === "fail" ? "da falha" : "do retorno")}
          reasons={mode === "fail" ? failReasons : returnReasons} value={reason} change={setReason} />
        : cash ? <div className="grid w-full gap-2.5"><Field label="Dinheiro recebido (R$)" required value={amount} input={{ inputMode: "decimal" }}
          onChange={e => setAmount(e.target.value)} error={change < 0 || unusual} hint={change >= 0 ? "Troco " + money(change / 100) : "Confira o valor recebido."} />
          <CashNotes label="Preencher dinheiro recebido" due={Math.round(order.total * 100)} value={amount} set={setAmount} /></div>
        : <p className="w-full">{prepaid ? "Confirmar entrega e finalizar pedido?" : "Confira o pagamento em " + methodName(job.collection) + " com o entregador."}</p>}
      {mode === "deliver" && cash && unusual && <label className="flex min-h-12 w-full cursor-pointer items-center gap-1 font-semibold text-danger">
        <Checkbox color="error" checked={checked === amount} onChange={e => setChecked(e.target.checked ? amount : "")} />
        Troco alto. Confirmo {money((cents(amount) ?? 0) / 100)} recebidos em dinheiro.
      </label>}
      <Button onClick={() => setMode(undefined)} type="button">Cancelar</Button>
      <Button type="submit" variant="contained" color="primary" disabled={off || (mode === "deliver" ? cash && (change < 0 || (unusual && checked !== amount)) : !reason.trim())}>
        {mode === "deliver" ? "Confirmar entrega" : mode === "fail" ? "Confirmar falha" : "Confirmar retorno"}
      </Button>
    </form>}
    {open && <div className={`${under} items-center`}>
      {order.simulatedChat ? <span className="mr-2">Conversa simulada · {job.phone}</span>
        : <a className="mr-2 inline-flex min-h-12 items-center font-bold" href={"tel:" + job.phone.replace(/[^\d+]/g, "")}>{job.phone}</a>}
      {canEditOrder(order, access) && <Button disabled={off} onClick={() => correct(order, "edit")}>Editar pedido</Button>}
      <ThermalPrint order={order} dispatch />
      {assignable && !choice && job.state === "assigned" && <Button disabled={off} onClick={() => { setChoosing(true); setOpen(false) }}>Reatribuir</Button>}
      {dispatcher && !closed && job.state === "assigned" && <Button disabled={off} onClick={() => void run(unassign([order]), taken([order]))}>Tirar entregador</Button>}
      {dispatcher && !closed && job.state === "dispatched" && <Button disabled={off} onClick={() => void run(undoDeparture([order]), undone([order]))}>Desfazer saída</Button>}
      {mayRequestCancel(access) && canCancelOrder(order) &&
        <Button color="error" className="ml-auto max-[560px]:mt-6 max-[560px]:basis-full" disabled={off} onClick={() => correct(order, "cancel")}>Cancelar pedido</Button>}
      <div className="basis-full">
        <b>Histórico da entrega</b>
        {job.localizer && <p>Localizador iFood · <b>{job.localizer}</b></p>}
        <p>Prazo · {dateTime(job.arrival)}</p>
        <p>{job.areaName && job.areaName + " · "}Taxa incluída · {money(job.fee)}{job.estimatedMinutes && " · " + job.estimatedMinutes + " min de trajeto"}</p>
        {job.events.map(event => <p key={event.id}>{[dateTime(event.createdAt), states[event.state], name(event.courierId), event.actor].filter(Boolean).join(" · ")}
          {event.reason && <strong> · {event.reason}</strong>}</p>)}
      </div>
    </div>}
    {error && <p role="alert" className="mt-2 text-danger">{error}</p>}
  </article>
}

export default function DeliveryBoard({ plan, newId, orders, couriers, access, areas, receive, here, correct, start = "Em aberto", find = "", leave }: Props) {
  const { online, clock } = useLive()
  const [search, setSearch] = useState(find)
  const gone = useEffectEvent(() => leave?.())
  useEffect(() => () => gone(), [])
  const [tab, setTab] = useState<DeliveryTab>(start)
  const [filter, setFilter] = useState("")
  const [lateOnly, setLateOnly] = useState(false)
  const [message, setMessage] = useState("")
  const [last, setLast] = useState<Undo>()
  // Counted from the tap and again from the answer, when the list moves.
  const chosenAt = useRef(-Infinity)
  const claim = () => {
    if (performance.now() - chosenAt.current <= 600) return false
    chosenAt.current = performance.now()
    return true
  }
  const status = useRef<HTMLParagraphElement>(null)
  const jobs = orders.filter((order): order is Job => Boolean(order.delivery))
  const active = jobs.filter(o => o.status !== "completed")
  const isLate = (o: Job) => o.delivery.state !== "delivered" && timeUntil(o.delivery.arrival, clock) < 0
  const late = active.filter(isLate)
  const onlyLate = lateOnly && tab === "Em aberto"
  const visible = jobs.filter(o => (tab === "Concluídas" ? o.status === "completed"
    : tab === "Para acerto" ? o.status !== "completed" && o.delivery.state === "delivered"
    : o.status !== "completed") && (!onlyLate || isLate(o)) && (!filter || o.delivery.courierId === Number(filter))
    && normalize(["#" + o.number, o.customer, o.delivery.address, o.delivery.phone].join(" ")).includes(normalize(search)))
  if (tab !== "Concluídas") visible.sort(byNextStep)
  const settle = active.filter(o => o.delivery.state === "delivered").length
  const counts: Record<string, number | undefined> = { "Em aberto": active.length, "Para acerto": settle }
  const dispatcher = access["delivery.dispatch"]
  const [picked, setPicked] = useState<string[]>([])
  const [target, setTarget] = useState("")
  // Selections and cash amounts belong to the delivery version the dispatcher saw.
  const [floats, setFloats] = useState<Record<string, string>>({})
  const jobKey = (o: Job) => o.id + ":" + o.delivery.version
  const float = (o: Job) => floats[jobKey(o)] ?? owedChange(o)
  const batch = useDispatch()
  const selectable = (o: Job) => dispatcher && o.status !== "completed" && canAssign(o.delivery.state)
  const chosen = active.filter(o => picked.includes(jobKey(o)) && selectable(o))
  const hidden = chosen.filter(o => !visible.includes(o))
  const available = couriers.filter(c => c.active && !c.archived)
  const canSubmit = online && !batch.busy && !hidden.length && available.some(c => c.id === Number(target))
  const clearSelection = () => { setPicked([]); setTarget("") }
  const clearFilters = () => { setSearch(""); setFilter(""); setLateOnly(false) }
  const toggle = (order: Job) => {
    const key = jobKey(order)
    if (!chosen.length || (chosen.length === 1 && picked.includes(key))) setTarget("")
    setPicked(list => list.includes(key) ? list.filter(id => id !== key) : [...list, key])
  }
  const courierName = (id: number | null) => couriers.find(c => c.id === id)?.name ?? ""
  const loads = (id: number) => courierLoad(active, id)
  // The order moves to another group, so the keyboard goes to the message above the list.
  const done = (text: string, undo?: Undo) => {
    if (undo?.chosen) chosenAt.current = performance.now()
    setMessage(text); setLast(undo); status.current?.focus({ preventScroll: true })
  }
  const send = async (command: DeliveryCommand, text: string, undo?: Undo) => { if (await batch.save(command)) { clearSelection(); done(text, undo) } }
  // Offered while every order is still as that step left it.
  const left = active.filter(o => last?.ids.includes(o.id) && (last.chosen ? o.delivery.state === "assigned" && o.delivery.courierId === last.chosen.to : o.delivery.state === "dispatched"))
  function undo() {
    if (!last?.chosen) return void send(undoDeparture(left), undone(left))
    const { from } = last.chosen
    if (from === null) return void send(unassign(left), taken(left))
    void send({ action: "batch", step: "assign", courierId: from, orders: left.map(o => ({ orderId: o.id, version: o.delivery.version })) }, `#${left[0].number} atribuído a ${courierName(from)}`)
  }
  const open = (next: DeliveryTab) => {
    if (next !== tab) clearSelection()
    setTab(next); setMessage(""); setLast(undefined); setLateOnly(false)
  }
  const shown = couriers.filter(c => (c.active && !c.archived) || active.some(o => o.delivery.courierId === c.id) || String(c.id) === filter)
  const pinned = active.filter(o => o.delivery.state !== "delivered" && typeof o.delivery.latitude === "number" && typeof o.delivery.longitude === "number")
  const listed = tab !== "Entregadores" && tab !== "Áreas" && tab !== "Mapa"
  const show = (order: Job) => <DeliveryRow key={jobKey(order)} order={order} couriers={couriers} clock={clock} online={online} receive={receive} here={here} correct={correct} access={access}
    loads={loads} float={float(order)} setFloat={value => setFloats(all => ({ ...all, [jobKey(order)]: value }))} done={done} claim={claim}
    picked={picked.includes(jobKey(order))} toggle={selectable(order) ? () => toggle(order) : undefined} />
  return <>
    <PageHeading title="Entregas" help={<HelpButton place={"delivery/" + tab} />} className="mb-3! [&>[data-title]]:mr-3">
      {listed && <SearchField className="max-w-[540px] flex-[1_1_16rem]" label="Buscar entrega" placeholder="Pedido, cliente, endereço ou telefone" value={search} update={setSearch} />}
      {(late.length > 0 || onlyLate) && <FilterButton tone="danger" className="ml-auto flex-none! text-danger" pressed={onlyLate}
        onClick={() => { open("Em aberto"); setLateOnly(!onlyLate) }}>{lateLabel(late.length)}</FilterButton>}
    </PageHeading>
    {listed && <SlipAlerts access={access} />}
    <div className="mb-2 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <FilterGroup label="Listas">
        {([...["Em aberto", "Para acerto", "Concluídas", "Entregadores", "Mapa"] as const, ...areas ? ["Áreas"] as const : []]).map(label =>
          <FilterButton key={label} pressed={tab === label} count={counts[label]} onClick={() => open(label)}>{label}</FilterButton>)}
      </FilterGroup>
      {listed && shown.length > 0 && <ChoiceGroup className={`min-w-48 max-[660px]:w-full min-[661px]:[&_button]:flex-none! ${hiddenLabel}`} label="Entregador" value={filter} change={setFilter} maxButtons={6}
        options={[["", "Todos"], ...shown.map(c => [String(c.id), c.name] as const)]} />}
    </div>
    {listed && <div className="flex min-h-12 flex-wrap items-center gap-x-4 gap-y-1">
      <p ref={status} role="status" tabIndex={-1} className="font-semibold text-ok">{message}</p>
      {dispatcher && !!last && left.length === last.ids.length &&
        <Button disabled={!online || batch.busy} onClick={undo}>Desfazer</Button>}
    </div>}
    {tab === "Mapa" ? <section aria-label="Mapa das entregas em aberto" className="grid max-w-[960px] gap-3">
      <LocalMap mode="overview" areas={plan.areas} points={[]} mark={() => {}} stops={pinned.map(o => ({
        id: o.id, point: { lat: o.delivery.latitude!, lng: o.delivery.longitude! }, late: isLate(o),
        label: "#" + o.number + " · " + states[o.delivery.state] + (o.delivery.courierId ? " · " + courierName(o.delivery.courierId) : ""),
        pick: () => { setSearch("#" + o.number); setFilter(""); open("Em aberto") },
      }))} />
      <b>{pinned.length} no mapa{active.length > pinned.length && " · " + (active.length - pinned.length) + " sem ponto"}</b>
    </section> : tab === "Áreas" && areas ? <AreaManager plan={plan} newId={newId} online={online} /> : tab === "Entregadores" ? <Roster couriers={couriers} online={online} access={access} jobs={jobs} receive={receive} here={here} /> : <>
      {(filter || search || onlyLate) && <div className="mb-1 flex items-center justify-between gap-3">
        <span>{visible.length} {visible.length === 1 ? "entrega" : "entregas"}</span>
        <Button onClick={clearFilters}>Limpar filtros</Button>
      </div>}
      {tab === "Em aberto" && !couriers.some(c => c.active) && <Notice severity="warning">Nenhum entregador disponível. Confira a aba Entregadores.</Notice>}
      {batch.error && <Notice severity="error">{batch.error}</Notice>}
      {tab === "Concluídas" ? visible.length > 0 && <div className={list}>{visible.map(show)}</div>
        : stages.map(([step, title]) => {
          const group = visible.filter(o => stageOf(o) === step)
          if (!group.length) return null
          return <section key={step} aria-label={title} className="mt-2">
            <Typography variant="h2" className="py-2 text-[1.12rem]">{title} <span className="text-muted">{group.length}</span></Typography>
            <div className={list}>
              {step !== "leave" ? group.map(show) : [...new Set(group.map(o => o.delivery.courierId))].map(id => {
                const own = group.filter(o => o.delivery.courierId === id)
                return <Fragment key={id}>
                  {dispatcher && own.length > 1 && <GroupDeparture name={courierName(id)} orders={own} float={float} disabled={!online || batch.busy}
                    send={command => void send(command, `${own.length} saídas registradas · ${courierName(id)}`, { ids: own.map(o => o.id) })} />}
                  {own.map(show)}
                </Fragment>
              })}
            </div>
          </section>
        })}
      {chosen.length > 0 && <form aria-label="Pedidos selecionados" className="sticky bottom-0 z-10 mt-4 grid max-h-[60dvh] gap-2 overflow-y-auto border-0 border-t-2 border-solid border-rule bg-white p-3 shadow-lg short:py-2" onSubmit={e => {
        e.preventDefault()
        if (!canSubmit) return
        void send({ action: "batch", step: "assign", courierId: Number(target), orders: chosen.map(o => ({ orderId: o.id, version: o.delivery.version })) },
          (chosen.length === 1 ? `#${chosen[0].number} atribuído a ` : chosen.length + " pedidos atribuídos a ") + courierName(Number(target)),
          // Orders taken from several couriers have no single way back.
          chosen.some(o => o.delivery.state === "assigned") ? undefined : { ids: chosen.map(o => o.id), chosen: { to: Number(target), from: null } })
      }}>
        <div className="flex flex-wrap items-center gap-2">
          <b>{chosen.length} {chosen.length === 1 ? "pedido selecionado" : "pedidos selecionados"}</b>
          {chosen.map(o => {
            const outside = hidden.includes(o)
            return <Button key={o.id} type="button" className="gap-2 px-2.5" color={outside ? "warning" : "inherit"}
              aria-label={`Remover #${o.number} da seleção${outside ? " (fora do filtro)" : ""}`} onClick={() => toggle(o)}>
              #{o.number}{outside && " · Fora do filtro"}<span aria-hidden="true" className="text-xl">×</span>
            </Button>
          })}
        </div>
        {hidden.length > 0 && <div className="flex flex-wrap items-center justify-between gap-2">
          <span role="status" className="flex-1 text-warning">Mostre ou remova os pedidos fora do filtro para atribuir.</span>
          <Button type="button" onClick={clearFilters}>Mostrar todos</Button>
        </div>}
        <ChoiceGroup label="Atribuir a" value={target} change={setTarget} maxButtons={6} placeholder="Escolher entregador"
          options={available.map(c => [String(c.id), c.name, { detail: loads(c.id) }] as const)} />
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={clearSelection}>Limpar seleção</Button>
          <Button type="submit" variant="contained" color="primary" className="flex-auto" disabled={!canSubmit}>Atribuir {chosen.length}</Button>
        </div>
      </form>}
      {!visible.length && <Empty>Nenhuma entrega nesta lista.</Empty>}
    </>}
  </>
}
