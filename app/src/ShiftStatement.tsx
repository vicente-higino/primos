import SearchField from "./SearchField"
import { useEffect, useState } from "react"
import { shiftHistory } from "./api"
import { cents, methods, type CashCommand, type Drawer, type MovementKind, type Receipt } from "./cash"
import { money } from "./ticketLabels"

const time = (value: string) => new Date(value).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })
const labels = { deposit: "Suprimento", withdrawal: "Sangria" }

type Edit = { submit: (command: CashCommand) => Promise<boolean>; disabled: boolean }

function Correction({ drawer, edit, receipt, cancel }: {
  drawer: Drawer; edit: Edit; receipt?: Receipt; cancel: () => void
}) {
  const [kind, setKind] = useState<MovementKind>("withdrawal")
  const [amount, setAmount] = useState("")
  const [reason, setReason] = useState("")
  const units = receipt ? Math.round(receipt.amount * 100) : cents(amount)
  const impact = receipt && receipt.method !== "cash" ? 0 : (units ?? 0) * (!receipt && kind === "deposit" ? 1 : -1)
  const projected = Math.round(drawer.expected * 100) + impact
  const valid = reason.trim() && (receipt || (units !== null && units > 0)) && projected >= 0
  return <form className="cash-correction" onSubmit={async event => {
    event.preventDefault()
    if (!valid || edit.disabled) return
    const common = { shiftId: drawer.id, correctionCount: drawer.correctionCount, reason }
    const ok = await edit.submit(receipt
      ? { ...common, action: "reverse", paymentId: receipt.id, completed: receipt.completed }
      : { ...common, action: "move", amount, kind })
    if (ok) cancel()
  }}>
    {receipt ? <>
      <b>Estornar #{receipt.number} · {methods[receipt.method]} · {money(receipt.amount)}</b>
      <p>{receipt.completed ? "O pedido continuará finalizado e não poderá receber outro pagamento." : "O pedido voltará a ficar em aberto para pagamento."} O estorno é apenas um registro local. Confira a devolução separadamente.</p>
    </> : <>
      <div className="stations" role="group" aria-label="Tipo de movimentação">
        {(["withdrawal", "deposit"] as const).map(key => <button type="button" key={key}
          aria-pressed={kind === key} onClick={() => setKind(key)}>{labels[key]}</button>)}
      </div>
      <label className="field-label">{kind === "deposit" ? "Entrada de dinheiro (R$)" : "Retirada de dinheiro (R$)"}
        <input required inputMode="decimal" placeholder="0,00" value={amount} maxLength={15} onChange={e => setAmount(e.target.value)} />
      </label>
      {amount && (!units || units < 0) && <span className="late">Informe um valor positivo em reais.</span>}
    </>}
    <label className="field-label">Motivo<input required maxLength={240} value={reason} onChange={e => setReason(e.target.value)} /></label>
    {projected < 0 ? <strong className="late">Dinheiro insuficiente no caixa.</strong>
      : <div className="cash-line">Dinheiro após a operação <b>{money(projected / 100)}</b></div>}
    <div className="stations">
      <button type="button" onClick={cancel}>Cancelar</button>
      <button className="primary" disabled={!valid || edit.disabled}>
        {receipt ? "Confirmar estorno" : "Confirmar " + labels[kind].toLowerCase()}
      </button>
    </div>
  </form>
}

export function Statement({ drawer, edit, historical }: { drawer: Drawer; edit?: Edit; historical?: boolean }) {
  const [target, setTarget] = useState<number | "move">()
  const [search, setSearch] = useState("")
  const receipts = drawer.receipts.filter(row => ("#" + row.number).includes(search.trim()))
  const cancel = () => setTarget(undefined)
  const effective = drawer.receipts.filter(r => !r.reversal)
  const count = effective.length
  const collected = new Map<string, number>()
  for (const row of effective) {
    if (!row.courier) continue
    const key = row.courier + " · " + methods[row.method]
    collected.set(key, (collected.get(key) ?? 0) + Math.round(row.amount * 100))
  }
  return <section className="statement" tabIndex={-1}>
    {historical && <a className="return-to-shifts" href={"#turno-" + drawer.id}>Voltar à lista de turnos</a>}
    <h2>{historical ? "Turno" : drawer.closedAt ? "Último fechamento" : "Resumo do turno"} #{drawer.id}</h2>
    <p>Aberto por {drawer.openedBy} · {time(drawer.openedAt)}</p>
    <dl>
      <div><dt>Fundo inicial</dt><dd>{money(drawer.opening)}</dd></div>
      {(["cash", "pix", "card"] as const).map(key => <div key={key}><dt>{methods[key]}</dt><dd>{money(drawer.totals[key])}</dd></div>)}
      {drawer.movements.length > 0 && <>
        <div><dt>Suprimentos</dt><dd>{money(drawer.deposits)}</dd></div>
        <div><dt>Sangrias</dt><dd>− {money(drawer.withdrawals)}</dd></div>
      </>}
      <div className="cash-balance"><dt>Dinheiro esperado</dt><dd>{money(drawer.expected)}</dd></div>
      {drawer.counted !== null && <div><dt>Dinheiro contado</dt><dd>{money(drawer.counted)}</dd></div>}
      {drawer.difference !== null && <div className={drawer.difference ? "late" : "ready"}><dt>Diferença</dt><dd>{money(drawer.difference)}</dd></div>}
    </dl>
    {drawer.closedAt && <p>Fechado por {drawer.closedBy} · {time(drawer.closedAt)}</p>}
    {edit && (target === "move"
      ? <Correction drawer={drawer} edit={edit} cancel={cancel} />
      : <button disabled={edit.disabled || target !== undefined} onClick={() => setTarget("move")}>Sangria ou suprimento</button>)}
    {drawer.movements.length > 0 && <h3>Movimentações</h3>}
    {drawer.movements.map(row => <div key={row.id} className="cash-line">
      <div>{labels[row.kind]} · {row.reason}<small>{row.actor} · {time(row.createdAt)}</small></div>
      <b>{row.kind === "withdrawal" ? "−" : "+"} {money(row.amount)}</b>
    </div>)}
    {drawer.refunds.length > 0 && <h3>Reembolsos manuais</h3>}
    {drawer.refunds.map((r, index) => <div key={index} className="cash-line">
      <div>#{r.number} · {methods[r.method]} · {r.reason}<small>{r.actor} · {time(r.at)}</small></div><b>− {money(r.amount)}</b>
    </div>)}
    {collected.size > 0 && <>
      <h3>Acertos por motoboy</h3>
      {[...collected].map(([label, amount]) => <div className="cash-line" key={label}>
        <span>{label}</span><b>{money(amount / 100)}</b>
      </div>)}
    </>}
    <h3>Recebimentos ({count})</h3>
    {!drawer.receipts.length && <p>Nenhum recebimento registrado.</p>}
    {(drawer.receipts.length > 5 || search) && target === undefined &&
      <SearchField label="Buscar recebimento por pedido" value={search} update={setSearch} />}
    {search && !receipts.length && <p role="status">Nenhum recebimento encontrado.</p>}
    {receipts.map(row => <div key={row.id}>
      <div className="cash-line">
        <div>#{row.number} · {methods[row.method]}{row.courier && " · " + row.courier}<small>{drawer.openedBy} · {time(row.paidAt)}</small>
          {row.method === "cash" && <small>Recebido {money(row.tendered)} · Troco {money(row.tendered - row.amount)}</small>}
        </div>
        {row.reversal ? <s>{money(row.amount)}</s> : <b>{money(row.amount)}</b>}
        {row.reversal ? <div className="reversed">Estornado · {row.reversal.reason}<small>{row.reversal.actor} · {time(row.reversal.at)}</small></div>
          : row.refunded ? <small>Com reembolso</small> : edit && target !== row.id && <button className="caution" disabled={edit.disabled || target !== undefined}
            aria-label={"Estornar pedido " + row.number} onClick={() => setTarget(row.id)}>Estornar</button>}
      </div>
      {edit && target === row.id && !row.reversal && <Correction key={String(row.completed)} drawer={drawer} receipt={row} edit={edit} cancel={cancel} />}
    </div>)}
  </section>
}

export function History({ manager, online }: { manager: boolean; online: boolean }) {
  const [shifts, setShifts] = useState<Drawer[]>([])
  const [more, setMore] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [selected, setSelected] = useState<number>()
  useEffect(() => {
    let stopped = false
    if (online) void load(undefined, () => stopped)
    return () => { stopped = true }
  }, [online])
  async function load(before?: number, stopped = () => false) {
    setBusy(true)
    setFailed(false)
    try {
      const result = await shiftHistory(before)
      if (stopped()) return
      setShifts(previous => before ? [...previous, ...result.shifts] : result.shifts)
      setMore(result.more)
      if (!before) setSelected(result.shifts[0]?.id)
    } catch {
      if (!stopped()) setFailed(true)
    } finally { if (!stopped()) setBusy(false) }
  }
  const active = shifts.find(row => row.id === selected)
  return <div className="cash-layout">
    <section>
      <h2>{manager ? "Turnos fechados" : "Meus turnos fechados"}</h2>
      <button disabled={!online || busy} onClick={() => void load()}>Atualizar histórico</button>
      {failed && <p role="alert" className="late">Não foi possível carregar o histórico. Tente novamente.</p>}
      {busy && <p role="status">Carregando…</p>}
      {!failed && !busy && !shifts.length && <p>Nenhum turno fechado.</p>}
      {shifts.map(row => <button key={row.id} className="shift-row" id={"turno-" + row.id} aria-pressed={row.id === selected}
        onClick={() => {
          setSelected(row.id)
          if (window.matchMedia("(max-width: 760px)").matches) requestAnimationFrame(() => {
            const detail = document.querySelector<HTMLElement>(".statement")
            detail?.focus({ preventScroll: true })
            detail?.scrollIntoView()
          })
        }}>
        <span>#{row.id} · {row.openedBy}<small>{time(row.openedAt)}</small></span>
        <span>{money(row.counted ?? 0)}<small className={row.difference ? "late" : ""}>Diferença {money(row.difference ?? 0)}</small></span>
      </button>)}
      {more && <button disabled={!online || busy} onClick={() => void load(shifts.at(-1)?.id)}>Carregar anteriores</button>}
    </section>
    {active && <Statement key={active.id} drawer={active} historical />}
  </div>
}
