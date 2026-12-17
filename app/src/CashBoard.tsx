import { useState, type FormEvent } from "react"
import { recordCash } from "./api"
import { cents, methods, type CashCommand, type Drawer, type Method } from "./cash"
import type { RestaurantOrder } from "./domain"
import type { Employee } from "./staff"
import { money } from "./ticketLabels"
import "./CashBoard.css"

const time = (value: string) => new Date(value).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })
type Submit = (command: CashCommand) => Promise<boolean>

function Amount({ label, value, update }: { label: string; value: string; update: (next: string) => void }) {
  return <label className="field-label">{label}
    <input required inputMode="decimal" placeholder="0,00" maxLength={15} value={value} onChange={e => update(e.target.value)} />
    {value && cents(value) === null && <span className="late">Use reais e até duas casas decimais.</span>}
  </label>
}

function Payment({ order, shiftId, submit }: { order: RestaurantOrder; shiftId: number; submit: Submit }) {
  const [method, setMethod] = useState<Method>("cash")
  const [received, setReceived] = useState("")
  const tendered = cents(received)
  const change = (tendered ?? 0) - Math.round(order.total * 100)
  return <form onSubmit={e => {
    e.preventDefault()
    void submit({ action: "pay", shiftId, orderId: order.id, method, tendered: method === "cash" ? received : undefined })
  }}>
    <div className="cash-line"><b>Total do pedido</b><strong>{money(order.total)}</strong></div>
    <div className="stations" role="group" aria-label="Forma de pagamento">
      {(["cash", "pix", "card"] as const).map(key => <button key={key} type="button" aria-pressed={method === key}
        onClick={() => setMethod(key)}>{methods[key]}</button>)}
    </div>
    {method === "cash" ? <>
      <Amount label="Valor recebido (R$)" value={received} update={setReceived} />
      {tendered !== null && <div className="cash-line"><b>{change < 0 ? "Falta" : "Troco"}</b><strong>{money(Math.abs(change) / 100)}</strong></div>}
    </> : <p>Confirme o recebimento {method === "pix" ? "no banco" : "na maquininha"} antes de registrar.</p>}
    <button disabled={method === "cash" && (tendered === null || change < 0)} className="primary">Registrar {methods[method]} · {money(order.total)}</button>
  </form>
}

function Statement({ drawer }: { drawer: Drawer }) {
  return <section className="statement">
    <h2>{drawer.closedAt ? "Último fechamento" : "Resumo do turno"} #{drawer.id}</h2>
    <p>Aberto por {drawer.openedBy} · {time(drawer.openedAt)}</p>
    <dl>
      <div><dt>Fundo inicial</dt><dd>{money(drawer.opening)}</dd></div>
      {(["cash", "pix", "card"] as const).map(key => <div key={key}><dt>{methods[key]}</dt><dd>{money(drawer.totals[key])}</dd></div>)}
      <div className="cash-balance"><dt>Dinheiro esperado</dt><dd>{money(drawer.expected)}</dd></div>
      {drawer.counted !== null && <div><dt>Dinheiro contado</dt><dd>{money(drawer.counted)}</dd></div>}
      {drawer.difference !== null && <div className={drawer.difference ? "late" : "ready"}><dt>Diferença</dt><dd>{money(drawer.difference)}</dd></div>}
    </dl>
    {drawer.closedAt && <p>Fechado por {drawer.closedBy} · {time(drawer.closedAt)}</p>}
    <h3>Recebimentos ({drawer.receipts.length})</h3>
    {!drawer.receipts.length && <p>Nenhum recebimento registrado.</p>}
    {drawer.receipts.map(row => <div key={row.id} className="cash-line">
      <div>#{row.number} · {methods[row.method]}<small>{time(row.paidAt)}</small>
        {row.method === "cash" && <small>Recebido {money(row.tendered)} · Troco {money(row.tendered - row.amount)}</small>}
      </div>
      <b>{money(row.amount)}</b>
    </div>)}
  </section>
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

export default function CashBoard({ orders, drawer, online, staff, initialOrder }: {
  orders: RestaurantOrder[]; drawer: Drawer | null; online: boolean; staff: Employee; initialOrder: string
}) {
  const [selected, setSelected] = useState(initialOrder)
  const [opening, setOpening] = useState("")
  const [closing, setClosing] = useState<number>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  const unpaid = orders.filter(order => !order.paid)
  const current = unpaid.find(order => order.id === selected)
  const active = drawer && !drawer.closedAt ? drawer : null
  const owner = active?.openedBy === staff.login
  async function submit(command: CashCommand) {
    setError("")
    setNotice("")
    setBusy(true)
    try {
      await recordCash(command)
      setClosing(undefined)
      if (command.action === "pay") {
        setNotice("Pagamento registrado · #" + current?.number)
        setSelected("")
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
  return <>
    <div className="heading"><h1>Caixa</h1><strong>{active ? "Aberto · " + active.openedBy : "Fechado"}</strong></div>
    <div className="cash-layout">
      <section>
        <fieldset disabled={!online || busy}>
          {!active ? <form onSubmit={open}>
            <h2>Abrir caixa</h2>
            <Amount label="Fundo inicial (R$)" value={opening} update={setOpening} />
            <button disabled={cents(opening) === null} className="primary">Abrir caixa</button>
          </form> : <>
            {closing === active.id ? <CloseShift key={active.receipts.length + ":" + active.correctionCount} drawer={active} submit={submit} />
              : owner ? <>
                <h2>Receber pedido</h2>
                {!unpaid.length ? <p>Todos os pedidos estão pagos.</p> : <>
                  <label className="field-label">Pedido em aberto
                    <select value={current?.id ?? ""} onChange={e => { setSelected(e.target.value); setNotice(""); setError("") }}>
                      <option value="">Selecione um pedido</option>
                      {unpaid.map(o => <option key={o.id} value={o.id}>#{o.number} · {o.customer} · {money(o.total)}</option>)}
                    </select>
                  </label>
                  {current && <Payment key={active.id + ":" + current.id} order={current} shiftId={active.id} submit={submit} />}
                </>}
              </> : <p>Somente {active.openedBy} pode registrar pagamentos neste turno.</p>}
            {(owner || staff.role === "manager") && <button onClick={() => {
              setClosing(closing === active.id ? undefined : active.id)
              setError("")
              setNotice("")
            }}>{closing === active.id ? "Cancelar" : "Fechar caixa"}</button>}
          </>}
        </fieldset>
        {notice && <p className="ready" role="status">{notice}</p>}
        {error && <p className="late" role="alert">{error}</p>}
        <small>Registro manual. Sem cobrança automática ou emissão fiscal.</small>
      </section>
      {drawer && <Statement drawer={drawer} />}
    </div>
  </>
}
