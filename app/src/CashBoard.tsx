import { awaitsCounterHandoff as finishable } from "./orderQueue"
import { useLive } from "./live"
import ThermalPrint from "./ThermalPrint"
import SearchField from "./SearchField"
import type { Correct } from "./OrderCorrection"
import { canCancelOrder, canEditOrder, canRefundOrder, mayRequestCancel, mayRequestRefund } from "./review"
import { normalize } from "./search"
import { canCollect, courierSettlement, type Courier } from "./delivery"
import { Statement, History } from "./ShiftStatement"
import { useState, type FormEvent } from "react"
import { useHistoryState } from "./navigation"
import { recordCash } from "./api"
import { amountDue, cents, methods, type CashCommand, type Drawer, type Method } from "./cash"
import type { RestaurantOrder } from "./domain"
import { canOperateShift, canReceive, permissions, type Employee } from "./staff"
import { money, typeLabels } from "./ticketLabels"
import { TicketLine } from "./Ingredients"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { CloseButton, Field, FilterButton, FilterGroup, Modal, PageHeading } from "./ui"
import type { Access } from "./permissions"
import type { CorrectionAction } from "./OrderCorrection"
import { cashLayout, ledgerLine, modalHeading, panel, stack } from "./styles"

type Submit = (command: CashCommand) => Promise<boolean>

function Amount({ label, value, update, autoFocus }: { label: string; value: string; update: (next: string) => void; autoFocus?: boolean }) {
  const invalid = !!value && cents(value) === null
  return <Field label={label} required placeholder="0,00" value={value} autoFocus={autoFocus} onChange={e => update(e.target.value)}
    input={{ inputMode: "decimal", maxLength: 15 }} error={invalid} hint={invalid && "Use reais e até duas casas decimais."} />
}

function Payment({ order, shiftId, submit, couriers, finishing, unpaid }: { couriers: Courier[]; order: RestaurantOrder; shiftId: number; submit: Submit; finishing?: boolean; unpaid: RestaurantOrder[] }) {
  const job = order.delivery
  if (job && job.collection !== "prepaid" && job.state === "delivered" && job.courierId) {
    const { collection, courierId, tendered } = job
    const batch = courierSettlement(unpaid, courierId)
    const total = batch.reduce((sum, o) => sum + Math.round(o.total * 100), 0) / 100
    const floats = batch.reduce((sum, o) => sum + Math.round((o.delivery!.changeFloat ?? 0) * 100), 0)
    const cash = batch.filter(o => o.delivery!.collection === "cash").reduce((sum, o) => sum + Math.round(o.total * 100), 0)
    const single = <Button type="submit" variant={batch.length > 1 ? "outlined" : "contained"} color="primary">
      {batch.length > 1 ? "Acertar só #" + order.number : "Confirmar acerto"} · {money(order.total)}</Button>
    const handed = (o: RestaurantOrder) => [
      o.delivery!.tendered != null && "Recebido " + money(o.delivery!.tendered) + " · Troco " + money(o.delivery!.tendered - o.total),
      !!o.delivery!.changeFloat && "Troco levado " + money(o.delivery!.changeFloat),
    ].filter(Boolean).join(" · ")
    return <form className={stack} onSubmit={e => {
      e.preventDefault()
      void submit({ action: "pay", revision: order.revision, orderId: order.id, method: collection, courierId, shiftId, tendered: tendered?.toFixed(2) })
    }}>
      <h3 className="m-0">Acerto · {couriers.find(c => c.id === courierId)?.name}</h3>
      <div className={ledgerLine}><b>{methods[collection]}</b><strong>{money(order.total)}</strong></div>
      {tendered !== null && <p>Recebido {money(tendered)} · Troco {money(tendered - order.total)}</p>}
      {floats > 0 && <p>Devolver troco levado · <b>{money(floats / 100)}</b> (fora do total)</p>}
      {batch.length > 1 ? <>
        <div className="grid gap-1 border-0 border-t border-solid border-rule pt-3" aria-label="Entregas para acerto">
          <b>{batch.length} entregas para acerto</b>
          {batch.map(o => <div key={o.id} className={ledgerLine}>
            <span>#{o.number} · {methods[o.delivery!.collection as Method]} · {o.customer}{handed(o) && <small className="block text-muted">{handed(o)}</small>}</span>
            <span>{money(o.total)}</span></div>)}
          {(["cash", "pix", "card"] as const).map(method => {
            const sum = batch.filter(o => o.delivery!.collection === method).reduce((s, o) => s + Math.round(o.total * 100), 0)
            return sum > 0 && <div key={method} className={ledgerLine}><b>{methods[method]}</b><b>{money(sum / 100)}</b></div>
          })}
          {cash + floats > 0 && <div className={ledgerLine}><b>Dinheiro a conferir com o motoboy</b><strong>{money((cash + floats) / 100)}</strong></div>}
        </div>
        <Button type="button" variant="contained" color="primary" onClick={() => void submit({ action: "settle", shiftId, courierId,
          orders: batch.map(o => ({ orderId: o.id, revision: o.revision ?? 0 })) })}>Acertar todas · {money(total)}</Button>
        {single}
      </> : single}
    </form>
  }
  return <CounterPayment order={order} shiftId={shiftId} submit={submit} finishing={finishing} />
}

function CounterPayment({ order, shiftId, submit, finishing }: { order: RestaurantOrder; shiftId: number; submit: Submit; finishing?: boolean }) {
  const [method, setMethod] = useState<Method>(order.preferredMethod ?? "cash")
  const [received, setReceived] = useState("")
  const tendered = cents(received)
  const due = amountDue(order)
  const expectedDueCents = Math.round(due * 100)
  const change = (tendered ?? 0) - expectedDueCents
  return <form className={stack} onSubmit={e => {
    e.preventDefault()
    void submit({ action: "pay", revision: order.revision, shiftId, orderId: order.id, expectedDueCents, method, tendered: method === "cash" ? received : undefined })
  }}>
    <div className={ledgerLine}><b>Total do pedido</b><strong>{money(order.total)}</strong></div>
    {order.receipt && <>
      <div className={ledgerLine}><span>Já recebido</span><strong className="text-ok">{money(order.receipt.remaining)}</strong></div>
      <div className={ledgerLine}><b>Saldo a receber</b><strong className="text-warning">{money(due)}</strong></div>
    </>}
    <FilterGroup label="Forma de pagamento">
      {(["cash", "pix", "card"] as const).map(key => <FilterButton key={key} type="button" className="flex-auto" pressed={method === key}
        onClick={() => setMethod(key)}>{methods[key]}</FilterButton>)}
    </FilterGroup>
    {method === "cash" ? <>
      <Amount label="Valor recebido (R$)" value={received} update={setReceived} />
      <FilterGroup label="Preencher valor recebido" className="grid grid-cols-[repeat(auto-fit,minmax(88px,1fr))] max-[760px]:grid-cols-2">
        <Button type="button" className="px-1.5 max-[760px]:only:col-span-full" onClick={() => setReceived(due.toFixed(2).replace(".", ","))}>Valor exato</Button>
        {[10, 20, 50, 100, 200].filter(value => value > due).slice(0, 3).map(value =>
          <Button type="button" className="px-1.5" key={value} onClick={() => setReceived(String(value))}>R$ {value}</Button>)}
      </FilterGroup>
      {tendered !== null && <div role="status" className={ledgerLine}><b>{change < 0 ? "Falta" : "Troco"}</b><strong>{money(Math.abs(change) / 100)}</strong></div>}
    </> : <p>Confirme o recebimento {method === "pix" ? "no banco" : "na maquininha"} antes de registrar.</p>}
    <Button type="submit" variant="contained" color="primary" disabled={method === "cash" && (tendered === null || change < 0)}>Registrar {methods[method]}{finishing && " e finalizar"} · {money(due)}</Button>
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

/** The count is confirmed before the expected cash and the difference show, so it is never adjusted to match. */
function CloseShift({ drawer, submit, orders, pending }: { drawer: Drawer; submit: Submit; orders: RestaurantOrder[]; pending: Pending[] }) {
  const [counted, setCounted] = useState("")
  const [checking, setChecking] = useState(false)
  const value = cents(counted)
  return <form className={stack} onSubmit={e => {
    e.preventDefault()
    if (!checking) { setChecking(true); return }
    void submit({ action: "close", counted, shiftId: drawer.id, paymentCount: drawer.receipts.length, correctionCount: drawer.correctionCount })
  }}>
    <Typography variant="h2">Fechar caixa #{drawer.id}</Typography>
    <OpenPayments orders={orders} pending={pending} />
    {checking && value !== null ? <>
      <div role="status" className={`${ledgerLine} text-[1.25rem]`}><b>Dinheiro contado</b><strong>{money(value / 100)}</strong></div>
      <p>O fechamento não pode ser desfeito.</p>
      <Button key="edit" type="button" autoFocus onClick={() => setChecking(false)}>Corrigir valor</Button>
      <Button key="confirm" type="submit" variant="contained" color="primary">Confirmar fechamento</Button>
    </> : <>
      <Amount label="Dinheiro contado (R$)" value={counted} update={setCounted} autoFocus={!!counted} />
      <Button key="check" type="submit" variant="contained" color="primary" disabled={value === null}>Conferir valor</Button>
    </>}
  </form>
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
    return { courierId, batch, name: couriers.find(c => c.id === courierId)?.name ?? "Motoboy " + courierId,
      total: batch.reduce((sum, o) => sum + Math.round(o.total * 100), 0) }
  }).filter(p => p.batch.length).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, "pt-BR"))
}

function OrderActions({ order, access, open, disabled = false }: {
  order: RestaurantOrder; access: Access; open: (action: CorrectionAction) => void; disabled?: boolean
}) {
  const edit = canEditOrder(order, access)
  const cancel = mayRequestCancel(access) && canCancelOrder(order)
  if (!edit && !cancel) return null
  return <div className="flex flex-wrap justify-between gap-3 border-0 border-t border-solid border-rule pt-3">
    {edit && <Button disabled={disabled} onClick={() => open("edit")}>Editar pedido</Button>}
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
    <div role="group" aria-label={label} className="grid max-h-[40dvh] gap-1.5 overflow-auto overscroll-contain [&_.Mui-focusVisible]:outline-offset-[-3px]">
      {orders.map(order => <Button type="button" key={order.id} aria-pressed={order.id === selected}
        className="flex min-h-14 items-center justify-between gap-3 text-left [overflow-wrap:anywhere] aria-pressed:border-ok aria-pressed:bg-ok aria-pressed:text-white"
        onClick={() => choose(order.id === selected ? "" : order.id)}>
        <span>#{order.number} · {order.customer}
          <small className="block font-normal opacity-80">{typeLabels[order.orderType]}{detail?.(order) && " · " + detail(order)}</small></span>
        <strong className="whitespace-nowrap">{money(amount(order))}</strong>
      </Button>)}
      {!orders.length && <p className="text-muted">Nenhum pedido encontrado.</p>}
    </div>
  </div>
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
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const active = drawer && !drawer.closedAt ? drawer : null
  const unpaid = orders.filter(o => !o.paid && canCollect(o.delivery))
  const current = unpaid.find(o => o.id === order.id)
  async function submit(command: CashCommand) {
    if (busy || !online) return false
    setError("")
    setBusy(true)
    try {
      await recordCash(command)
      done(command.action === "settle" ? "Acerto registrado · " + command.orders.length + " pedidos" : "Pagamento registrado · #" + order.number)
      return true
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Confira o valor antes de tentar novamente.")
      return false
    } finally { setBusy(false) }
  }
  return <Modal aria-labelledby="receive-title" onCancel={e => busy ? e.preventDefault() : close()}>
    <div className="grid gap-4">
      <div className={modalHeading}>
        <Typography variant="h2" id="receive-title">Receber #{order.number} · {order.customer}</Typography>
        <CloseButton disabled={busy} onClick={close} />
      </div>
      {!active ? <p role="alert">Caixa fechado. Abra o caixa antes de receber.</p>
        : !canReceive(staff, active.openedBy, "Delivery") ? <p role="alert">Sua função não permite receber pagamentos.</p>
        : !current ? <p role="status">Pedido já pago ou indisponível.</p>
        : <>
          <Items order={current} />
          <fieldset className={stack} disabled={!online || busy}>
            <Payment unpaid={unpaid} couriers={couriers} key={active.id + ":" + current.id + ":" + current.revision + ":" + amountDue(current)}
              order={current} shiftId={active.id} submit={submit} />
          </fieldset>
          <ThermalPrint order={current} />
          <small className="text-muted">Caixa aberto · {active.openedBy}</small>
        </>}
      {error && <p className="text-danger" role="alert">{error}</p>}
    </div>
  </Modal>
}

export default function CashBoard({ dedicated, couriers, orders, finished, drawer, staff, initialOrder, correct, afterPay, paid }: {
  correct: Correct
  /** Order sent from Pedidos: once paid, hand back to Pedidos, completing it first when finish is set (Receber e finalizar). */
  afterPay?: { id: string; finish: boolean }; paid?: (id: string, finish: boolean) => Promise<void>
  /** Completed orders, for refunds. */
  finished: RestaurantOrder[]
  dedicated?: boolean; couriers: Courier[]; orders: RestaurantOrder[]; drawer: Drawer | null; staff: Employee; initialOrder: string
}) {
  const { online } = useLive()
  // Histórico de turnos is a history step: Back returns to the Caixa, and a reload keeps the list open.
  const [history, setHistory] = useHistoryState("caixa", false, (value): value is boolean => typeof value === "boolean")
  const [search, setSearch] = useState("")
  const [selected, setSelected] = useState(initialOrder)
  const [opening, setOpening] = useState("")
  const [closing, setClosing] = useState<number>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  // The order just paid, so its receipt can be printed once the live list shows the payment.
  const [paidId, setPaidId] = useState("")
  const settled = [...orders, ...finished].find(order => order.id === paidId && order.paid)
  const unpaid = orders.filter(order => !order.paid && canCollect(order.delivery))
  const matches = unpaid.filter(order => normalize("#" + order.number + " " + order.customer).includes(normalize(search)))
  const current = unpaid.find(order => order.id === selected)
  const pending = pendingSettlements(unpaid, couriers)
  const active = drawer && !drawer.closedAt ? drawer : null
  const access = permissions(staff)
  const canOperate = active && canOperateShift(staff, active.openedBy)
  const otherOrders = orders.filter(order => canEditOrder(order, access)
    && (!canOperate || order.paid || !canCollect(order.delivery)))
  const [otherId, setOtherId] = useState("")
  const refundable = mayRequestRefund(access) ? finished.filter(canRefundOrder) : []
  const other = otherOrders.find(order => order.id === otherId)
  async function submit(command: CashCommand) {
    if (busy || !online) return false
    setError("")
    setNotice("")
    setPaidId("")
    setBusy(true)
    try {
      await recordCash(command)
      setClosing(undefined)
      if (command.action === "settle") {
        setNotice("Acerto registrado · " + command.orders.length + " pedidos")
        setSearch("")
        setSelected("")
      } else if (command.action === "pay") {
        setNotice("Pagamento registrado · #" + current?.number)
        setPaidId(command.orderId)
        setSearch("")
        setSelected("")
        // Back to Pedidos. If completing fails, App shows the error and the row keeps Finalizar pedido.
        if (paid && current && command.orderId === afterPay?.id) await paid(current.id, afterPay.finish && finishable(current))
      } else if (command.action === "reverse" || command.action === "move") {
        setNotice(command.action === "reverse" ? "Estorno registrado." : "Movimentação registrada.")
      } else {
        setOpening("")
        setNotice(command.action === "open" ? "Caixa aberto." : "Caixa fechado.")
      }
      return true
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Confira o resumo antes de tentar novamente.")
      return false
    } finally { setBusy(false) }
  }
  function open(event: FormEvent) {
    event.preventDefault()
    void submit({ action: "open", opening })
  }
  if (history) return <>
    <PageHeading title="Histórico de turnos"><Button onClick={() => setHistory(false)}>Voltar ao caixa</Button></PageHeading>
    <History manager={access["cash.allShifts"]} online={online} />
  </>
  return <>
    <PageHeading title="Caixa"><strong>{active ? "Aberto · " + active.openedBy : "Fechado"}</strong>
      <Button disabled={busy || !online} onClick={() => { setHistory(true); setClosing(undefined) }}>Histórico de turnos</Button>
    </PageHeading>
    <div className={cashLayout} onKeyDown={event => {
      if (event.key === "Enter" && event.target instanceof HTMLInputElement) event.preventDefault()
    }}>
      <section className={panel}>
        <fieldset className={stack} disabled={!online || busy}>
          {!active ? <form className={stack} onSubmit={open}>
            <Typography variant="h2">Abrir caixa</Typography>
            <Amount label="Fundo inicial (R$)" value={opening} update={setOpening} />
            <Button type="submit" variant="contained" color="primary" disabled={cents(opening) === null}>Abrir caixa</Button>
          </form> : <>
            {closing === active.id ? <CloseShift key={active.receipts.length + ":" + active.correctionCount} drawer={active} submit={submit} orders={orders} pending={pending} />
              : canOperate ? <>
                <Typography variant="h2">Receber pedido</Typography>
                {!unpaid.length ? <p>Nenhum recebimento disponível no caixa.</p> : <>
                  {pending.length > 0 && <div className="grid gap-1.5">
                    <p className="text-[.94rem] font-semibold">Acertos pendentes</p>
                    <div role="group" aria-label="Acertos pendentes" className="grid gap-1.5">
                      {pending.map(p => <Button type="button" key={p.courierId}
                        className="flex min-h-14 items-center justify-between gap-3 text-left [overflow-wrap:anywhere]"
                        onClick={() => { setSelected(p.batch[0].id); setOtherId(""); setNotice(""); setError("") }}>
                        <span>{p.name} · {p.batch.length} {p.batch.length === 1 ? "entrega" : "entregas"}
                          <small className="block font-normal opacity-80">{(["cash", "pix", "card"] as const).flatMap(m => {
                            const sum = p.batch.filter(o => o.delivery!.collection === m).reduce((s, o) => s + Math.round(o.total * 100), 0)
                            return sum ? [methods[m] + " " + money(sum / 100)] : []
                          }).join(" · ")}</small></span>
                        <strong className="whitespace-nowrap">{money(p.total / 100)}</strong>
                      </Button>)}
                    </div>
                  </div>}
                  {(dedicated || search || unpaid.length > 5) && <SearchField label="Buscar por número ou nome" value={search}
                    update={value => { setSearch(value); setSelected(""); setNotice(""); setError("") }} />}
                  <OrderList label="Pedidos a receber" orders={matches} selected={current?.id} amount={amountDue}
                    detail={o => o.delivery?.courierId && o.delivery.collection !== "prepaid"
                      ? "Acerto · " + (couriers.find(c => c.id === o.delivery!.courierId)?.name ?? "motoboy") : ""}
                    choose={id => { setSelected(id); setOtherId(""); setNotice(""); setError("") }} />
                  {current && <Modal aria-labelledby="receive-title" onCancel={e => busy ? e.preventDefault() : setSelected("")}>
                    <div className="grid gap-4">
                      <div className={modalHeading}>
                        <Typography variant="h2" id="receive-title">Receber #{current.number} · {current.customer}</Typography>
                        <CloseButton disabled={busy} onClick={() => setSelected("")} />
                      </div>
                      <Items order={current} />
                      <Payment unpaid={unpaid} couriers={couriers} key={active.id + ":" + current.id + ":" + current.revision + ":" + amountDue(current)} order={current} shiftId={active.id} submit={submit}
                        finishing={!!afterPay?.finish && current.id === afterPay.id && finishable(current)} />
                      {error && <p className="text-danger" role="alert">{error}</p>}
                      <ThermalPrint order={current} />
                      <OrderActions order={current} access={access} disabled={busy} open={action => { setSelected(""); correct(current, action) }} />
                    </div>
                  </Modal>}
                </>}
              </> : <p>Peça a {active.openedBy} ou a um gerente para registrar o pagamento.</p>}
          </>}
          {(!active || closing !== active.id) && otherOrders.length > 0 && <>
            <OrderList label={canOperate ? "Outros pedidos em andamento" : "Pedidos em andamento"} orders={otherOrders} selected={other?.id}
              detail={o => o.paid ? "Pago" : "A receber"} choose={id => { setOtherId(id); setSelected(""); setNotice(""); setError("") }} />
            {other && <Modal aria-labelledby="other-title" onCancel={() => setOtherId("")}>
              <div className="grid gap-4">
                <div className={modalHeading}>
                  <Typography variant="h2" id="other-title">Pedido #{other.number} · {other.customer}</Typography>
                  <CloseButton onClick={() => setOtherId("")} />
                </div>
                <p>{typeLabels[other.orderType]} · {money(other.total)} · {other.paid ? "Pago" : "A receber"}</p>
                <Items order={other} />
                <ThermalPrint order={other} />
                <OrderActions order={other} access={access} open={action => { setOtherId(""); correct(other, action) }} />
              </div>
            </Modal>}
          </>}
          {(!active || closing !== active.id) && refundable.length > 0 && <div className="grid gap-2 border-0 border-t border-solid border-rule pt-3">
            <OrderList label="Reembolsar pedido concluído" orders={refundable}
              amount={o => o.receipt?.remaining ?? 0} detail={() => "Até este valor, na forma original"}
              choose={id => { const order = refundable.find(o => o.id === id); if (order) correct(order, "refund") }} />
            {!active && <small className="text-muted">Abra o caixa para registrar reembolsos.</small>}
          </div>}
          {active && canOperate && <Button color={closing === active.id ? "inherit" : "error"} className="mt-2.5 justify-self-start" onClick={() => {
              setClosing(closing === active.id ? undefined : active.id)
              setError("")
              setNotice("")
            }}>{closing === active.id ? "Cancelar" : "Fechar caixa"}</Button>}
        </fieldset>
        {notice && <p className="mt-2.5 text-ok" role="status">{notice}</p>}
        {notice && settled && <div className="mt-2.5"><ThermalPrint order={settled} /></div>}
        {error && <p className="mt-2.5 text-danger" role="alert">{error}</p>}
        <small className="mt-5 block text-muted">Registro manual. Sem cobrança automática ou emissão fiscal.</small>
      </section>
      {drawer && <Statement key={drawer.id + ":" + drawer.correctionCount} drawer={drawer} orders={[...orders, ...finished]} blind={!access["cash.allShifts"] || closing === active?.id}
        edit={active && access["cash.correct"] && closing !== active.id ? { submit, disabled: busy || !online } : undefined} />}
    </div>
  </>
}
