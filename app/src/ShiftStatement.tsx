import ThermalPrint, { ClosingPrint } from "./ThermalPrint"
import SearchField from "./SearchField"
import { useEffect, useRef, useState } from "react"
import { receiptItems, shiftHistory } from "./api"
import { cashSettles, cents, courierTotals, differenceName, unfinished, type CashCommand, type Drawer, type MovementKind, type Receipt, type ShiftFilter } from "./cash"
import CashInput from "./CashInput"
import { MethodDetails, MethodPicker, paidWith, payingIssue } from "./PaymentFields"
import { usePayments } from "./usePayments"
import { money } from "./ticketLabels"
import { TicketLine } from "./Ingredients"
import type { OrderLine, RestaurantOrder } from "./domain"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { ChoiceGroup, CloseButton, Field, FilterButton, FilterGroup, Modal, Loading } from "./ui"
import { useLive } from "./live"
import ReasonField from "./ReasonField"
import { financialDate } from "./finance"
import { cashLayout, ledgerLine, modalHeading, panel, stack } from "./styles"

const note = "block font-normal text-muted mt-1"

const time = (value: string) => new Date(value).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })
const labels = { deposit: "Suprimento", withdrawal: "Sangria" }
const moveReasons: Record<MovementKind, string[]> = { withdrawal: ["Depósito no banco", "Cofre", "Fornecedor"], deposit: ["Troco", "Reforço do caixa"] }
const methodReasons = ["Forma errada", "Maquininha errada", "Cliente trocou a forma"]
const reversalReasons = ["Valor errado", "Cobrado duas vezes", "Pagamento não entrou"]
const differenceReasons = ["Troco errado", "Sangria não registrada", "Forma de pagamento errada", "Não sei"]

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
    <ReasonField reasons={methodReasons} value={reason} change={setReason} />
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
  return <form className={receipt ? correctionForm : stack} onSubmit={async event => {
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
          pressed={kind === key} onClick={() => { setKind(key); if (moveReasons[kind].includes(reason)) setReason("") }}>{labels[key]}</FilterButton>)}
      </FilterGroup>
      <Field label={kind === "deposit" ? "Entrada de dinheiro (R$)" : "Retirada de dinheiro (R$)"} required placeholder="0,00" value={amount}
        input={{ inputMode: "decimal", maxLength: 15 }} onChange={e => setAmount(e.target.value)}
        error={!!amount && (!units || units < 0)} hint={!!amount && (!units || units < 0) && "Informe um valor positivo em reais."} />
    </>}
    <ReasonField reasons={receipt ? reversalReasons : moveReasons[kind]} value={reason} change={setReason} />
    {short ? <strong className="text-danger">Dinheiro insuficiente no caixa.</strong>
      : !blind && projected !== null && <div className={ledgerLine}>Dinheiro após a operação <b>{money(projected / 100)}</b></div>}
    {edit.error && <p role="alert" className="text-danger">{edit.error}</p>}
    <div className="flex flex-wrap gap-3 [&_button]:flex-auto max-[760px]:[&_button]:basis-full">
      <Button type="button" onClick={cancel}>Cancelar</Button>
      <Button type="submit" variant="contained" color="primary" disabled={!valid || edit.disabled}>
        {receipt ? "Confirmar estorno" : "Confirmar " + labels[kind].toLowerCase()}
      </Button>
    </div>
  </form>
}

/** Sangria or suprimento, opened from the top of the Caixa. */
export function MoveDialog({ drawer, edit, blind, close }: { drawer: Drawer; edit: Edit; blind: boolean; close: () => void }) {
  return <Modal aria-labelledby="move-title" onCancel={e => edit.disabled ? e.preventDefault() : close()}>
    <div className="grid gap-4">
      <div className={modalHeading}>
        <Typography variant="h2" id="move-title">Sangria ou suprimento</Typography>
        <CloseButton disabled={edit.disabled} onClick={close} />
      </div>
      <Correction drawer={drawer} edit={edit} blind={blind} cancel={close} />
    </div>
  </Modal>
}

/** Right after closing: the difference, the cash that stays for the next shift and why the count differed. None of it is required. */
export function FollowDialog({ drawer, edit, close }: { drawer: Drawer; edit: Edit; close: () => void }) {
  const [kept, setKept] = useState("")
  const [reason, setReason] = useState("")
  const counted = Math.round((drawer.counted ?? 0) * 100), units = cents(kept)
  const invalid = !!kept && (units === null || units > counted)
  const askReason = !!drawer.difference && !drawer.differenceReason
  const valid = !invalid && (!!kept || !!reason.trim())
  return <Modal aria-labelledby="follow-title" onCancel={e => edit.disabled ? e.preventDefault() : close()}>
    <form className="grid gap-4" onSubmit={async event => {
      event.preventDefault()
      if (!valid || edit.disabled) return
      if (await edit.submit({ action: "follow", shiftId: drawer.id, ...(kept ? { kept } : {}), ...(reason.trim() ? { reason: reason.trim() } : {}) },
        ["Turno #" + drawer.id, kept && "Fica " + money(units! / 100), reason.trim()].filter(Boolean).join(" · "))) close()
    }}>
      <div className={modalHeading}>
        <Typography variant="h2" id="follow-title">Caixa #{drawer.id} fechado</Typography>
        <CloseButton disabled={edit.disabled} onClick={close} />
      </div>
      <div className={`${ledgerLine} text-[1.25rem] ${drawer.difference ? "text-danger" : "text-ok"}`}>
        <b>{drawer.difference ? differenceName(drawer.difference) : "Sem diferença"}</b>{!!drawer.difference && <strong>{money(Math.abs(drawer.difference))}</strong>}</div>
      {askReason && <ReasonField label="Motivo da diferença" reasons={differenceReasons} value={reason} change={setReason} />}
      {drawer.kept === null && <>
        <Field label="Fica na gaveta (R$)" placeholder="0,00" value={kept} input={{ inputMode: "decimal", maxLength: 15 }} onChange={e => setKept(e.target.value)}
          error={invalid} hint={invalid && (units === null ? "Use reais e até duas casas decimais." : "Passa do dinheiro contado, " + money(counted / 100) + ".")} />
        {units !== null && !invalid && <div className={ledgerLine}><span>Retirar da gaveta</span><b>{money((counted - units) / 100)}</b></div>}
      </>}
      {edit.error && <p role="alert" className="text-danger">{edit.error}</p>}
      <div className="flex flex-wrap gap-3 [&_button]:flex-auto">
        <Button type="button" disabled={edit.disabled} onClick={close}>Agora não</Button>
        <Button type="submit" variant="contained" color="primary" disabled={!valid || edit.disabled}>Salvar</Button>
      </div>
    </form>
  </Modal>
}

export function Statement({ drawer, edit, move, follow, historical, blind: counting, orders = [] }: {
  /** Opens the sangria or suprimento dialog. */
  move?: () => void
  /** Opens what is still unsaid about the closed shift. */
  follow?: () => void
  drawer: Drawer; edit?: Edit; historical?: boolean; orders?: RestaurantOrder[]
  /** Keep the cash that should be in the drawer out of sight until the shift is closed. */
  blind?: boolean
}) {
  const blind = (counting || drawer.expected === null) && !drawer.closedAt
  const [target, setTarget] = useState<number | "method">()
  const [search, setSearch] = useState("")
  const receipts = drawer.receipts.filter(row => ("#" + row.number).includes(search.trim()))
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
    {move && <Button className="mt-3 w-full max-[760px]:hidden" disabled={edit?.disabled} onClick={move}>Sangria ou suprimento</Button>}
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
      {drawer.difference !== null && <div className={row(drawer.difference ? "text-danger" : "text-ok")}><dt>{differenceName(drawer.difference)}</dt><dd>{money(Math.abs(drawer.difference))}</dd></div>}
      {drawer.differenceReason && <div className={row()}><dt>Motivo da diferença</dt><dd>{drawer.differenceReason}<small className={note}>{drawer.differenceBy}</small></dd></div>}
      {drawer.kept !== null && <div className={row()}><dt>Ficou na gaveta</dt><dd>{money(drawer.kept)}</dd></div>}
    </dl>
    {drawer.closedAt && <p className="mt-2.5">Fechado por {drawer.closedBy} · {time(drawer.closedAt)}</p>}
    {drawer.closedAt && <div className="my-3"><ClosingPrint drawer={drawer} /></div>}
    {follow && unfinished(drawer) && <Button className="mb-3" onClick={follow}>Completar fechamento</Button>}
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
      <h3>Acertos por entregador</h3>
      <div role="group" aria-label="Filtrar recebimentos por entregador" className="grid gap-1.5">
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
  const [people, setPeople] = useState<string[]>([])
  const [filter, setFilter] = useState<ShiftFilter>({})
  const { who, from, to, difference } = filter
  const today = financialDate(useLive().clock)
  const reversed = !!from && !!to && from > to
  const filtered = !!(who || from || to || difference)
  // An answer to an older filter must not reach the list of the new one.
  const latest = useRef(0)
  useEffect(() => {
    if (online && !reversed) void load()
    return () => { latest.current++ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online, who, from, to, difference])
  async function load(before?: number) {
    const turn = ++latest.current, stopped = () => latest.current !== turn
    setBusy(true)
    setFailed(false)
    try {
      const result = await shiftHistory(before, filter)
      if (stopped()) return
      setShifts(previous => before ? [...previous, ...result.shifts] : result.shifts)
      setMore(result.more)
      setPeople(result.people ?? [])
      if (!before) setSelected(result.shifts[0]?.id)
    } catch {
      if (!stopped()) setFailed(true)
    } finally { if (!stopped()) setBusy(false) }
  }
  const active = shifts.find(row => row.id === selected)
  return <div className={cashLayout}>
    <section className={panel}>
      <Typography variant="h2">{manager ? "Turnos fechados" : "Meus turnos fechados"}</Typography>
      <Button className="my-3" disabled={!online || busy || reversed} onClick={() => void load()}>Atualizar histórico</Button>
      {failed && <p role="alert" className="text-danger">Não foi possível carregar o histórico. Tente novamente.</p>}
      {busy && !reversed && <Loading row={shifts.length > 0}>Carregando turnos…</Loading>}
      <div className="mb-4 grid gap-3">
        {people.length > 1 && <ChoiceGroup label="Aberto por" maxButtons={6} value={who ? "=" + who : "all"} options={[["all", "Todos"], ...people.map((name): [string, string] => ["=" + name, name])]}
          change={value => setFilter({ ...filter, who: value === "all" ? undefined : value.slice(1) })} />}
        <div className="grid grid-cols-2 items-start gap-3 max-[400px]:grid-cols-1">
          <Field type="date" label="De" value={from ?? ""} input={{ min: "2020-01-01", max: today }} onChange={e => setFilter({ ...filter, from: e.target.value || undefined })} />
          <Field type="date" label="Até" value={to ?? ""} error={reversed} hint={reversed && "Antes da data inicial."} input={{ min: from, max: today }} onChange={e => setFilter({ ...filter, to: e.target.value || undefined })} />
        </div>
        <FilterGroup label="Filtrar turnos">
          <FilterButton type="button" pressed={!!difference} onClick={() => setFilter({ ...filter, difference: !difference })}>Com diferença</FilterButton>
          {filtered && <Button type="button" onClick={() => setFilter({})}>Limpar filtros</Button>}
        </FilterGroup>
      </div>
      {!failed && !busy && !shifts.length && <p role="status">{filtered ? "Nenhum turno encontrado." : "Nenhum turno fechado."}</p>}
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
        <span className="ml-auto text-right">{money(row.counted ?? 0)}<small className={row.difference ? "mt-1 block font-normal text-accent" : note}>{row.difference ? differenceName(row.difference) + " " + money(Math.abs(row.difference)) : "Sem diferença"}</small></span>
      </Button>)}
      {more && <Button className="my-3" disabled={!online || busy || reversed} onClick={() => void load(shifts.at(-1)?.id)}>Carregar anteriores</Button>}
    </section>
    {active && <Statement key={active.id} drawer={active} historical />}
  </div>
}
