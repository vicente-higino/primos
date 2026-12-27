import { HelpButton } from "./help/Help"
import { awaitsCounterHandoff as finishable } from "./orderQueue"
import { useLive } from "./live"
import { Notice } from "./Shell"
import { serviceText } from "./whatsapp/model"
import ThermalPrint from "./ThermalPrint"
import SearchField from "./SearchField"
import type { Correct } from "./OrderCorrection"
import { canCancelOrder, canEditOrder, canRefundOrder, mayRequestCancel, mayRequestRefund } from "./review"
import { normalize } from "./search"
import { canCollect, courierSettlement, type Courier } from "./delivery"
import { FollowDialog, History, MoveDialog, Statement } from "./ShiftStatement"
import { useState, type FormEvent } from "react"
import { useHistoryState } from "./navigation"
import { ApiError } from "./api"
import CounterPayment, { type Submit } from "./CounterPayment"
import { chargeSummary, MachineCharging, MachineList, useMachineCharges, type Charge } from "./MachineCharging"
import type { MachineCharge } from "./machineCharge"
import CourtesyDialog from "./CourtesyDialog"
import { RepaymentButton, RepaymentDialog } from "./CreditPanel"
import { TerminalChoice, withTerminal } from "./PaymentFields"
import { usePayments } from "./usePayments"
import PendingPayment from "./PendingPayment"
import { sendCash, unresolved, usePendingCash } from "./pendingCash"
import { amountDue, cents, type CashCommand, type Drawer, type LeftCash } from "./cash"
import type { RestaurantOrder } from "./domain"
import { orderTitle } from "./orderDetails"
import { canOperateShift, canReceive, permissions, type Employee } from "./staff"
import { money, typeLabels } from "./ticketLabels"
import { TicketLine } from "./Ingredients"
import Button from "@mui/material/Button"
import Checkbox from "@mui/material/Checkbox"
import Typography from "@mui/material/Typography"
import { CloseButton, Field, Modal, PageHeading, Loading } from "./ui"
import type { Access } from "./permissions"
import { useStoreCall } from "./store/useStoreCall"
import type { CorrectionAction } from "./OrderCorrection"
import { cashLayout, ledgerLine, modalHeading, panel, stack } from "./styles"

function Amount({ label, value, update, autoFocus }: { label: string; value: string; update: (next: string) => void; autoFocus?: boolean }) {
  const invalid = !!value && cents(value) === null
  return <Field label={label} required placeholder="0,00" value={value} autoFocus={autoFocus} onChange={e => update(e.target.value)}
    input={{ inputMode: "decimal", maxLength: 15 }} error={invalid} hint={invalid && "Use reais e até duas casas decimais."} />
}

/** What a batch of deliveries should bring, per method agreed for the door. */
function plannedTotals(batch: RestaurantOrder[], methodName: (id: string) => string) {
  const sums = new Map<string, number>()
  for (const o of batch) sums.set(o.delivery!.collection, (sums.get(o.delivery!.collection) ?? 0) + Math.round(amountDue(o) * 100))
  return [...sums].map(([method, total]) => ({ method, total, name: methodName(method) }))
}

function Payment({ order, shiftId, submit, charge, retry, couriers, finishing, unpaid }: { charge: Charge; retry?: MachineCharge; couriers: Courier[]; order: RestaurantOrder; shiftId: number; submit: Submit; finishing?: boolean; unpaid: RestaurantOrder[] }) {
  const job = order.delivery
  if (job && job.collection !== "prepaid" && job.state === "delivered" && job.courierId)
    return <CourierPayment order={order} job={job} courierId={job.courierId} shiftId={shiftId} submit={submit} couriers={couriers} unpaid={unpaid} />
  return <CounterPayment order={order} shiftId={shiftId} submit={submit} charge={charge} retry={retry} finishing={finishing} />
}

function CourierPayment({ order, job, courierId, shiftId, submit, couriers, unpaid, choose }: {
  /** The delivery opened by itself. Without one, only the whole settlement shows, and each delivery opens its own. */
  order?: RestaurantOrder; job?: NonNullable<RestaurantOrder["delivery"]>; choose?: (id: string) => void; courierId: number; shiftId: number; submit: Submit; couriers: Courier[]; unpaid: RestaurantOrder[]
}) {
  const { config, methodName } = usePayments()
  const [other, setOther] = useState(false)
  const [terminals, setTerminals] = useState<Record<string, string>>({})
  const [confirmed, setConfirmed] = useState(false)
  const collection = job?.collection ?? ""
  // Parts already settled leave only the balance, and their change was given at the door.
  const due = order ? amountDue(order) : 0
  const tendered = order?.receipt ? null : job?.tendered ?? null
  const batch = courierSettlement(unpaid, courierId)
  const totals = plannedTotals(batch, methodName)
  const total = totals.reduce((sum, t) => sum + t.total, 0) / 100
  const floats = batch.reduce((sum, o) => sum + Math.round((o.delivery!.changeFloat ?? 0) * 100), 0)
  const cash = totals.find(t => t.method === "cash")?.total ?? 0
  const used = config.methods.filter(m => totals.some(t => t.method === m.id))
  const ready = (ids: string[]) => used.filter(m => ids.includes(m.id)).every(m => (!m.pickTerminal || withTerminal(m, terminals[m.id])) && (!m.confirm || confirmed))
  const own = used.find(m => m.id === collection)
  const machines = used.flatMap(m => { const id = withTerminal(m, terminals[m.id]); return id ? [[m.id, id]] : [] })
  const handed = (o: RestaurantOrder) => [
    o.receipt ? "Já recebido " + money(o.receipt.remaining) : o.delivery!.tendered != null && "Recebido " + money(o.delivery!.tendered) + " · Troco " + money(o.delivery!.tendered - o.total),
    !!o.delivery!.changeFloat && "Troco levado " + money(o.delivery!.changeFloat),
  ].filter(Boolean).join(" · ")
  if (other && order) return <div className="grid gap-4">
    <div className={ledgerLine}><span>Combinado para a entrega</span><b>{methodName(collection)}</b></div>
    <CounterPayment order={order} shiftId={shiftId} submit={submit} settling={{ courierId, planned: collection }} />
    <Button type="button" onClick={() => setOther(false)}>Voltar ao combinado</Button>
  </div>
  const several = batch.length > 1 || !order
  const single = order && <Button type="submit" variant={several ? "outlined" : "contained"} color="primary" disabled={!ready([collection])}>
    {several ? "Acertar só #" + order.number : "Confirmar acerto"} · {money(due)}</Button>
  return <form className={stack} onSubmit={e => {
    e.preventDefault()
    if (!order || !ready([collection])) return
    void submit({ action: "pay", revision: order.revision, orderId: order.id, method: collection, courierId, shiftId, expectedDueCents: Math.round(due * 100),
      terminalId: withTerminal(own, terminals[collection]), confirmed: own?.confirm ? confirmed : undefined, tendered: collection === "cash" ? (tendered ?? due).toFixed(2) : undefined },
      `#${order.number} · ${methodName(collection)} ${money(due)}`)
  }}>
    {order && <>
      <h3 className="m-0">Acerto · {couriers.find(c => c.id === courierId)?.name}</h3>
      <div className={ledgerLine}><b>{methodName(collection)}</b><strong>{money(due)}</strong></div>
    </>}
    {order?.receipt && <p>Já recebido {money(order.receipt.remaining)} de {money(order.total)}</p>}
    {order && tendered !== null && <p>Recebido {money(tendered)} · Troco {money(tendered - order.total)}</p>}
    {floats > 0 && <p>Devolver troco levado · <b>{money(floats / 100)}</b> (fora do total)</p>}
    {used.map(m => <TerminalChoice key={m.id} method={m} label={"Maquininha · " + m.name} value={terminals[m.id]} change={id => setTerminals({ ...terminals, [m.id]: id })} />)}
    {used.some(m => m.confirm) && <label className="flex min-h-12 cursor-pointer items-center gap-1 font-semibold">
      <Checkbox color="success" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />
      Conferi o valor em {used.filter(m => m.confirm).map(m => m.name).join(" e ")}
    </label>}
    {several ? <>
      <div className="grid gap-1 border-0 border-t border-solid border-rule pt-3" aria-label="Entregas para acerto">
        <b>{batch.length} {batch.length === 1 ? "entrega" : "entregas"} para acerto</b>
        {batch.map(o => {
          const row = <><span>#{o.number} · {methodName(o.delivery!.collection)}{o.customer && " · " + o.customer}{handed(o) && <small className="block font-normal text-muted">{handed(o)}</small>}</span>
            <span className="whitespace-nowrap">{money(amountDue(o))}</span></>
          return choose ? <Button key={o.id} type="button" className="flex min-h-14 items-center justify-between gap-3 text-left [overflow-wrap:anywhere]" onClick={() => choose(o.id)}>{row}</Button>
            : <div key={o.id} className={ledgerLine}>{row}</div>
        })}
        {totals.map(t => <div key={t.method} className={ledgerLine}><b>{t.name}</b><b>{money(t.total / 100)}</b></div>)}
        {cash + floats > 0 && <div className={ledgerLine}><b>Dinheiro a conferir com o entregador</b><strong>{money((cash + floats) / 100)}</strong></div>}
      </div>
      <Button type="button" variant="contained" color="primary" disabled={!ready(totals.map(t => t.method))} onClick={() => void submit({ action: "settle", shiftId, courierId, confirmed: confirmed || undefined,
        ...(machines.length ? { terminals: Object.fromEntries(machines) } : {}),
        orders: batch.map(o => ({ orderId: o.id, revision: o.revision ?? 0 })) }, `${batch.length} pedidos · ${money(total)}`)}>Acertar todas · {money(total)}</Button>
      {single}
    </> : single}
    {order && <Button type="button" onClick={() => setOther(true)}>Recebeu de outra forma{batch.length > 1 && " · #" + order.number}</Button>}
  </form>
}

/** Money this shift will not hold: deliveries still out, courier settlements and unpaid orders. */
function OpenPayments({ orders, pending }: { orders: RestaurantOrder[]; pending: Pending[] }) {
  const settling = new Set(pending.flatMap(p => p.batch.map(o => o.id)))
  const road = orders.filter(o => !o.paid && o.delivery && ["dispatched", "failed"].includes(o.delivery.state))
  const unpaid = orders.filter(o => !o.paid && !settling.has(o.id) && !road.includes(o))
  const sum = (list: RestaurantOrder[]) => money(list.reduce((total, o) => total + Math.round(amountDue(o) * 100), 0) / 100)
  const numbers = (list: RestaurantOrder[]) => list.slice(0, 8).map(o => "#" + o.number).join(", ") + (list.length > 8 ? ` e mais ${list.length - 8}` : "")
  if (!settling.size && !road.length && !unpaid.length) return null
  return <section aria-label="Pendências do turno" className="grid gap-1 border-0 border-s-4 border-solid border-warning bg-amber-50 p-3.5">
    <b>Fica para o próximo turno</b>
    {pending.map(p => <div key={p.courierId} className={ledgerLine}><span>Acerto · {p.name}<small className="block text-muted">{numbers(p.batch)}</small></span><b>{money(p.total / 100)}</b></div>)}
    {road.length > 0 && <div className={ledgerLine}><span>Em rota, a receber<small className="block text-muted">{numbers(road)}</small></span><b>{sum(road)}</b></div>}
    {unpaid.length > 0 && <div className={ledgerLine}><span>Pedidos a receber<small className="block text-muted">{numbers(unpaid)}</small></span><b>{sum(unpaid)}</b></div>}
  </section>
}

/**
 * The count is confirmed before the expected cash and the difference show, so it is never adjusted to match.
 * What is recorded elsewhere meanwhile keeps the typed amount, but asks for another look.
 */
function CloseShift({ drawer, submit, orders, pending }: { drawer: Drawer; submit: Submit; orders: RestaurantOrder[]; pending: Pending[] }) {
  const [counted, setCounted] = useState("")
  const [start] = useState(() => ({ receipts: new Set(drawer.receipts.map(r => r.id)), corrections: drawer.correctionCount }))
  const stamp = drawer.receipts.length + ":" + drawer.correctionCount
  // The drawer the amount was checked against. Any change after that asks for the check again.
  const [checked, setChecked] = useState("")
  const checking = checked === stamp
  const late = drawer.receipts.filter(r => !start.receipts.has(r.id))
  const corrected = drawer.correctionCount !== start.corrections
  const value = cents(counted)
  return <form className={stack} onSubmit={e => {
    e.preventDefault()
    if (!checking) { setChecked(stamp); return }
    void submit({ action: "close", counted, shiftId: drawer.id, paymentCount: drawer.receipts.length, correctionCount: drawer.correctionCount },
      "Dinheiro contado " + money((value ?? 0) / 100))
  }}>
    {(late.length > 0 || corrected) && <section role="alert" className="grid gap-1 border-0 border-s-4 border-solid border-warning bg-amber-50 p-3.5">
      <b>{late.length ? "Entrou recebimento durante a contagem" : "O caixa mudou durante a contagem"}</b>
      {late.map(r => <div key={r.id} className={ledgerLine}><span>{r.orderId ? "#" + r.number : "Fiado"} · {r.methodName}</span><b>{money(r.amount)}</b></div>)}
      {corrected && <span>Houve sangria, suprimento, estorno ou reembolso.</span>}
    </section>}
    <OpenPayments orders={orders} pending={pending} />
    {checking && value !== null ? <>
      <div role="status" className={`${ledgerLine} text-[1.25rem]`}><b>Dinheiro contado</b><strong>{money(value / 100)}</strong></div>
      <p>O fechamento não pode ser desfeito.</p>
      <Button key="edit" type="button" autoFocus onClick={() => setChecked("")}>Corrigir valor</Button>
      <Button key="confirm" type="submit" variant="contained" color="primary">Confirmar fechamento</Button>
    </> : <>
      <Amount label="Dinheiro contado (R$)" value={counted} update={setCounted} autoFocus={!!counted} />
      <Button key="check" type="submit" variant="contained" color="primary" disabled={value === null}>Conferir valor</Button>
    </>}
  </form>
}

/** Cash the last shift left, beside the opening count. Never filled in: whoever opens counts the drawer. */
function Left({ left, value }: { left: LeftCash; value: string }) {
  const units = cents(value), gap = units === null ? 0 : units - Math.round(left.amount * 100)
  return <div>
    <div className={ledgerLine}><span>Deixado no turno #{left.shiftId}<small className="block text-muted">{left.by} · {new Date(left.at).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}</small></span><b>{money(left.amount)}</b></div>
    {gap !== 0 && <div role="status" className={`${ledgerLine} text-danger`}><b>{gap < 0 ? "Falta" : "Sobra"}</b><b>{money(Math.abs(gap) / 100)}</b></div>}
  </div>
}

/** The order's items with choices and kitchen notes, scrolling when long. */
function Items({ order }: { order: RestaurantOrder }) {
  return <ul className="m-0 max-h-[30dvh] overflow-auto overscroll-contain border-0 border-y border-solid border-rule p-0 py-2">
    {order.lines.map(line => <TicketLine key={line.id} line={line} demo={order.id.startsWith("demo-")} />)}
  </ul>
}

/** Edit and cancel for one order; cancel is kept apart as a destructive action. */
type Pending = { courierId: number; name: string; batch: RestaurantOrder[]; total: number }

/** Delivered orders each courier still has to settle, largest first. */
function pendingSettlements(unpaid: RestaurantOrder[], couriers: Courier[]): Pending[] {
  const ids = new Set(unpaid.flatMap(o => o.delivery?.courierId ? [o.delivery.courierId] : []))
  return [...ids].map(courierId => {
    const batch = courierSettlement(unpaid, courierId)
    return { courierId, batch, name: couriers.find(c => c.id === courierId)?.name ?? "Entregador " + courierId,
      total: batch.reduce((sum, o) => sum + Math.round(amountDue(o) * 100), 0) }
  }).filter(p => p.batch.length).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, "pt-BR"))
}

function OrderActions({ order, access, open, courtesy, benefits, disabled = false }: {
  /** Coupons, points and discounts on an order nobody paid yet. */
  benefits?: () => void
  order: RestaurantOrder; access: Access; open: (action: CorrectionAction) => void; disabled?: boolean
  /** Opens Cortesia. Whoever lacks the permission asks someone else to approve there. */
  courtesy?: () => void
}) {
  const { config } = usePayments()
  const gift = courtesy && !order.onlinePaid && (order.courtesy ? true : config.courtesies && !order.paid)
    && (!order.delivery || ["waiting", "assigned", "returned"].includes(order.delivery.state))
  const edit = canEditOrder(order, access)
  const cancel = mayRequestCancel(access) && canCancelOrder(order)
  const offers = benefits && !order.receipt && !order.courtesy && !order.onlinePaid && !order.marketplace && (!order.delivery || ["waiting", "assigned", "returned"].includes(order.delivery.state))
  if (!edit && !cancel && !gift && !offers) return null
  return <div className="flex flex-wrap justify-between gap-3 border-0 border-t border-solid border-rule pt-3">
    {edit && <Button disabled={disabled} onClick={() => open("edit")}>Editar pedido</Button>}
    {offers && <Button disabled={disabled} onClick={benefits}>Benefícios</Button>}
    {gift && <Button disabled={disabled} onClick={courtesy}>{order.courtesy ? "Desfazer cortesia" : "Cortesia"}</Button>}
    {cancel && <Button color="error" className="ml-auto" disabled={disabled} onClick={() => open("cancel")}>Cancelar pedido</Button>}
  </div>
}

/** Tappable order list for Caixa. Tap again to clear the selection. Scrolls when long. */
function OrderList({ label, orders, selected, choose, detail, amount = o => o.total }: {
  label: string; orders: RestaurantOrder[]; selected?: string; choose: (id: string) => void
  detail?: (order: RestaurantOrder) => string; amount?: (order: RestaurantOrder) => number
}) {
  return <div className="grid gap-1.5">
    <p className="text-[.94rem] font-semibold">{label}</p>
    <div role="group" aria-label={label} className="grid max-h-[40dvh] auto-rows-max gap-1.5 overflow-auto overscroll-contain [&_.Mui-focusVisible]:outline-offset-[-3px]">
      {orders.map(order => <Button type="button" key={order.id} aria-pressed={order.id === selected}
        className="flex min-h-14 items-center justify-between gap-3 text-left [overflow-wrap:anywhere] aria-pressed:border-ok aria-pressed:bg-ok aria-pressed:text-white"
        onClick={() => choose(order.id === selected ? "" : order.id)}>
        <span>{orderTitle(order)}
          <small className="block font-normal opacity-80">{typeLabels[order.orderType]}{detail?.(order) && " · " + detail(order)}</small></span>
        <strong className="whitespace-nowrap">{money(amount(order))}</strong>
      </Button>)}
      {!orders.length && <p className="text-muted">Nenhum pedido encontrado.</p>}
    </div>
  </div>
}

const clockTime = (at: string) => new Date(at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
/** What to look for in the bank before saying that a Pix arrived. Not every bank shows the code. */
function PixCheck({ order, changed }: { order: RestaurantOrder; changed: (message: string) => void }) {
  const { clock } = useLive(), call = useStoreCall(), pix = order.pix!, place = order.delivery ? "entrega" : "retirada"
  return <section aria-label="Conferir o Pix" className="grid gap-1 border-0 border-s-4 border-solid border-warning bg-amber-50 p-3.5">
    <b>Procure no banco um Pix de {money(amountDue(order))}</b>
    <div className={ledgerLine}><span>Código do pedido</span><b>{pix.code}</b></div>
    {order.customer && <div className={ledgerLine}><span>Cliente</span><b>{order.customer}</b></div>}
    <div className={ledgerLine}><span>{pix.saidAt ? "Avisou que pagou" : Date.parse(pix.payBy) > clock ? "Pode pagar até" : "Prazo terminou"}</span><b>{clockTime(pix.saidAt ?? pix.payBy)}</b></div>
    <p>A cozinha começa quando você registrar.</p>
    {!order.receipt && <Button type="button" className="mt-2 justify-self-start" disabled={call.blocked} onClick={() => void call.send("charge-later", { orderId: order.id, revision: order.revision ?? 0 }, () => changed(`#${order.number} vai pagar na ${place}. A cozinha já recebeu ou recebe no horário marcado.`))}>Não pagou: cobrar na {place}</Button>}
    {call.error && <p role="alert" className="text-danger">{call.error}</p>}
  </section>
}

/** Only a settlement gets its guide: the everyday payment has the one of the screen. */
const SettleHelp = ({ order }: { order: RestaurantOrder }) => order.delivery?.courierId && order.delivery.collection !== "prepaid" ? <HelpButton guide="settle" className="ml-auto" /> : null

/** The order open for payment was paid, changed or canceled on another screen meanwhile. */
function Overtaken({ order }: { order?: RestaurantOrder }) {
  if (!order?.paid) return <p role="alert">Pedido cancelado ou alterado em outra tela. Confira antes de receber.</p>
  return <div role="alert" className="grid gap-1 border-0 border-s-4 border-solid border-ok bg-green-50 p-3.5">
    <strong className="text-[1.15rem]">Pedido já pago. Não cobre de novo.</strong>
    {order.receipt && (order.receipt.parts ?? [order.receipt]).map(part => <span key={part.id}>{part.name} · {money(part.remaining)}</span>)}
    {!!order.courtesy && <span>Cortesia · {money(order.courtesy)}</span>}
  </div>
}

const showNotice = (element: HTMLElement | null) => element?.scrollIntoView({ block: "nearest" })

/** Sends one operation at a time and reports only a known result: an unconfirmed one is left to PendingPayment. */
function useCashSubmit(login: string, online: boolean) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  async function send(command: CashCommand, summary: string) {
    if (!online) return "refused"
    setError("")
    setBusy(true)
    try {
      if (await sendCash(login, command, summary)) return "recorded"
      setError("Aguarde a confirmação da operação anterior.")
      return "refused"
    } catch (reason) {
      if (!(reason instanceof ApiError)) return "unconfirmed"
      setError(reason.message)
      return "refused"
    } finally { setBusy(false) }
  }
  return { busy, error, setError, send }
}

/**
 * Receiving one delivery on the Delivery screen: a prepaid order or a courier's settlement, into the open drawer.
 * Opening, closing and corrections stay in the Caixa.
 */
export function ReceiveDialog({ order, orders, couriers, drawer, staff, close, done }: {
  order: RestaurantOrder; orders: RestaurantOrder[]; couriers: Courier[]; drawer: Drawer | null; staff: Employee
  close: () => void; done: (message: string) => void
}) {
  const { online } = useLive()
  const { busy: sending, error, setError, send } = useCashSubmit(staff.login, online)
  const pending = usePendingCash(staff.login)
  const active = drawer && !drawer.closedAt ? drawer : null
  const unpaid = orders.filter(o => !o.paid && canCollect(o.delivery))
  const current = unpaid.find(o => o.id === order.id)
  const [partNotice, setPartNotice] = useState("")
  const machines = useMachineCharges({ online, orderId: order.id, failed: setError, paid: c => c.part && current ? setPartNotice("Parte registrada · " + chargeSummary(c)) : done("Pagamento registrado · " + chargeSummary(c)) })
  const busy = sending || machines.busy
  const submit: Submit = async (command, summary) => {
    const result = await send(command, summary)
    // A part leaves a balance, so the order stays open for the next one.
    if (result === "recorded" && command.action === "pay" && command.amountCents !== undefined) setPartNotice("Parte registrada · " + summary)
    else if (result === "recorded") done((command.action === "settle" ? "Acerto registrado · " : "Pagamento registrado · ") + summary)
    return result === "recorded"
  }
  return <Modal className="scroll-pb-24" aria-labelledby="receive-title" onCancel={e => busy ? e.preventDefault() : close()}>
    <div className="grid gap-4">
      <div className={modalHeading}>
        <Typography variant="h2" id="receive-title">Receber {orderTitle(order)}</Typography>
        <SettleHelp order={order} />
        <CloseButton disabled={busy} onClick={close} />
      </div>
      {pending && pending.state !== "sending" ? <PendingPayment login={staff.login} /> : busy && !current ? <Loading>Registrando o pagamento…</Loading>
        : !active ? <p role="alert">Caixa fechado. Abra o caixa antes de receber.</p>
        : !canReceive(staff, active.openedBy, "Delivery") ? <p role="alert">Sua função não permite receber pagamentos.</p>
        : !current ? machines.following ? <Loading>Registrando o pagamento…</Loading> : <Overtaken order={order} />
        : machines.current ? <MachineCharging charge={machines.current} busy={busy || !online} decide={machines.decide} />
        : <>
          <Items order={current} />
          {current.pix && <PixCheck order={current} changed={done} />}
          {partNotice && <p role="status" className="text-ok">{partNotice}</p>}
          <fieldset className={stack} disabled={!online || busy}>
            <Payment unpaid={unpaid} couriers={couriers} key={active.id + ":" + current.id + ":" + current.revision + ":" + amountDue(current)}
              order={current} shiftId={active.id} submit={submit} charge={machines.charge} retry={machines.retry} />
          </fieldset>
          <ThermalPrint order={current} />
          <small className="text-muted">Caixa aberto · {active.openedBy}</small>
        </>}
      {error && <p className="text-danger" role="alert">{error}</p>}
    </div>
  </Modal>
}

export default function CashBoard({ benefits, dedicated, couriers, orders, finished, drawer, staff, initialOrder, correct, afterPay, paid }: {
  correct: Correct
  /** Opens the benefits of an unpaid order. Absent while there is no offer or program in force. */
  benefits?: (order: RestaurantOrder) => void
  /** Order sent from Pedidos: once paid, hand back to Pedidos, completing it first when finish is set (Receber e finalizar). */
  afterPay?: { id: string; finish: boolean }; paid?: (id: string, finish: boolean, summary: string) => Promise<void>
  /** Completed orders, for refunds. */
  finished: RestaurantOrder[]
  dedicated?: boolean; couriers: Courier[]; orders: RestaurantOrder[]; drawer: Drawer | null; staff: Employee; initialOrder: string
}) {
  const { online, left, paper, agent } = useLive()
  // Histórico de turnos is a history step: Back returns to the Caixa, and a reload keeps the list open.
  const [history, setHistory] = useHistoryState("caixa", false, (value): value is boolean => typeof value === "boolean")
  const [search, setSearch] = useState("")
  const [selected, setSelected] = useState(initialOrder)
  const [opening, setOpening] = useState("")
  const [closing, setClosing] = useState<number>()
  const [moving, setMoving] = useState(false)
  const [refunding, setRefunding] = useState(false)
  const [refundSearch, setRefundSearch] = useState("")
  /** The courier whose whole settlement is open. */
  const [settling, setSettling] = useState<number>()
  /** The shift just closed, whose difference and remaining cash are asked about. */
  const [following, setFollowing] = useState<number>()
  const { busy: sending, error, setError, send } = useCashSubmit(staff.login, online)
  const waiting = unresolved(usePendingCash(staff.login))
  const [notice, setNotice] = useState("")
  // The last part recorded for the order still open.
  const [part, setPart] = useState("")
  const [repaying, setRepaying] = useState(false)
  const [gift, setGift] = useState<RestaurantOrder>()
  const { methodName } = usePayments()
  // The order just paid, so its receipt can be printed once the live list shows the payment.
  const [paidId, setPaidId] = useState("")
  const settled = [...orders, ...finished].find(order => order.id === paidId && order.paid)
  const unpaid = orders.filter(order => !order.paid && canCollect(order.delivery))
  const current = unpaid.find(order => order.id === selected)
  const machines = useMachineCharges({ online, orderId: current?.id, failed: setError, paid: c => {
    if (c.part) return void setPart("Parte registrada · " + chargeSummary(c))
    void received(c.orderId, chargeSummary(c))
  } })
  const busy = sending || machines.busy
  // An order that was open for payment here and no longer is, unless this screen is the one recording it.
  const [collecting, setCollecting] = useState("")
  if (current && collecting !== current.id) setCollecting(current.id)
  const overtaken = !current && !busy && !waiting && !machines.following && !!selected && collecting === selected
  const pending = pendingSettlements(unpaid, couriers)
  const wanted = (text: string) => normalize(text).includes(normalize(search))
  const found = (order: RestaurantOrder) => wanted("#" + order.number + " " + order.customer)
  // A delivery to settle shows once, under its courier.
  const inBatch = new Set(pending.flatMap(p => p.batch.map(o => o.id)))
  const settlements = pending.filter(p => wanted(p.name) || p.batch.some(found))
  const matches = unpaid.filter(order => !inBatch.has(order.id) && found(order))
  const settlement = pending.find(p => p.courierId === settling)
  const active = drawer && !drawer.closedAt ? drawer : null
  const access = permissions(staff)
  const canOperate = active && canOperateShift(staff, active.openedBy)
  const otherOrders = orders.filter(order => canEditOrder(order, access)
    && (!canOperate || order.paid || !canCollect(order.delivery)))
  const [otherId, setOtherId] = useState("")
  const refundable = mayRequestRefund(access) ? finished.filter(canRefundOrder) : []
  const other = otherOrders.find(order => order.id === otherId)
  const clear = () => { setNotice(""); setPart(""); setError("") }
  const choose = (id: string) => { clear(); setSettling(undefined); setOtherId(""); setSelected(id) }
  const canFollow = !!drawer?.closedAt && canOperateShift(staff, drawer.openedBy)
  const canMove = active && canOperate && access["cash.correct"]
  async function received(orderId: string, summary: string) {
    const order = orders.find(o => o.id === orderId)
    setNotice("Pagamento registrado · " + summary)
    setPaidId(orderId)
    setSearch("")
    // Another order may be open by now, when the money came from a machine.
    setSelected(open => open === orderId ? "" : open)
    // Back to Pedidos. If completing fails, App shows the error and the row keeps Finalizar pedido.
    if (paid && order && orderId === afterPay?.id) await paid(orderId, afterPay.finish && finishable(order, paper), summary)
  }
  const submit: Submit = async (command, summary) => {
    setNotice("")
    setPart("")
    setPaidId("")
    const result = await send(command, summary)
    // The notice about it takes over. Keep no form open that could charge again.
    if (result === "unconfirmed") { setSelected(""); setSettling(undefined); setClosing(undefined); setMoving(false); setFollowing(undefined) }
    if (result !== "recorded") return false
    setClosing(undefined)
    if (command.action === "settle") {
      setNotice("Acerto registrado · " + summary)
      setSettling(undefined)
      setSearch("")
      setSelected("")
    } else if (command.action === "pay" && command.amountCents !== undefined) {
      // The order stays open with its new balance.
      setPart("Parte registrada · " + summary)
    } else if (command.action === "repay") {
      setRepaying(false)
      setNotice("Fiado recebido · " + summary)
    } else if (command.action === "pay") {
      await received(command.orderId, summary)
    } else if (command.action === "reverse") setNotice("Estorno registrado · " + summary)
    else if (command.action === "replace") setNotice("Pagamento corrigido · " + summary)
    else if (command.action === "move") setNotice(summary.replace(" · ", " registrad" + (command.kind === "withdrawal" ? "a" : "o") + " · "))
    else if (command.action === "follow") setNotice("Fechamento completo · " + summary)
    else {
      setOpening("")
      setNotice(command.action === "open" ? "Caixa aberto." : "Caixa fechado.")
      if (command.action === "close") setFollowing(command.shiftId)
    }
    return true
  }
  const locked = busy || !online || waiting
  const edit = { submit, disabled: locked, error, clearError: () => setError("") }
  function open(event: FormEvent) {
    event.preventDefault()
    void submit({ action: "open", opening }, "Fundo inicial " + money((cents(opening) ?? 0) / 100))
  }
  if (history) return <>
    <PageHeading title="Histórico de turnos"><Button onClick={() => setHistory(false)}>Voltar ao caixa</Button></PageHeading>
    <PendingPayment login={staff.login} />
    <History manager={access["cash.allShifts"]} online={online} />
  </>
  return <>
    <PageHeading title="Caixa" help={<HelpButton place="cash" />}><strong>{active ? "Aberto · " + active.openedBy : "Fechado"}</strong>
      {canMove && <Button className="hidden max-[760px]:inline-flex" disabled={locked} onClick={() => { clear(); setMoving(true) }}>Sangria ou suprimento</Button>}
      <Button disabled={busy || !online} onClick={() => { setHistory(true); setClosing(undefined) }}>Histórico de turnos</Button>
      {active && canOperate && <Button color="error" className="ml-4" disabled={locked} onClick={() => { clear(); setSelected(""); setClosing(active.id) }}>Fechar caixa</Button>}
    </PageHeading>
    <PendingPayment login={staff.login} />
    {active && canOperate && <MachineList charges={machines} disabled={!online} choose={choose} />}
    {notice && <div key={notice} ref={showNotice} className="clear-both mb-4 flex scroll-mt-3 flex-wrap items-center justify-between gap-3 border-0 border-s-4 border-solid border-ok bg-green-50 p-3.5 [overflow-wrap:anywhere]">
      <strong role="status">{notice}</strong>
      {settled && <ThermalPrint order={settled} />}
    </div>}
    <div className={cashLayout} onKeyDown={event => {
      if (event.key === "Enter" && event.target instanceof HTMLInputElement) event.preventDefault()
    }}>
      <section className={panel}>
        <fieldset className={stack} disabled={locked}>
          {overtaken && <Modal aria-labelledby="overtaken-title" onCancel={() => setSelected("")}>
            <div className="grid gap-4">
              <div className={modalHeading}>
                <Typography variant="h2" id="overtaken-title">Receber #{[...orders, ...finished].find(o => o.id === selected)?.number}</Typography>
                <CloseButton onClick={() => setSelected("")} />
              </div>
              <Overtaken order={[...orders, ...finished].find(o => o.id === selected)} />
              <Button type="button" variant="contained" onClick={() => setSelected("")}>Entendi</Button>
            </div>
          </Modal>}
          {!active ? <form className={stack} onSubmit={open}>
            <Typography variant="h2">Abrir caixa</Typography>
            <Amount label="Fundo inicial (R$)" value={opening} update={setOpening} />
            {left && <Left left={left} value={opening} />}
            {agent && !agent.drawer && <Notice severity="warning">{"WhatsApp · " + serviceText("drawer")}</Notice>}
            <Button type="submit" variant="contained" color="primary" disabled={cents(opening) === null}>Abrir caixa</Button>
          </form> : <>
            {canOperate ? <>
                <Typography variant="h2">Receber pedido</Typography>
                {!unpaid.length ? <p>Nenhum recebimento disponível no caixa.</p> : <>
                  {(dedicated || search || unpaid.length > 5) && <SearchField label="Buscar por número ou nome" value={search}
                    update={value => { setSearch(value); setSelected(""); setNotice(""); setError("") }} />}
                  {settlements.length > 0 && <div className="grid gap-1.5">
                    <p className="text-[.94rem] font-semibold">Acertos pendentes</p>
                    <div role="group" aria-label="Acertos pendentes" className="grid gap-1.5">
                      {settlements.map(p => <Button type="button" key={p.courierId}
                        className="flex min-h-14 items-center justify-between gap-3 text-left [overflow-wrap:anywhere]"
                        onClick={() => { if (p.batch.length === 1) choose(p.batch[0].id); else { choose(""); setSettling(p.courierId) } }}>
                        <span>{p.name} · {p.batch.length} {p.batch.length === 1 ? "entrega" : "entregas"}
                          <small className="block font-normal opacity-80">{plannedTotals(p.batch, methodName).map(t => t.name + " " + money(t.total / 100)).join(" · ")}</small></span>
                        <strong className="whitespace-nowrap">{money(p.total / 100)}</strong>
                      </Button>)}
                    </div>
                  </div>}
                  {matches.some(o => o.pix?.saidAt) && <OrderList label="Pix para conferir" orders={matches.filter(o => o.pix?.saidAt)} selected={current?.id} amount={amountDue} detail={o => o.pix!.code + " · avisou às " + clockTime(o.pix!.saidAt!)} choose={choose} />}
                  {(matches.length > 0 || !settlements.length) && <OrderList label="Pedidos a receber" orders={matches.filter(o => !o.pix?.saidAt)} selected={current?.id} amount={amountDue}
                    detail={o => o.pix ? "Aguardando Pix · " + o.pix.code : ""} choose={choose} />}
                  {settlement && <Modal className="scroll-pb-24" aria-labelledby="settle-title" onCancel={e => busy ? e.preventDefault() : setSettling(undefined)}>
                    <div className="grid gap-4">
                      <div className={modalHeading}>
                        <Typography variant="h2" id="settle-title">Acerto · {settlement.name}</Typography>
                        <HelpButton guide="settle" className="ml-auto" />
                        <CloseButton disabled={busy} onClick={() => setSettling(undefined)} />
                      </div>
                      <CourierPayment key={settlement.batch.map(o => o.id + o.revision).join()} courierId={settlement.courierId} shiftId={active.id} submit={submit} couriers={couriers} unpaid={unpaid} choose={choose} />
                      {error && <p className="text-danger" role="alert">{error}</p>}
                    </div>
                  </Modal>}
                  {current && <Modal className="scroll-pb-24" aria-labelledby="receive-title" onCancel={e => busy ? e.preventDefault() : setSelected("")}>
                    <div className="grid gap-4">
                      <div className={modalHeading}>
                        <Typography variant="h2" id="receive-title">Receber {orderTitle(current)}</Typography>
                        <SettleHelp order={current} />
                        <CloseButton disabled={busy} onClick={() => setSelected("")} />
                      </div>
                      <Items order={current} />
                      {part && <p role="status" className="text-ok">{part}</p>}
                      {current.pix && <PixCheck order={current} changed={message => { setSelected(""); setNotice(message) }} />}
                      {machines.current ? <MachineCharging charge={machines.current} busy={busy} decide={machines.decide} />
                        : <Payment unpaid={unpaid} couriers={couriers} key={active.id + ":" + current.id + ":" + current.revision + ":" + amountDue(current)} order={current} shiftId={active.id} submit={submit} charge={machines.charge} retry={machines.retry}
                          finishing={!!afterPay?.finish && current.id === afterPay.id && finishable(current, paper)} />}
                      {error && <p className="text-danger" role="alert">{error}</p>}
                      <ThermalPrint order={current} />
                      <OrderActions order={current} access={access} disabled={busy || !!machines.current} benefits={benefits && (() => { setSelected(""); benefits(current) })} courtesy={() => { setSelected(""); setGift(current) }} open={action => { setSelected(""); correct(current, action) }} />
                    </div>
                  </Modal>}
                </>}
                {access["credit.view"] && <RepaymentButton open={() => { setRepaying(true); setNotice(""); setError("") }} />}
              </> : <p>Peça a {active.openedBy} ou a um gerente para registrar o pagamento.</p>}
          </>}
          {otherOrders.length > 0 && <>
            <OrderList label={canOperate ? "Outros pedidos em andamento" : "Pedidos em andamento"} orders={otherOrders} selected={other?.id}
              detail={o => o.paid ? "Pago" : "A receber"} choose={id => { setOtherId(id); setSelected(""); setNotice(""); setError("") }} />
            {other && <Modal aria-labelledby="other-title" onCancel={() => setOtherId("")}>
              <div className="grid gap-4">
                <div className={modalHeading}>
                  <Typography variant="h2" id="other-title">Pedido {orderTitle(other)}</Typography>
                  <CloseButton onClick={() => setOtherId("")} />
                </div>
                <p>{typeLabels[other.orderType]} · {money(other.total)} · {other.paid ? "Pago" : "A receber"}</p>
                <Items order={other} />
                <ThermalPrint order={other} />
                <OrderActions order={other} access={access} benefits={benefits && (() => { setOtherId(""); benefits(other) })} courtesy={() => { setOtherId(""); setGift(other) }} open={action => { setOtherId(""); correct(other, action) }} />
              </div>
            </Modal>}
          </>}
          {refundable.length > 0 && <Button type="button" className="justify-self-start" onClick={() => { clear(); setRefundSearch(""); setRefunding(true) }}>Reembolsar pedido</Button>}
        </fieldset>
        {repaying && active && <RepaymentDialog shiftId={active.id} submit={submit} busy={busy} error={error} close={() => setRepaying(false)} />}
        {gift && <CourtesyDialog order={gift} allowed={access["orders.courtesy"]} close={message => { setGift(undefined); if (message) setNotice(message) }} />}
        {error && <p className="mt-2.5 text-danger" role="alert">{error}</p>}
        <small className="mt-5 block text-muted">Sem emissão fiscal. Só as maquininhas ligadas em Gestão são cobradas daqui.</small>
      </section>
      {drawer && <Statement key={drawer.id + ":" + drawer.correctionCount + ":" + waiting} drawer={drawer} orders={[...orders, ...finished]} blind={!access["cash.allShifts"] || closing === active?.id}
        move={canMove ? () => { clear(); setMoving(true) } : undefined} follow={canFollow && !locked ? () => { clear(); setFollowing(drawer.id) } : undefined}
        edit={canMove && closing !== active.id ? edit : undefined} />}
      {active && canOperate && closing === active.id && <Modal className="scroll-pb-24" aria-labelledby="close-title" onCancel={e => busy ? e.preventDefault() : setClosing(undefined)}>
        <div className="grid gap-4">
          <div className={modalHeading}>
            <Typography variant="h2" id="close-title">Fechar caixa #{active.id}</Typography>
            <HelpButton guide="close-shift" className="ml-auto" />
            <CloseButton disabled={busy} onClick={() => setClosing(undefined)} />
          </div>
          {agent && <Notice severity="info">Sem outro caixa aberto, o atendente do WhatsApp passa a responder que o restaurante está fechado.</Notice>}
          <fieldset className={stack} disabled={locked}><CloseShift drawer={active} submit={submit} orders={orders} pending={pending} /></fieldset>
          {error && <p className="text-danger" role="alert">{error}</p>}
        </div>
      </Modal>}
      {canMove && moving && <MoveDialog drawer={active} edit={edit} blind={!access["cash.allShifts"]} close={() => setMoving(false)} />}
      {canFollow && following === drawer.id && <FollowDialog key={drawer.id} drawer={drawer} edit={edit} close={() => setFollowing(undefined)} />}
      {refunding && <Modal aria-labelledby="refund-title" onCancel={() => setRefunding(false)}>
        <div className="grid gap-4">
          <div className={modalHeading}>
            <Typography variant="h2" id="refund-title">Reembolsar pedido</Typography>
            <CloseButton onClick={() => setRefunding(false)} />
          </div>
          {!active && <p>Abra o caixa para registrar reembolsos.</p>}
          {(refundable.length > 5 || refundSearch) && <SearchField label="Buscar por número ou nome" value={refundSearch} update={setRefundSearch} />}
          <OrderList label="Pedidos concluídos" orders={refundable.filter(o => normalize("#" + o.number + " " + o.customer).includes(normalize(refundSearch)))}
            amount={o => o.receipt?.remaining ?? 0} detail={() => "Até este valor, na forma original"}
            choose={id => { const order = refundable.find(o => o.id === id); if (order) { setRefunding(false); correct(order, "refund") } }} />
        </div>
      </Modal>}
    </div>
  </>
}
