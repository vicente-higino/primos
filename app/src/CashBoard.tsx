import SearchField from "./SearchField"
import type { Correct } from "./OrderCorrection"
import { canEditOrder } from "./review"
import { normalize } from "./search"
import { canCollect, type Courier } from "./delivery"
import { Statement, History } from "./ShiftStatement"
import { useState, type FormEvent } from "react"
import { recordCash } from "./api"
import { cents, methods, type CashCommand, type Drawer, type Method } from "./cash"
import type { RestaurantOrder } from "./domain"
import { canOperateShift, type Employee } from "./staff"
import { money } from "./ticketLabels"
import "./CashBoard.css"

type Submit = (command: CashCommand) => Promise<boolean>

function Amount({ label, value, update }: { label: string; value: string; update: (next: string) => void }) {
  return <label className="field-label">{label}
    <input required inputMode="decimal" placeholder="0,00" maxLength={15} value={value} onChange={e => update(e.target.value)} />
    {value && cents(value) === null && <span className="late">Use reais e até duas casas decimais.</span>}
  </label>
}

function Payment({ order, shiftId, submit, couriers }: { couriers: Courier[]; order: RestaurantOrder; shiftId: number; submit: Submit }) {
  const job = order.delivery
  if (job && job.collection !== "prepaid" && job.state === "delivered" && job.courierId) {
    const { collection, courierId, tendered } = job
    return <form onSubmit={e => {
      e.preventDefault()
      void submit({ action: "pay", revision: order.revision, orderId: order.id, method: collection, courierId, shiftId, tendered: tendered?.toFixed(2) })
    }}>
      <h3>Acerto · {couriers.find(c => c.id === courierId)?.name}</h3>
      <div className="cash-line"><b>{methods[collection]}</b><strong>{money(order.total)}</strong></div>
      {tendered !== null && <p>Recebido {money(tendered)} · Troco {money(tendered - order.total)}</p>}
      <p>{collection === "cash" ? "Confira o valor líquido repassado pelo motoboy." : "Confira o comprovante antes de registrar."}</p>
      <button className="primary">Confirmar acerto · {money(order.total)}</button>
    </form>
  }
  return <CounterPayment order={order} shiftId={shiftId} submit={submit} />
}

function CounterPayment({ order, shiftId, submit }: { order: RestaurantOrder; shiftId: number; submit: Submit }) {
  const [method, setMethod] = useState<Method>(order.preferredMethod ?? "cash")
  const [received, setReceived] = useState("")
  const tendered = cents(received)
  const change = (tendered ?? 0) - Math.round(order.total * 100)
  return <form onSubmit={e => {
    e.preventDefault()
    void submit({ action: "pay", revision: order.revision, shiftId, orderId: order.id, method, tendered: method === "cash" ? received : undefined })
  }}>
    <div className="cash-line"><b>Total do pedido</b><strong>{money(order.total)}</strong></div>
    <div className="stations" role="group" aria-label="Forma de pagamento">
      {(["cash", "pix", "card"] as const).map(key => <button key={key} type="button" aria-pressed={method === key}
        onClick={() => setMethod(key)}>{methods[key]}</button>)}
    </div>
    {method === "cash" ? <>
      <Amount label="Valor recebido (R$)" value={received} update={setReceived} />
      <div className="stations cash-shortcuts" role="group" aria-label="Preencher valor recebido">
        <button type="button" onClick={() => setReceived(order.total.toFixed(2).replace(".", ","))}>Valor exato</button>
        {[10, 20, 50, 100, 200].filter(value => value > order.total).slice(0, 3).map(value =>
          <button type="button" key={value} onClick={() => setReceived(String(value))}>R$ {value}</button>)}
      </div>
      {tendered !== null && <div role="status" className="cash-line"><b>{change < 0 ? "Falta" : "Troco"}</b><strong>{money(Math.abs(change) / 100)}</strong></div>}
    </> : <p>Confirme o recebimento {method === "pix" ? "no banco" : "na maquininha"} antes de registrar.</p>}
    <button disabled={method === "cash" && (tendered === null || change < 0)} className="primary">Registrar {methods[method]} · {money(order.total)}</button>
  </form>
}

function CloseShift({ drawer, submit }: { drawer: Drawer; submit: Submit }) {
  const [counted, setCounted] = useState("")
  const value = cents(counted)
  return <form onSubmit={e => {
    e.preventDefault()
    void submit({ action: "close", counted, shiftId: drawer.id, paymentCount: drawer.receipts.length, correctionCount: drawer.correctionCount })
  }}>
    <h2>Fechar caixa #{drawer.id}</h2>
    <Amount label="Dinheiro contado (R$)" value={counted} update={setCounted} />
    {value !== null && <div className="cash-line"><b>Diferença</b><strong>{money(value / 100 - drawer.expected)}</strong></div>}
    <button className="primary" disabled={value === null}>Confirmar fechamento</button>
  </form>
}

export default function CashBoard({ dedicated, couriers, orders, drawer, online, staff, initialOrder, correct }: {
  correct: Correct
  dedicated?: boolean; couriers: Courier[]; orders: RestaurantOrder[]; drawer: Drawer | null; online: boolean; staff: Employee; initialOrder: string
}) {
  const [history, setHistory] = useState(false)
  const [search, setSearch] = useState("")
  const [selected, setSelected] = useState(initialOrder)
  const [opening, setOpening] = useState("")
  const [closing, setClosing] = useState<number>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  const unpaid = orders.filter(order => !order.paid && canCollect(order.delivery))
  const matches = unpaid.filter(order => normalize("#" + order.number + " " + order.customer).includes(normalize(search)))
  const current = unpaid.find(order => order.id === selected)
  const active = drawer && !drawer.closedAt ? drawer : null
  const canOperate = active && canOperateShift(staff, active.openedBy)
  const otherOrders = orders.filter(order => canEditOrder(order, staff.role === "manager")
    && (!canOperate || order.paid || !canCollect(order.delivery)))
  const [otherId, setOtherId] = useState("")
  const other = otherOrders.find(order => order.id === otherId)
  async function submit(command: CashCommand) {
    if (busy || !online) return false
    setError("")
    setNotice("")
    setBusy(true)
    try {
      await recordCash(command)
      setClosing(undefined)
      if (command.action === "pay") {
        setNotice("Pagamento registrado · #" + current?.number)
        setSearch("")
        setSelected("")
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
    <div className="heading"><h1>Histórico de turnos</h1><button onClick={() => setHistory(false)}>Voltar ao caixa</button></div>
    <History manager={staff.role === "manager"} online={online} />
  </>
  return <>
    <div className="heading"><h1>Caixa</h1><strong>{active ? "Aberto · " + active.openedBy : "Fechado"}</strong>
      <button disabled={busy || !online} onClick={() => { setHistory(true); setClosing(undefined) }}>Histórico de turnos</button>
    </div>
    <div className="cash-layout" onKeyDown={event => {
      if (event.key === "Enter" && event.target instanceof HTMLInputElement) event.preventDefault()
    }}>
      <section>
        <fieldset disabled={!online || busy}>
          {!active ? <form onSubmit={open}>
            <h2>Abrir caixa</h2>
            <Amount label="Fundo inicial (R$)" value={opening} update={setOpening} />
            <button disabled={cents(opening) === null} className="primary">Abrir caixa</button>
          </form> : <>
            {closing === active.id ? <CloseShift key={active.receipts.length + ":" + active.correctionCount} drawer={active} submit={submit} />
              : canOperate ? <>
                <h2>Receber pedido</h2>
                {!unpaid.length ? <p>Nenhum recebimento disponível no caixa.</p> : <>
                  {(dedicated || search || unpaid.length > 5) && <SearchField label="Buscar por número ou nome" value={search}
                    update={value => { setSearch(value); setSelected(""); setNotice(""); setError("") }} />}
                  {dedicated ? <>
                    <div className="unpaid-orders">
                      {matches.map(order => <button type="button" key={order.id} aria-pressed={order.id === selected}
                        onClick={() => { setSelected(order.id); setOtherId(""); setNotice(""); setError("") }}>
                        <span>#{order.number} · {order.customer}</span><strong>{money(order.total)}</strong>
                      </button>)}
                      {!matches.length && <p>Nenhum pedido encontrado.</p>}
                    </div>
                  </> : <label className="field-label">Pedido em aberto
                    <select value={current?.id ?? ""} onChange={e => { setSelected(e.target.value); setOtherId(""); setNotice(""); setError("") }}>
                      <option value="">{matches.length ? "Selecione um pedido" : "Nenhum pedido encontrado"}</option>
                      {matches.map(o => <option key={o.id} value={o.id}>#{o.number} · {o.customer} · {money(o.total)}</option>)}
                    </select>
                  </label>}
                  {current && canEditOrder(current, staff.role === "manager") &&
                    <button onClick={() => correct(current, "edit")}>Editar pedido</button>}
                  {current && <Payment couriers={couriers} key={active.id + ":" + current.id + ":" + current.revision} order={current} shiftId={active.id} submit={submit} />}
                </>}
              </> : <p>Peça a {active.openedBy} ou a um gerente para registrar o pagamento.</p>}
          </>}
          {(!active || closing !== active.id) && otherOrders.length > 0 && <>
            <label className="field-label">{canOperate ? "Outros pedidos em andamento" : "Pedidos em andamento"}
              <select value={other?.id ?? ""} onChange={e => { setOtherId(e.target.value); setSelected(""); setNotice(""); setError("") }}>
                <option value="">Selecione para editar</option>
                {otherOrders.map(o => <option key={o.id} value={o.id}>#{o.number} · {o.customer} · {money(o.total)}{o.paid ? " · Pago" : ""}</option>)}
              </select>
            </label>
            {other && <button onClick={() => correct(other, "edit")}>Editar pedido #{other.number}</button>}
          </>}
          {active && canOperate && <button className={closing === active.id ? "" : "close-shift caution"} onClick={() => {
              setClosing(closing === active.id ? undefined : active.id)
              setError("")
              setNotice("")
            }}>{closing === active.id ? "Cancelar" : "Fechar caixa"}</button>}
        </fieldset>
        {notice && <p className="ready" role="status">{notice}</p>}
        {error && <p className="late" role="alert">{error}</p>}
        <small>Registro manual. Sem cobrança automática ou emissão fiscal.</small>
      </section>
      {drawer && <Statement key={drawer.id + ":" + drawer.correctionCount} drawer={drawer}
        edit={active && staff.role === "manager" && closing !== active.id ? { submit, disabled: busy || !online } : undefined} />}
    </div>
  </>
}
