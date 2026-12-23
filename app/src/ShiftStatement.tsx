import ThermalPrint, { ClosingPrint } from "./ThermalPrint"
import SearchField from "./SearchField"
import { useEffect, useState } from "react"
import { receiptItems, shiftHistory } from "./api"
import { cashSettles, cents, courierTotals, type CashCommand, type Drawer, type MovementKind, type Receipt } from "./cash"
import CashInput from "./CashInput"
import { MethodDetails, MethodPicker, paidWith, payingIssue } from "./PaymentFields"
import { usePayments } from "./usePayments"
import { money } from "./ticketLabels"
import { TicketLine } from "./Ingredients"
import type { OrderLine, RestaurantOrder } from "./domain"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { CloseButton, Field, FilterButton, FilterGroup, Modal, Loading } from "./ui"
import { cashLayout, ledgerLine, modalHeading, panel } from "./styles"

const note = "block font-normal text-muted mt-1"

const time = (value: string) => new Date(value).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })
const labels = { deposit: "Suprimento", withdrawal: "Sangria" }

const itemList = "m-0 max-h-[30dvh] overflow-auto overscroll-contain border-0 border-y border-solid border-rule p-0 py-2"

function Lines({ lines, demo }: { lines: OrderLine[]; demo: boolean }) {
  return <ul className={itemList} aria-label="Itens do pedido">{lines.map(l => <TicketLine key={l.id} line={l} demo={demo} />)}</ul>
}

/** Items and print button of a receipt's order that is no longer in the live list, read from the server. */
function StoredItems({ id }: { id: number }) {
  const [items, setItems] = useState<{ lines: OrderLine[]; demo: boolean; order?: RestaurantOrder } | "loading" | "failed">("loading")
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const request = new AbortController()
    receiptItems(id, request.signal).then(setItems, () => { if (!request.signal.aborted) setItems("failed") })
    return () => request.abort()
  }, [id, attempt])
  if (items === "loading") return <Loading row>Carregando itens…</Loading>
  if (items === "failed") return <div className="flex flex-wrap items-center justify-between gap-3">
    <p role="alert" className="text-danger">Não foi possível carregar os itens.</p>
    <Button onClick={() => { setItems("loading"); setAttempt(n => n + 1) }}>Tentar novamente</Button>
  </div>
  return <>
    <Lines lines={items.lines} demo={items.demo} />
    {items.order && <ThermalPrint order={items.order} />}
  </>
}

type Edit = { submit: (command: CashCommand, summary: string) => Promise<boolean>; disabled: boolean
  /** The last refusal, shown inside the open receipt because it covers the board. */
  error: string; clearError: () => void }

const correctionForm = "my-2.5 grid gap-3 border-0 border-s-4 border-solid border-accent bg-[#f4f6f1] p-3.5 max-[760px]:p-2.5"

/** The money was right and only the method was recorded wrong. The original receipt stays, reversed and linked to the new one. */
function MethodCorrection({ drawer, edit, receipt, order, cancel }: { drawer: Drawer; edit: Edit; receipt: Receipt; order?: RestaurantOrder; cancel: () => void }) {
  const { config, methodsFor } = usePayments()
  // Older orders are not on this screen, so the server alone checks where their method applies. A repayment has no order.
  const options = (order ? methodsFor(order) : config.methods.filter(m => m.active)).filter(m => (receipt.orderId || m.category !== "customerCredit")
    // The same method again only makes sense to correct its terminal.
    && (m.id !== receipt.method || m.terminals.length > 1))
  const [chosen, setChosen] = useState("")
  const picked = options.find(m => m.id === chosen)
  const method = picked?.id
  const [paying, setPaying] = useState<{ terminalId?: string; confirmed?: boolean }>({})
  const [received, setReceived] = useState({ value: "", confirmed: false })
  const [reason, setReason] = useState("")
  const due = Math.round(receipt.amount * 100)
  const same = method === receipt.method && paidWith(picked!, paying).terminalId === receipt.terminalId
  const target = picked && [picked.name, picked.terminals.find(t => t.id === paidWith(picked, paying).terminalId)?.name].filter(Boolean).join(" · ")
  const source = [receipt.methodName, receipt.terminal].filter(Boolean).join(" · ")
  const valid = method && !same && !payingIssue(picked, paying) && reason.trim() && (method !== "cash" || cashSettles(due, received))
  return <form className={correctionForm} onSubmit={async event => {
    event.preventDefault()
    if (!valid || edit.disabled) return
    if (await edit.submit({ action: "replace", shiftId: drawer.id, correctionCount: drawer.correctionCount, paymentId: receipt.id, ...paidWith(picked!, paying), reason,
      tendered: method === "cash" ? received.value : undefined },
    `#${receipt.number} · ${source} → ${target} · ${money(receipt.amount)}`)) cancel()
  }}>
    <MethodPicker label={`Era ${source}. Forma correta`} methods={options} value={chosen} change={id => { setChosen(id); setPaying({}) }} />
    {picked && <MethodDetails method={picked} value={paying} update={setPaying} />}
    {method === "cash" && <CashInput due={due} entry={received} update={setReceived} />}
    <Field label="Motivo" required value={reason} input={{ maxLength: 240 }} onChange={e => setReason(e.target.value)} />
    {method && <div className={ledgerLine}><span>{source} → <b>{target}</b></span><strong>{money(receipt.amount)}</strong></div>}
    {edit.error && <p role="alert" className="text-danger">{edit.error}</p>}
    <div className="flex flex-wrap gap-3 [&_button]:flex-auto max-[760px]:[&_button]:basis-full">
      <Button type="button" onClick={cancel}>Cancelar</Button>
      <Button type="submit" variant="contained" color="primary" disabled={!valid || edit.disabled}>Confirmar correção</Button>
    </div>
  </form>
}

function Correction({ drawer, edit, receipt, blind, cancel }: {
  drawer: Drawer; edit: Edit; receipt?: Receipt; blind?: boolean; cancel: () => void
}) {
  const [kind, setKind] = useState<MovementKind>("withdrawal")
  const [amount, setAmount] = useState("")
  const [reason, setReason] = useState("")
  const units = receipt ? Math.round(receipt.amount * 100) : cents(amount)
  const impact = receipt && receipt.method !== "cash" ? 0 : (units ?? 0) * (!receipt && kind === "deposit" ? 1 : -1)
  // Unknown during a blind count. The server still refuses to take out more than there is.
  const projected = drawer.expected === null ? null : Math.round(drawer.expected * 100) + impact
  const short = projected !== null && projected < 0
  const valid = reason.trim() && (receipt || (units !== null && units > 0)) && !short
  return <form className={correctionForm} onSubmit={async event => {
    event.preventDefault()
    if (!valid || edit.disabled) return
    const common = { shiftId: drawer.id, correctionCount: drawer.correctionCount, reason }
    const ok = await edit.submit(receipt
      ? { ...common, action: "reverse", paymentId: receipt.id, completed: receipt.completed }
      : { ...common, action: "move", amount, kind },
    receipt ? `#${receipt.number} · ${receipt.methodName} ${money(receipt.amount)}` : `${labels[kind]} · ${money((units ?? 0) / 100)}`)
    if (ok) cancel()
  }}>
    {receipt ? <>
      <b>Estornar #{receipt.number} · {receipt.methodName} · {money(receipt.amount)}</b>
      <p>{!receipt.orderId ? "A dívida do cliente voltará a contar este valor." : receipt.completed ? "O pedido continuará finalizado e não poderá receber outro pagamento." : "O pedido voltará a ficar em aberto para pagamento."} Só registro local.</p>
    </> : <>
      <FilterGroup label="Tipo de movimentação" className="gap-3">
        {(["withdrawal", "deposit"] as const).map(key => <FilterButton type="button" key={key} className="flex-auto max-[760px]:basis-full"
          pressed={kind === key} onClick={() => setKind(key)}>{labels[key]}</FilterButton>)}
      </FilterGroup>
      <Field label={kind === "deposit" ? "Entrada de dinheiro (R$)" : "Retirada de dinheiro (R$)"} required placeholder="0,00" value={amount}
        input={{ inputMode: "decimal", maxLength: 15 }} onChange={e => setAmount(e.target.value)}
        error={!!amount && (!units || units < 0)} hint={!!amount && (!units || units < 0) && "Informe um valor positivo em reais."} />
    </>}
    <Field label="Motivo" required value={reason} input={{ maxLength: 240 }} onChange={e => setReason(e.target.value)} />
    {short ? <strong className="text-danger">Dinheiro insuficiente no caixa.</strong>
      : !blind && projected !== null && <div className={ledgerLine}>Dinheiro após a operação <b>{money(projected / 100)}</b></div>}
    {receipt && edit.error && <p role="alert" className="text-danger">{edit.error}</p>}
    <div className="flex flex-wrap gap-3 [&_button]:flex-auto max-[760px]:[&_button]:basis-full">
      <Button type="button" onClick={cancel}>Cancelar</Button>
      <Button type="submit" variant="contained" color="primary" disabled={!valid || edit.disabled}>
        {receipt ? "Confirmar estorno" : "Confirmar " + labels[kind].toLowerCase()}
      </Button>
    </div>
  </form>
}

export function Statement({ drawer, edit, historical, blind: counting, orders = [] }: {
  drawer: Drawer; edit?: Edit; historical?: boolean; orders?: RestaurantOrder[]
  /** Keep the cash that should be in the drawer out of sight until the shift is closed. */
  blind?: boolean
}) {
  const blind = (counting || drawer.expected === null) && !drawer.closedAt
  const [target, setTarget] = useState<number | "move" | "method">()
  const [search, setSearch] = useState("")
  const receipts = drawer.receipts.filter(row => ("#" + row.number).includes(search.trim()))
  const cancel = () => setTarget(undefined)
  const [opened, setOpened] = useState<number>()
  const open = drawer.receipts.find(row => row.id === opened)
  const paid = open && orders.find(o => o.id === open.orderId)
  const close = () => { setOpened(undefined); setTarget(undefined) }
  const effective = drawer.receipts.filter(r => !r.reversal)
  const count = effective.length
  const couriers = courierTotals(drawer.receipts)
  const [courier, setCourier] = useState<string>()
  const listed = courier ? receipts.filter(r => r.courier === courier) : receipts
  const row = (tone = "") => `${ledgerLine} ${tone}`
  return <section className={`${panel} scroll-mt-3`} id="statement" tabIndex={-1}>
    {historical && <a className="mb-3.5 hidden min-h-12 items-center font-semibold text-ok max-[760px]:flex" href={"#turno-" + drawer.id}>Voltar à lista de turnos</a>}
    <Typography variant="h2">{historical ? "Turno" : drawer.closedAt ? "Último fechamento" : "Resumo do turno"} #{drawer.id}</Typography>
    <p className="mt-2.5">Aberto por {drawer.openedBy} · {time(drawer.openedAt)}</p>
    <dl className="my-3 [&_dd]:m-0 [&_dd]:font-bold">
      <div className={row()}><dt>Fundo inicial</dt><dd>{money(drawer.opening)}</dd></div>
      {drawer.methods.filter(m => !blind || m.method !== "cash").map(m => <div className={row()} key={m.method}><dt>{m.name}</dt><dd>{money(m.amount)}</dd></div>)}
      {drawer.repaid > 0 && <div className={row()}><dt>Pagamentos de fiado, já somados acima</dt><dd>{money(drawer.repaid)}</dd></div>}
      {drawer.movements.length > 0 && <>
        <div className={row()}><dt>Suprimentos</dt><dd>{money(drawer.deposits)}</dd></div>
        <div className={row()}><dt>Sangrias</dt><dd>− {money(drawer.withdrawals)}</dd></div>
      </>}
      <div className={row("border-current text-[1.25rem]")}><dt>Dinheiro esperado</dt><dd>{blind || drawer.expected === null ? "Após o fechamento" : money(drawer.expected)}</dd></div>
      {drawer.counted !== null && <div className={row()}><dt>Dinheiro contado</dt><dd>{money(drawer.counted)}</dd></div>}
      {drawer.difference !== null && <div className={row(drawer.difference ? "text-danger" : "text-ok")}><dt>Diferença</dt><dd>{money(drawer.difference)}</dd></div>}
    </dl>
    {drawer.closedAt && <p className="mt-2.5">Fechado por {drawer.closedBy} · {time(drawer.closedAt)}</p>}
    {drawer.closedAt && <div className="my-3"><ClosingPrint drawer={drawer} /></div>}
    {edit && (target === "move"
      ? <Correction drawer={drawer} edit={edit} blind={blind} cancel={cancel} />
      : <Button className="my-3" disabled={edit.disabled || target !== undefined} onClick={() => setTarget("move")}>Sangria ou suprimento</Button>)}
    {drawer.movements.length > 0 && <h3>Movimentações</h3>}
    {drawer.movements.map(row => <div key={row.id} className={ledgerLine}>
      <div>{labels[row.kind]} · {row.reason}<small className={note}>{row.actor} · {time(row.createdAt)}</small></div>
      <b>{row.kind === "withdrawal" ? "−" : "+"} {money(row.amount)}</b>
    </div>)}
    {drawer.refunds.length > 0 && <h3>Reembolsos manuais</h3>}
    {drawer.refunds.map((r, index) => <div key={index} className={ledgerLine}>
      <div>#{r.number} · {r.name} · {r.reason}<small className={note}>{r.actor} · {time(r.at)}</small></div><b>− {money(r.amount)}</b>
    </div>)}
    {couriers.length > 0 && <>
      <h3>Acertos por motoboy</h3>
      <div role="group" aria-label="Filtrar recebimentos por motoboy" className="grid gap-1.5">
        {couriers.map(row => <Button key={row.courier} type="button" aria-pressed={row.courier === courier}
          className="flex min-h-14 items-center justify-between gap-3 text-left [overflow-wrap:anywhere] aria-pressed:border-ok aria-pressed:bg-ok aria-pressed:text-white"
          onClick={() => setCourier(row.courier === courier ? undefined : row.courier)}>
          <span>{row.courier} · {row.count} {row.count === 1 ? "entrega" : "entregas"}
            <small className="block font-normal opacity-80">{Object.values(row.methods).map(m => m.name + " " + money(m.amount / 100)).join(" · ")}</small></span>
          <strong className="whitespace-nowrap">{money(row.total / 100)}</strong>
        </Button>)}
      </div>
    </>}
    <h3>{courier ? `Recebimentos · ${courier} (${listed.length})` : `Recebimentos (${count})`}</h3>
    {courier && <Button className="mb-3" onClick={() => setCourier(undefined)}>Mostrar todos</Button>}
    {!drawer.receipts.length && <p>Nenhum recebimento registrado.</p>}
    {(drawer.receipts.length > 5 || search) && target === undefined &&
      <SearchField className="mb-3" label="Buscar recebimento por pedido" value={search} update={setSearch} />}
    {search && !listed.length && <p role="status">Nenhum recebimento encontrado.</p>}
    <div className="grid gap-1.5">
      {listed.map(row => <Button key={row.id} type="button" onClick={() => { edit?.clearError(); setOpened(row.id) }}
        className="flex min-h-14 items-center justify-between gap-3 text-left [overflow-wrap:anywhere]">
        <span>{row.orderId ? "#" + row.number : "Fiado · " + row.customer} · {row.methodName}{row.terminal && " · " + row.terminal}{row.courier && " · " + row.courier}
          <small className="block font-normal text-muted">{row.reversal ? (row.correctedTo ? "Corrigido para " + row.correctedTo : "Estornado") + " · " + row.reversal.reason
            : row.refunded ? "Com reembolso" : (row.correctedFrom ? "Era " + row.correctedFrom + " · " : "") + row.recordedBy + " · " + time(row.paidAt)}</small></span>
        {row.reversal ? <s>{money(row.amount)}</s> : <strong className="whitespace-nowrap">{money(row.amount)}</strong>}
      </Button>)}
    </div>
    {open && <Modal aria-labelledby="receipt-title" onCancel={e => edit?.disabled ? e.preventDefault() : close()}>
      <div className="grid gap-3">
        <div className={modalHeading}>
          <Typography variant="h2" id="receipt-title">{open.orderId ? "Recebimento #" + open.number : "Pagamento de fiado"}</Typography>
          <CloseButton disabled={edit?.disabled} onClick={close} />
        </div>
        <div className={ledgerLine}><span>{open.methodName}{open.terminal && " · " + open.terminal}{open.courier && " · " + open.courier}</span>
          {open.reversal ? <s>{money(open.amount)}</s> : <strong>{money(open.amount)}</strong>}</div>
        <p className="text-muted">{open.recordedBy} · {time(open.paidAt)}
          {open.method === "cash" && " · Recebido " + money(open.tendered) + " · Troco " + money(open.tendered - open.amount)}</p>
        {open.correctedFrom && <p className="text-muted">Corrigido de {open.correctedFrom} para {open.methodName}{open.terminal && " · " + open.terminal}.</p>}
        {open.reversal && <p className="text-accent">{open.correctedTo ? "Corrigido para " + open.correctedTo : "Estornado"} · {open.reversal.reason}<small className={note}>{open.reversal.actor} · {time(open.reversal.at)}</small></p>}
        {open.refunded && <p className="text-muted">Com reembolso registrado.</p>}
        {!open.orderId ? <p>{open.customer}</p> : paid ? <Lines lines={paid.lines} demo={paid.id.startsWith("demo-")} /> : <StoredItems key={open.id} id={open.id} />}
        {paid && <ThermalPrint order={paid} />}
        {edit && !open.reversal && !open.refunded && (target === open.id
          ? <Correction key={String(open.completed)} drawer={drawer} receipt={open} edit={edit} blind={blind} cancel={close} />
          : target === "method" ? <MethodCorrection drawer={drawer} receipt={open} order={paid || undefined} edit={edit} cancel={close} />
          : <div className="flex flex-wrap justify-between gap-x-3 gap-y-6">
            <Button disabled={edit.disabled} onClick={() => setTarget("method")}>Corrigir forma de pagamento</Button>
            <Button color="error" className="ml-auto" disabled={edit.disabled} onClick={() => setTarget(open.id)}>Estornar recebimento</Button>
          </div>)}
      </div>
    </Modal>}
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
  return <div className={cashLayout}>
    <section className={panel}>
      <Typography variant="h2">{manager ? "Turnos fechados" : "Meus turnos fechados"}</Typography>
      <Button className="my-3" disabled={!online || busy} onClick={() => void load()}>Atualizar histórico</Button>
      {failed && <p role="alert" className="text-danger">Não foi possível carregar o histórico. Tente novamente.</p>}
      {busy && <Loading row={shifts.length > 0}>Carregando turnos…</Loading>}
      {!failed && !busy && !shifts.length && <p>Nenhum turno fechado.</p>}
      {shifts.map(row => <Button key={row.id} id={"turno-" + row.id} aria-pressed={row.id === selected}
        className="mb-1.5 flex min-h-[68px] w-full flex-wrap justify-between gap-2 rounded-none border-0 border-t border-solid border-rule px-2.5 py-3.5 text-left aria-pressed:bg-[#eef3ec] aria-pressed:shadow-[inset_4px_0_var(--color-ok)]"
        onClick={() => {
          setSelected(row.id)
          if (window.matchMedia("(max-width: 760px)").matches) requestAnimationFrame(() => {
            const detail = document.getElementById("statement")
            detail?.focus({ preventScroll: true })
            detail?.scrollIntoView()
          })
        }}>
        <span>#{row.id} · {row.openedBy}<small className={note}>{time(row.openedAt)}</small></span>
        <span className="ml-auto text-right">{money(row.counted ?? 0)}<small className={row.difference ? "mt-1 block font-normal text-accent" : note}>Diferença {money(row.difference ?? 0)}</small></span>
      </Button>)}
      {more && <Button className="my-3" disabled={!online || busy} onClick={() => void load(shifts.at(-1)?.id)}>Carregar anteriores</Button>}
    </section>
    {active && <Statement key={active.id} drawer={active} historical />}
  </div>
}
