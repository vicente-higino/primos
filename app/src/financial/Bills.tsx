import { useState, type FormEvent } from "react"
import Button from "@mui/material/Button"
import Checkbox from "@mui/material/Checkbox"
import { download, request } from "../api"
import { dateLabel } from "../finance"
import FileButton from "../FileButton"
import { useLive } from "../live"
import QuickFill, { DueDays, RecentDays, SoonDays } from "../QuickFill"
import ReasonField from "../ReasonField"
import SearchField from "../SearchField"
import { Notice } from "../Shell"
import { checkLabel, formRow, rowActions, summaryClass } from "../styles"
import { ChoiceGroup, Empty, Field, FilterButton, FilterGroup } from "../ui"
import { query, useCommand, useData, useFinance } from "./context"
import { addMonths, billStates, drawerAccount, equalParts, frequencies, monthEnd, monthName, monthStart, type BillInput, type BillView, type DayAdjust, type Duplicate, type FileView, type Frequency, type InstallmentPage, type InstallmentRow, type InstallmentView, type Rule, type SeriesView } from "./model"
import { AccountChoice, CategorySelect, CenterSelect, Dialog, Line, Loaded, Money, More, Panel, read, ReasonForm, reais, Submit, SupplierSelect, typed } from "./parts"

const tones = { overdue: "text-danger", today: "text-warning", partial: "text-info", paid: "text-ok", pending: "text-muted", canceled: "text-muted" } as const
const stateOf = (state: InstallmentRow["state"], receivable: boolean) => receivable && state === "paid" ? "Recebida" : receivable && state === "partial" ? "Recebida em parte" : billStates[state]
type Repeat = "no" | "week" | "month" | "year" | "custom"
type Split = { categoryId: string; costCenterId: string; value: string }
export type BillStart = { receivable?: boolean; description?: string; cents?: number; categoryId?: string; courierId?: number; supplierId?: number; cashMovementId?: number; on?: string; repeat?: boolean }

/** One form for a quick expense, a bill for later, installments, a recurrence, and corrections. Only what is always needed shows first. */
export function BillForm({ start = {}, editing, series, close }: { start?: BillStart; editing?: BillView; series?: { view: SeriesView; from: number | null }; close: () => void }) {
  const { lists, access } = useFinance(), { today } = lists, { busy, blocked, error, send } = useCommand()
  const base = editing ?? series?.view.template, receivable = base?.receivable ?? start.receivable ?? false
  const [description, setDescription] = useState(base?.description ?? start.description ?? "")
  const [splits, setSplits] = useState<Split[]>(base ? base.splits.map(s => ({ categoryId: s.categoryId, costCenterId: s.costCenterId ?? "", value: typed(s.cents) })) : [{ categoryId: start.categoryId ?? "", costCenterId: "", value: start.cents ? typed(start.cents) : "" }])
  const [when, setWhen] = useState<"now" | "later">(start.cashMovementId || (access["finance.pay"] && !editing && !series && !start.repeat) ? "now" : "later")
  const [account, setAccount] = useState(start.cashMovementId ? drawerAccount : "")
  const [paidOn, setPaidOn] = useState(start.on ?? today)
  const [due, setDue] = useState(editing?.installments[0].dueOn ?? (series ? "" : today))
  const [count, setCount] = useState("1")
  const [repeat, setRepeat] = useState<Repeat>(series ? "custom" : start.repeat ? "month" : "no")
  const [rule, setRule] = useState<Rule>(series?.view.rule ?? { frequency: "month", interval: 1, startsOn: today, endsOn: null, count: null, adjust: "none" })
  const [competenceBack, setCompetenceBack] = useState(String(series?.view.competenceBack ?? 0))
  const [party, setParty] = useState(base?.party ?? ""), [supplier, setSupplier] = useState(String(base?.supplierId ?? start.supplierId ?? "")), [invoice, setInvoice] = useState(base?.invoice ?? ""), [document, setDocument] = useState(base?.document ?? "")
  const [issuedOn, setIssuedOn] = useState(editing?.issuedOn ?? start.on ?? today), [competenceOn, setCompetenceOn] = useState(editing?.competenceOn ?? start.on ?? today), [estimated, setEstimated] = useState(base?.estimated ?? false), [notes, setNotes] = useState(base?.notes ?? "")
  const [parts, setParts] = useState(editing && editing.installments.length > 1 ? editing.installments.map(i => ({ dueOn: i.dueOn, value: typed(i.amount) })) : null)
  const [found, setFound] = useState<Duplicate[]>()
  const values = splits.map(s => read(s.value)), total = values.reduce<number>((sum, v) => sum + (v ?? 0), 0), ready = values.every(v => v !== null && v > 0) && splits.every(s => s.categoryId) && !!description.trim()
  const recurring = repeat !== "no", now = when === "now" && !editing && !recurring, number = Math.max(1, Math.min(120, Number(count) || 1)), courierId = base?.courierId ?? start.courierId ?? null
  const installments = parts ? parts.map(p => ({ dueOn: p.dueOn, cents: read(p.value) ?? 0 })) : now ? [{ dueOn: paidOn, cents: total }] : equalParts(total, number).map((cents, i) => ({ dueOn: addMonths(due, i), cents }))
  const wrongParts = installments.reduce((sum, i) => sum + i.cents, 0) !== total
  const split = (i: number, part: Partial<Split>) => { setSplits(splits.map((s, at) => at === i ? { ...s, ...part } : s)); setFound(undefined) }
  function submit(event: FormEvent, sure = false) {
    event.preventDefault()
    const bill: BillInput = { receivable, description, supplierId: supplier ? Number(supplier) : null, customerId: base?.customerId ?? null, courierId, party: supplier ? "" : party, issuedOn: now && !editing ? paidOn : issuedOn, competenceOn: now && competenceOn === today ? paidOn : competenceOn, document, invoice, notes, estimated,
      splits: splits.map((s, i) => ({ categoryId: s.categoryId, costCenterId: s.costCenterId || null, cents: values[i]! })), installments }
    const end = (message: string) => ({ done: () => close(), message })
    if (series) { const { done, message } = end("Recorrência alterada."); void send("editSeries", { id: series.view.id, version: series.view.version, from: series.from, dueOn: due || null, bill: { ...bill, installments: [{ dueOn: due || today, cents: total }] }, rule: { frequency: rule.frequency, interval: rule.interval, endsOn: rule.endsOn, count: rule.count, adjust: rule.adjust }, competenceBack: Number(competenceBack) }, done, message) }
    else if (editing) { const { done, message } = end("Conta corrigida."); void send("editBill", { id: editing.id, version: editing.version, bill: parts || editing.installments.length > 1 ? bill : { ...bill, installments: [{ dueOn: due, cents: total }] } }, done, message) }
    else if (recurring) { const { done, message } = end("Recorrência criada."); void send("series", { bill: { ...bill, installments: [{ dueOn: due, cents: total }] }, rule: { ...rule, ...(repeat === "custom" ? {} : { frequency: repeat, interval: 1 }), startsOn: due }, competenceBack: Number(competenceBack) }, done, message) }
    else void send("bill", { bill, sure, pay: now ? { account, on: paidOn, method: "", cashMovementId: start.cashMovementId } : undefined }, reply => reply.ok ? close() : setFound(reply.duplicates as Duplicate[]), receivable ? "Receita registrada." : "Despesa registrada.")
  }
  const locked = !!editing?.orderId || !!editing?.loanId
  return <Dialog title={series ? "Alterar recorrência" : editing ? "Corrigir conta" : receivable ? "Nova receita" : "Nova despesa"} busy={busy} close={close}><form className="grid grid-cols-[minmax(0,1fr)] gap-4" onSubmit={submit}>
    <Field label="Descrição" required value={description} input={{ maxLength: 160 }} onChange={e => { setDescription(e.target.value); setFound(undefined) }} />
    {splits.map((s, i) => <div key={i} className={splits.length > 1 ? "grid gap-3 border-0 border-s-4 border-solid border-rule ps-3" : "grid gap-4"}>
      <Money label={splits.length > 1 ? `Valor ${i + 1} (R$)` : "Valor (R$)"} value={s.value} change={value => split(i, { value })} />
      <CategorySelect income={receivable} value={s.categoryId} change={categoryId => split(i, { categoryId })} />
      {(splits.length > 1 || s.costCenterId) && <CenterSelect value={s.costCenterId} change={costCenterId => split(i, { costCenterId })} />}
      {splits.length > 1 && <Button type="button" onClick={() => setSplits(splits.filter((_, at) => at !== i))}>Retirar esta parte</Button>}
    </div>)}
    {splits.length > 1 && <Line label="Total" value={reais(total)} strong />}
    {!editing && !series && !start.cashMovementId && access["finance.pay"] && <ChoiceGroup label={receivable ? "Recebimento" : "Pagamento"} value={when} change={setWhen} options={[["now", receivable ? "Já recebi" : "Já paguei"], ["later", receivable ? "Receber depois" : "Pagar depois"]]} />}
    {now ? <>
      {!start.cashMovementId && <AccountChoice label={receivable ? "Entrou em" : "Saiu de"} value={account} change={setAccount} />}
      {!start.cashMovementId && <><Field type="date" label="Data" required value={paidOn} input={{ max: today }} onChange={e => setPaidOn(e.target.value)} /><RecentDays today={today} value={paidOn} choose={setPaidOn} /></>}
    </> : <>
      {!parts && <Field type="date" label={series ? "Novo vencimento da primeira alterada (vazio: mantém os dias)" : recurring ? "Primeiro vencimento" : "Vencimento"} required={!series} value={due} onChange={e => setDue(e.target.value)} />}
      {!parts && !series && <DueDays today={today} value={due} choose={setDue} />}
      {!editing && !series && <ChoiceGroup label="Repete" value={repeat} change={setRepeat} options={[["no", "Não"], ["week", "Semana"], ["month", "Mês"], ["year", "Ano"], ["custom", "Outro"]]} compact />}
      {(repeat === "custom") && <div className={formRow}><Field label="A cada" required value={String(rule.interval)} input={{ inputMode: "numeric", maxLength: 3 }} onChange={e => setRule({ ...rule, interval: Number(e.target.value.replace(/\D/g, "")) })} />
        <ChoiceGroup label="Unidade" compact value={rule.frequency} change={frequency => setRule({ ...rule, frequency })} options={(Object.keys(frequencies) as Frequency[]).map(f => [f, frequencies[f]] as const)} /></div>}
      {recurring && <details><summary className={summaryClass}>Término e ajustes</summary><div className="grid gap-3 pb-2">
        <div className={formRow}><Field label="Repetições (vazio: sem fim)" value={rule.count === null ? "" : String(rule.count)} input={{ inputMode: "numeric", maxLength: 3 }} onChange={e => setRule({ ...rule, count: e.target.value ? Number(e.target.value.replace(/\D/g, "")) || null : null })} />
          <Field type="date" label="Termina em (opcional)" value={rule.endsOn ?? ""} input={{ min: due }} onChange={e => setRule({ ...rule, endsOn: e.target.value || null })} /></div>
        <ChoiceGroup label="Fim de semana ou feriado" value={rule.adjust} change={adjust => setRule({ ...rule, adjust: adjust as DayAdjust })} options={[["none", "Manter"], ["next", "Próximo dia útil"], ["previous", "Dia útil anterior"]]} />
        <ChoiceGroup label="Competência" value={competenceBack} change={setCompetenceBack} options={[["0", "Mês do vencimento"], ["1", "Mês anterior"]]} /></div></details>}
      {!recurring && !editing && <Field label="Parcelas mensais" value={count} input={{ inputMode: "numeric", maxLength: 3 }} onChange={e => { setCount(e.target.value.replace(/\D/g, "")); setParts(null) }} hint={number > 1 && total > 0 && !parts ? `${number}× de ${reais(installments.at(-1)!.cents)}${installments[0].cents !== installments.at(-1)!.cents ? ", com os centavos nas primeiras" : ""}` : undefined} />}
      {!recurring && !editing && <QuickFill label="Dividir a conta" options={[["1", "1×"], ["2", "2×"], ["3", "3×"], ["6", "6×"], ["12", "12×"]]} value={count} choose={next => { setCount(next); setParts(null) }} />}
      {!recurring && number > 1 && !parts && total > 0 && !editing && <Button type="button" onClick={() => setParts(installments.map(i => ({ dueOn: i.dueOn, value: typed(i.cents) })))}>Mudar datas ou valores</Button>}
    </>}
    {parts && <div className="grid gap-3">{parts.map((p, i) => <div key={i} className="grid grid-cols-2 gap-3"><Field type="date" label={`Vencimento ${i + 1}`} value={p.dueOn} onChange={e => setParts(parts.map((x, at) => at === i ? { ...x, dueOn: e.target.value } : x))} /><Money label="Valor (R$)" value={p.value} change={value => setParts(parts.map((x, at) => at === i ? { ...x, value } : x))} /></div>)}
      {wrongParts && <p role="alert" className="text-danger!">As parcelas somam {reais(installments.reduce((sum, i) => sum + i.cents, 0))} e o total é {reais(total)}.</p>}</div>}
    <details open={!!editing}><summary className={summaryClass}>Mais detalhes</summary><div className="grid gap-4 pb-2">
      {!receivable && <SupplierSelect value={supplier} change={setSupplier} />}
      {!supplier && <Field label={receivable ? "Pagador" : "Beneficiário"} value={party} input={{ maxLength: 120 }} onChange={e => setParty(e.target.value)} />}
      <div className={formRow}><Field label="Nota fiscal" value={invoice} input={{ maxLength: 60 }} onChange={e => setInvoice(e.target.value)} /><Field label="Documento" value={document} input={{ maxLength: 60 }} onChange={e => setDocument(e.target.value)} /></div>
      {!recurring && <div className={formRow}><Field type="date" label="Data da compra" value={issuedOn} onChange={e => e.target.value && setIssuedOn(e.target.value)} /><Field type="date" label="Competência" value={competenceOn} onChange={e => e.target.value && setCompetenceOn(e.target.value)} /></div>}
      {splits.length === 1 && <CenterSelect value={splits[0].costCenterId} change={costCenterId => split(0, { costCenterId })} />}
      {!now && <label className={checkLabel}><Checkbox color="success" checked={estimated} onChange={e => setEstimated(e.target.checked)} />Valor estimado, até chegar a fatura</label>}
      <Field label="Observações" multiline minRows={2} value={notes} onChange={e => setNotes(e.target.value.slice(0, 1000))} />
      {!locked && <Button type="button" onClick={() => setSplits([...splits, { categoryId: "", costCenterId: "", value: "" }])}>Dividir entre categorias</Button>}
    </div></details>
    {found && <Notice severity="warning">Parece já registrada:{found.map(d => <div key={d.id}>#{d.id} · {d.description} · {reais(d.total)} · {dateLabel(d.issuedOn)}{d.invoice && " · NF " + d.invoice}</div>)}
      <Button type="button" className="mt-2" disabled={blocked} onClick={e => submit(e, true)}>Registrar mesmo assim</Button></Notice>}
    <Submit error={error} busy={busy} disabled={blocked || !ready || !!found || (now && (!account || !paidOn)) || (!parts && !now && !due && !series) || wrongParts}>{series || editing ? "Salvar" : recurring ? "Criar recorrência" : "Registrar"}{total > 0 && " · " + reais(total)}</Submit>
  </form></Dialog>
}

function PayForm({ bill, row, close }: { bill: BillView; row: InstallmentView; close: () => void }) {
  const { lists } = useFinance(), { busy, blocked, error, send } = useCommand(), open = row.amount - row.settled
  const credit = useData<{ credit: number }>(bill.supplierId && !bill.receivable ? "suppliers/" + bill.supplierId : null).data?.credit ?? 0
  const [value, setValue] = useState(typed(open)), [discount, setDiscount] = useState(""), [interest, setInterest] = useState(""), [fine, setFine] = useState(""), [account, setAccount] = useState(""), [on, setOn] = useState(lists.today), [method, setMethod] = useState(""), [note, setNote] = useState("")
  const [settled, less, more, late] = [read(value), read(discount || "0"), read(interest || "0"), read(fine || "0")], cash = (settled ?? 0) - (less ?? 0) + (more ?? 0) + (late ?? 0), useCredit = account === "credit"
  const wrong = settled === null || settled <= 0 || settled > open || less === null || less > settled || more === null || late === null
  return <form className="my-3 grid gap-4 border-0 border-s-4 border-solid border-accent ps-3" onSubmit={e => { e.preventDefault(); void send("pay", { installmentId: row.id, expectedCents: open, settled, discount: less, interest: more, fine: late, account: useCredit || cash === 0 ? null : account, credit: useCredit || undefined, on, method, note }, close, bill.receivable ? "Recebimento registrado." : "Pagamento registrado.") }}>
    <Money label={bill.receivable ? "Quanto foi recebido da conta (R$)" : "Quanto da conta foi pago (R$)"} value={value} change={setValue} hint={settled !== null && settled > open ? "Em aberto: " + reais(open) : settled !== null && settled < open ? "Continuam em aberto " + reais(open - settled) : undefined} />
    <details><summary className={summaryClass}>Desconto, juros ou multa</summary><div className="grid grid-cols-3 gap-3 pb-2 max-[540px]:grid-cols-1"><Money required={false} label="Desconto" value={discount} change={setDiscount} /><Money required={false} label="Juros" value={interest} change={setInterest} /><Money required={false} label="Multa" value={fine} change={setFine} /></div></details>
    {cash > 0 && credit > 0 && <ChoiceGroup label="Usar crédito do fornecedor" value={useCredit ? "yes" : "no"} change={v => setAccount(v === "yes" ? "credit" : "")} options={[["no", "Não"], ["yes", "Sim", { detail: reais(credit), disabled: cash > credit }]]} />}
    {cash > 0 && !useCredit && <AccountChoice label={bill.receivable ? "Entrou em" : "Saiu de"} value={account} change={setAccount} />}
    <Field type="date" label="Data" required value={on} input={{ max: lists.today }} onChange={e => setOn(e.target.value)} />
    <RecentDays today={lists.today} value={on} choose={setOn} />
    <div className={formRow}><Field label="Forma (opcional)" value={method} input={{ maxLength: 40 }} onChange={e => setMethod(e.target.value)} /><Field label="Observação (opcional)" value={note} input={{ maxLength: 240 }} onChange={e => setNote(e.target.value)} /></div>
    <Submit error={error} busy={busy} disabled={blocked || wrong || (cash > 0 && !account) || cash < 0} back={close}>{cash === 0 ? "Registrar desconto" : (bill.receivable ? "Confirmar recebimento" : "Confirmar pagamento") + " · " + reais(cash)}</Submit>
  </form>
}

export function Files({ files, target, edit }: { files: FileView[]; target: Record<string, number>; edit: boolean }) {
  const { access, changed } = useFinance(), { online } = useLive(), [busy, setBusy] = useState(false), [error, setError] = useState(""), [removing, setRemoving] = useState("")
  const act = async (work: () => Promise<unknown>, message: string) => { setBusy(true); setError(""); try { await work(); if (message) changed(message) } catch (reason) { setError(reason instanceof Error ? reason.message : "Falha ao enviar.") } finally { setBusy(false); setRemoving("") } }
  return <div className="grid gap-2">
    {files.map(f => <div key={f.id} className="flex flex-wrap items-center justify-between gap-3 border-0 border-t border-solid border-rule py-2"><Button variant="text" className="justify-start px-0 text-left underline" disabled={busy || !online} onClick={() => void act(() => download("/api/financial/files/" + f.id, f.name), "")}>{f.name}</Button>
      <span className="text-muted">{(f.size / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 0 })} KB</span>
      {access["finance.edit"] && (removing === f.id ? <Button color="error" disabled={busy} onClick={() => void act(() => request("/api/financial/files/" + f.id, { method: "DELETE" }), "Anexo removido.")}>Confirmar remoção</Button> : <Button aria-label={"Remover " + f.name} disabled={busy} onClick={() => setRemoving(f.id)}>Remover</Button>)}</div>)}
    {edit && <FileButton accept=".pdf,.jpg,.jpeg,.png,.webp,.csv,.ofx,.txt,image/*" disabled={busy || !online} pick={file => void act(() => request("/api/financial/files?" + query({ ...target, name: file.name }), { method: "POST", body: file }), "Anexo salvo.")}>{busy ? "Enviando…" : "Anexar documento ou foto"}</FileButton>}
    {error && <p role="alert" className="text-danger!">{error}</p>}
  </div>
}

type Mode = { type: "pay"; id: number } | { type: "date"; id: number } | { type: "schedule"; id: number } | { type: "reverse"; id: number } | { type: "cancel" | "refund" | "confirm" | "end" } | { type: "edit"; scope?: "future" | "all" }
export function BillDetail({ id, close }: { id: number; close: () => void }) {
  const { access, lists } = useFinance(), command = useCommand(), { busy, blocked, error, send } = command, [mode, setMode] = useState<Mode>()
  const { data: bill, failed, problem } = useData<BillView>("bills/" + id), series = useData<SeriesView[]>(bill?.seriesId ? "series" : null).data?.find(s => s.id === bill?.seriesId)
  const [day, setDay] = useState(lists.today), [value, setValue] = useState(""), [account, setAccount] = useState(""), [invoice, setInvoice] = useState("")
  const stop = () => { setMode(undefined); command.setError("") }, after = () => stop()
  if (bill && mode?.type === "edit") return <BillForm key={mode.scope} editing={mode.scope ? undefined : bill} series={mode.scope && series ? { view: series, from: mode.scope === "all" ? null : bill.occurrence } : undefined} close={close} />
  const pays = access["finance.pay"], edits = access["finance.edit"]
  return <Dialog title={bill ? bill.description : "Conta"} busy={busy} close={close} wide><Loaded what="conta" data={bill} failed={failed} problem={problem}>{b => { const live = !b.canceled, refundable = b.settled - b.refunds.reduce((sum, r) => r.reversed ? sum : sum + r.cents, 0); return <>
    <div><Line label={[b.partyName, "#" + b.id, b.estimated && "valor estimado"].filter(Boolean).join(" · ")} value={reais(b.total)} strong />
      {b.settled > 0 && <Line label={b.receivable ? "Já recebido" : "Já pago"} value={reais(b.settled)} />}{live && b.settled < b.total && b.settled > 0 && <Line label="Em aberto" value={reais(b.total - b.settled)} />}
      {b.splits.map((s, i) => <Line key={i} label={[s.category, s.costCenter].filter(Boolean).join(" · ")} value={reais(s.cents)} />)}
      <Line label="Competência" value={dateLabel(b.competenceOn)} />{b.invoice && <Line label="Nota fiscal" value={b.invoice} />}{b.document && <Line label="Documento" value={b.document} />}{b.notes && <p className="whitespace-pre-wrap">{b.notes}</p>}</div>
    {b.canceled && <Notice severity="info">Cancelada por {b.canceled.by} · {b.canceled.reason}</Notice>}
    <ul className="m-0 grid list-none gap-0 p-0" aria-label="Parcelas">{b.installments.map(row => { const pending = live && row.settled < row.amount, own = (type: string) => mode && "id" in mode && mode.id === row.id && mode.type === type; return <li key={row.id} className="border-0 border-t border-solid border-rule py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2"><b>{b.installments.length > 1 && `${row.number}/${b.installments.length} · `}{dateLabel(row.dueOn)}</b><span><span className={tones[row.state] + " mr-3 font-semibold"}>{stateOf(row.state, b.receivable)}</span><b>{reais(row.amount)}</b></span></div>
      {row.scheduledOn && pending && <small className="block text-info">Agendado para {dateLabel(row.scheduledOn)}{row.scheduledAccount && " · " + row.scheduledAccount}. Ainda não confirmado.</small>}
      {row.payments.map(p => <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-1 text-[.94rem]"><span className={p.reversed || p.reversal ? "text-muted" : ""}>{p.reversal ? "Estorno " : ""}{dateLabel(p.on)} · {p.credit ? "Crédito do fornecedor" : p.account ?? "Desconto"}{p.method && " · " + p.method}{p.interest + p.fine > 0 && ` · juros e multa ${reais(p.interest + p.fine)}`}{p.discount > 0 && ` · desconto ${reais(p.discount)}`}{p.note && " · " + p.note} · {p.actor}</span>
        <span className="flex items-center gap-2">{p.reversed ? <s>{reais(p.paid)}</s> : <b>{reais(p.paid)}</b>}{pays && !p.reversed && !p.reversal && <Button disabled={blocked} onClick={() => setMode({ type: "reverse", id: p.id })}>Estornar</Button>}</span>
        {mode?.type === "reverse" && mode.id === p.id && <div className="w-full"><ReasonForm reasons={["Valor errado", "Conta errada", "Não foi pago"]} action="Estornar" busy={busy} blocked={blocked} error={error} back={stop} send={reason => void send("reversePayment", { id: p.id, reason }, after, "Estorno registrado.")} /></div>}</div>)}
      {pending && !mode && <div className={rowActions + " mt-2"}>{pays && <Button variant="contained" color="primary" disabled={blocked} onClick={() => setMode({ type: "pay", id: row.id })}>{b.receivable ? "Receber" : "Pagar"}</Button>}{edits && <Button disabled={blocked} onClick={() => { setDay(row.dueOn); setMode({ type: "date", id: row.id }) }}>Mudar vencimento</Button>}
        {pays && !b.receivable && (row.scheduledOn ? <Button disabled={blocked} onClick={() => void send("schedule", { ids: [row.id], on: null, account: null }, after, "Agendamento removido.")}>Retirar agendamento</Button> : <Button disabled={blocked} onClick={() => { setDay(row.dueOn > lists.today ? row.dueOn : lists.today); setMode({ type: "schedule", id: row.id }) }}>Marcar como agendado</Button>)}</div>}
      {own("pay") && <PayForm bill={b} row={row} close={stop} />}
      {(own("date") || own("schedule")) && <form className="my-3 grid gap-3 border-0 border-s-4 border-solid border-accent ps-3" onSubmit={e => { e.preventDefault(); void send(mode!.type === "date" ? "reschedule" : "schedule", mode!.type === "date" ? { ids: [row.id], dueOn: day } : { ids: [row.id], on: day, account: account || null }, after) }}>
        <Field type="date" label={own("date") ? "Novo vencimento" : "Agendado no banco para"} required value={day} input={own("schedule") ? { min: lists.today } : {}} onChange={e => setDay(e.target.value)} />{own("schedule") ? <SoonDays today={lists.today} value={day} choose={setDay} /> : <DueDays today={lists.today} value={day} choose={setDay} />}{own("schedule") && <AccountChoice label="Conta (opcional)" drawer={false} value={account} change={setAccount} />}<Submit error={error} busy={busy} disabled={blocked || !day} back={stop}>Salvar</Submit></form>}
    </li> })}</ul>
    {b.refunds.length > 0 && <div>{b.refunds.map(r => <Line key={r.id} label={`Devolução ${dateLabel(r.on)} · ${r.reason}${r.reversed ? " · estornada" : ""}`} value={reais(r.cents)} />)}</div>}
    <details><summary className={summaryClass}>Anexos{b.files.length > 0 && ` (${b.files.length})`}</summary><Files files={b.files} target={{ billId: b.id }} edit={access["finance.record"] || pays} /></details>
    {live && !mode && <div className={rowActions}>
      {b.estimated && access["finance.record"] && b.installments.length === 1 && b.settled === 0 && <Button variant="contained" color="primary" onClick={() => { setValue(typed(b.total)); setDay(b.installments[0].dueOn); setMode({ type: "confirm" }) }}>Informar valor da fatura</Button>}
      {edits && <Button onClick={() => setMode({ type: "edit" })}>{b.seriesId ? "Corrigir só esta" : "Corrigir"}</Button>}{edits && series && !series.ended && <><Button onClick={() => setMode({ type: "edit", scope: "future" })}>Corrigir esta e as próximas</Button><Button onClick={() => setMode({ type: "end" })}>Encerrar recorrência</Button></>}
      {pays && !b.receivable && !b.orderId && refundable > 0 && <Button onClick={() => { setValue(""); setDay(lists.today); setMode({ type: "refund" }) }}>Registrar devolução</Button>}
      {edits && b.settled === 0 && <Button color="error" className="min-[761px]:ml-auto" onClick={() => setMode({ type: "cancel" })}>Cancelar conta</Button>}</div>}
    {mode?.type === "cancel" && <ReasonForm reasons={["Lançada duas vezes", "Lançada por engano", b.receivable ? "Cliente cancelou" : "Fornecedor cancelou"]} action="Cancelar conta" busy={busy} blocked={blocked} error={error} back={stop} send={reason => void send("cancelBill", { id: b.id, version: b.version, reason }, after, "Conta cancelada.")} />}
    {mode?.type === "end" && series && <form className="grid gap-3" onSubmit={e => { e.preventDefault(); void send("endSeries", { id: series.id, version: series.version, from: b.occurrence }, close, "Recorrência encerrada.") }}><p>As próximas previsões sem pagamento saem da lista, a partir desta.</p><Submit danger error={error} busy={busy} disabled={blocked} back={stop}>Encerrar recorrência</Submit></form>}
    {(mode?.type === "refund" || mode?.type === "confirm") && <form className="grid gap-3 border-0 border-s-4 border-solid border-accent ps-3" onSubmit={e => { e.preventDefault(); const cents = read(value)
      if (mode.type === "refund") void send("refundBill", { id: b.id, version: b.version, cents, account, on: day, reason: invoice }, after, "Devolução registrada."); else void send("confirmAmount", { id: b.id, version: b.version, cents, dueOn: day, invoice }, after, "Fatura registrada.") }}>
      <Money label={mode.type === "refund" ? "Valor devolvido (R$)" : "Valor da fatura (R$)"} value={value} change={setValue} />{mode.type === "refund" && <AccountChoice label="Entrou em" value={account} change={setAccount} />}<Field type="date" label={mode.type === "refund" ? "Data" : "Vencimento"} required value={day} onChange={e => setDay(e.target.value)} />{mode.type === "refund" ? <RecentDays today={lists.today} value={day} choose={setDay} /> : <DueDays today={lists.today} value={day} choose={setDay} />}
      {mode.type === "refund" ? <ReasonField reasons={["Mercadoria devolvida", "Cobrado a mais", "Compra cancelada"]} limit={60} value={invoice} change={setInvoice} /> : <Field label="Nota fiscal (opcional)" value={invoice} input={{ maxLength: 60 }} onChange={e => setInvoice(e.target.value)} />}<Submit error={error} busy={busy} disabled={blocked || !read(value) || (mode.type === "refund" && (!account || !invoice.trim()))} back={stop}>Registrar</Submit></form>}
  </> }}</Loaded></Dialog>
}

function Calendar({ rows, month, change, choose }: { rows: InstallmentRow[]; month: string; change: (month: string) => void; choose: (id: number) => void }) {
  const { lists: { today } } = useFinance(), first = (new Date(month).getUTCDay() + 6) % 7, count = Number(monthEnd(month).slice(8)), byDay = rows.reduce((map, r) => map.set(r.dueOn, [...map.get(r.dueOn) ?? [], r]), new Map<string, InstallmentRow[]>()), [picked, setPicked] = useState("")
  const shown = byDay.get(picked) ?? []
  return <div><div className="my-3 flex items-center justify-between gap-3"><Button aria-label="Mês anterior" onClick={() => change(addMonths(month, -1))}>‹</Button><b className="first-letter:uppercase">{monthName(month)}</b><Button aria-label="Próximo mês" onClick={() => change(addMonths(month, 1))}>›</Button></div>
    <div className="grid grid-cols-7 gap-1 text-center text-[.86rem] text-muted" aria-hidden>{["seg", "ter", "qua", "qui", "sex", "sáb", "dom"].map(d => <span key={d}>{d}</span>)}</div>
    <div className="grid grid-cols-7 gap-1">{Array.from({ length: first }, (_, i) => <span key={"x" + i} />)}{Array.from({ length: count }, (_, i) => { const day = month.slice(0, 8) + String(i + 1).padStart(2, "0"), list = byDay.get(day) ?? [], open = list.reduce((sum, r) => sum + (r.state === "canceled" ? 0 : r.amount - r.settled), 0), late = open > 0 && day < today
      return <Button key={day} disabled={!list.length} aria-pressed={picked === day} aria-label={`${dateLabel(day)}, ${list.length} contas, ${reais(open)} em aberto`} onClick={() => setPicked(picked === day ? "" : day)} className={`min-w-0 flex-col gap-0 px-0 leading-tight aria-pressed:bg-pressed aria-pressed:text-white! ${day === today ? "outline-2 outline-info" : ""} ${late ? "text-danger!" : list.length ? "text-ink!" : ""}`}><span>{i + 1}</span>{list.length > 0 && <small className="font-normal text-inherit! max-[540px]:hidden">{Math.round(open / 100).toLocaleString("pt-BR")}</small>}{list.length > 0 && <small aria-hidden className="text-inherit! min-[541px]:hidden">●</small>}</Button> })}</div>
    {picked && <BillRows rows={shown} choose={choose} />}</div>
}
function BillRows({ rows, choose, picked, pick }: { rows: InstallmentRow[]; choose: (id: number) => void; picked?: Map<number, InstallmentRow>; pick?: (row: InstallmentRow) => void }) {
  return <ul className="m-0 list-none p-0" aria-label="Contas">{rows.map(r => <li key={r.id} className="flex items-stretch gap-1 border-0 border-t border-solid border-rule">
    {pick && <span className="flex items-center"><Checkbox color="success" className="size-12" slotProps={{ input: { "aria-label": "Marcar " + r.description } }} disabled={!["pending", "overdue", "today", "partial"].includes(r.state)} checked={picked!.has(r.id)} onChange={() => pick(r)} /></span>}
    <button type="button" className="flex min-h-14 min-w-0 flex-1 cursor-pointer flex-wrap items-center justify-between gap-x-4 gap-y-1 border-0 bg-transparent py-2.5 text-left font-[inherit] text-inherit hover:bg-chip" onClick={() => choose(r.billId)}>
      <span className="min-w-0 flex-[1_1_220px] [overflow-wrap:anywhere]"><b className="block">{r.description}{r.count > 1 && ` · ${r.number}/${r.count}`}</b><span className="text-[.92rem] text-muted">{[r.party, r.category, r.costCenter, r.files > 0 && "com anexo"].filter(Boolean).join(" · ")}</span></span>
      <span className="ml-auto text-right"><b className="block whitespace-nowrap">{reais(r.state === "paid" || r.state === "canceled" ? r.amount : r.amount - r.settled)}{r.estimated && " est."}</b><span className={`${tones[r.state]} whitespace-nowrap text-[.92rem]`}>{dateLabel(r.dueOn)} · {r.scheduledOn && r.state !== "paid" ? "Agendada" : stateOf(r.state, r.receivable)}</span></span>
    </button></li>)}</ul>
}

const views = [["overdue", "Vencidas"], ["today", "Hoje"], ["week", "7 dias"], ["month", "30 dias"], ["open", "Todas em aberto"], ["scheduled", "Agendadas"], ["paid", "Pagas"], ["canceled", "Canceladas"]] as const
type View = typeof views[number][0]
/** Payables, or receivables outside the Caixa. The same list answers for expenses: every expense is a bill, paid or not. */
export default function Bills({ receivable, personnel }: { receivable?: boolean; personnel?: boolean }) {
  const { access, focus, lists } = useFinance(), command = useCommand(), { busy, blocked, error, send } = command
  const [view, setView] = useState<View>((focus.view as View) ?? "open"), [layout, setLayout] = useState<"list" | "calendar">("list"), [month, setMonth] = useState(monthStart(lists.today)), [offset, setOffset] = useState(0), [search, setSearch] = useState("")
  const [filter, setFilter] = useState<{ supplier?: string; category?: string; center?: string; account?: string; from?: string; to?: string; sort?: "amount" }>({ category: focus.category, supplier: focus.supplier, from: focus.from, to: focus.to })
  const [creating, setCreating] = useState(!!focus.create), [selected, setSelected] = useState<number | undefined>(focus.bill ? Number(focus.bill) : undefined), [picked, setPicked] = useState<Map<number, InstallmentRow>>(new Map()), [bulk, setBulk] = useState<"pay" | "date">(), [account, setAccount] = useState(""), [day, setDay] = useState(lists.today)
  const calendar = layout === "calendar", common = { side: receivable ? "receive" : "pay", search, supplier: filter.supplier, category: filter.category, center: filter.center, account: filter.account, sort: filter.sort, personnel }
  const { data, failed, problem, current } = useData<InstallmentPage>("bills?" + query(calendar ? { ...common, view: "all", from: month, to: monthEnd(month), limit: "500" } : { ...common, view, from: filter.from, to: filter.to, offset }))
  const change = (part: typeof filter) => { setFilter({ ...filter, ...part }); setOffset(0); setPicked(new Map()) }, active = Object.values(filter).filter(Boolean).length, list = [...picked.values()], sum = list.reduce((total, r) => total + r.amount - r.settled, 0)
  const pick = (row: InstallmentRow) => { const next = new Map(picked); if (!next.delete(row.id)) next.set(row.id, row); setPicked(next) }, finish = () => { setBulk(undefined); setPicked(new Map()) }
  return <Panel title={receivable ? "Contas a receber" : personnel ? "Pessoal" : "Contas a pagar"} action={access["finance.record"] && <Button variant="contained" color="primary" onClick={() => setCreating(true)}>{receivable ? "Nova receita" : "Nova despesa"}</Button>}>
    <Loaded what="contas" data={data} failed={failed} problem={problem}>{page => <div className={current ? "" : "opacity-60"}>
      {!calendar && <FilterGroup label="Situação" className="mb-3">{views.filter(([key]) => !receivable || key !== "scheduled").map(([key, label]) => <FilterButton key={key} pressed={view === key} tone={key === "overdue" && page.summary.overdue.count ? "danger" : "neutral"} count={key === "overdue" || key === "today" || key === "week" || key === "month" ? page.summary[key].count : undefined} onClick={() => { setView(key); setOffset(0); setPicked(new Map()) }}>{receivable && key === "paid" ? "Recebidas" : label}</FilterButton>)}</FilterGroup>}
      <div className="flex flex-wrap items-end gap-3"><SearchField className="min-w-[220px] flex-1" label="Buscar conta" placeholder="Descrição, nome ou nota" value={search} update={text => { setSearch(text); setOffset(0) }} /><FilterGroup label="Visualização"><FilterButton pressed={!calendar} onClick={() => setLayout("list")}>Lista</FilterButton><FilterButton pressed={calendar} onClick={() => setLayout("calendar")}>Calendário</FilterButton></FilterGroup></div>
      <details><summary className={summaryClass}>Filtros{active > 0 && ` · ${active}`}</summary><div className="grid gap-3 pb-3 sm:grid-cols-2">
        {!receivable && <SupplierSelect value={filter.supplier ?? ""} empty="Todos" change={supplier => change({ supplier: supplier || undefined })} />}<CategorySelect income={!!receivable} all="Todas" value={filter.category ?? ""} change={category => change({ category: category || undefined })} /><CenterSelect all="Todos" value={filter.center ?? ""} change={center => change({ center: center || undefined })} />
        <ChoiceGroup label="Conta usada ou agendada" maxButtons={0} placeholder="Todas" value={filter.account ?? ""} change={value => change({ account: value || undefined })} options={[["", "Todas"], ...lists.accounts.map(a => [a.id, a.name] as const)]} />
        {!calendar && <><Field type="date" label="Vence de" value={filter.from ?? ""} onChange={e => change({ from: e.target.value || undefined })} /><Field type="date" label="Até" value={filter.to ?? ""} onChange={e => change({ to: e.target.value || undefined })} /></>}
        <ChoiceGroup label="Ordem" value={filter.sort ?? "due"} change={value => change({ sort: value === "amount" ? "amount" : undefined })} options={[["due", "Vencimento"], ["amount", "Maior valor"]]} />{active > 0 && <Button className="self-end" onClick={() => { setFilter({}); setOffset(0) }}>Limpar filtros</Button>}
      </div></details>
      {page.hidden && <Notice severity="info">Há despesas com pessoal que sua função não mostra.</Notice>}
      {calendar ? <Calendar rows={page.rows} month={month} change={setMonth} choose={setSelected} /> : <>
        {view !== "canceled" && view !== "paid" && <Line label={`${page.total.count} ${page.total.count === 1 ? "parcela" : "parcelas"}`} value={reais(page.total.open)} strong />}
        {page.rows.length ? <BillRows rows={page.rows} choose={setSelected} picked={picked} pick={!receivable && (access["finance.pay"] || access["finance.edit"]) ? pick : undefined} /> : <Empty>{view === "overdue" ? "Nenhuma conta vencida." : "Nenhuma conta nesta lista."}</Empty>}
        <More offset={offset} more={page.more} step={100} change={setOffset} /></>}
      {list.length > 0 && <div className="sticky bottom-0 mt-3 grid gap-3 border-0 border-t-2 border-solid border-current bg-white py-3"><b>{list.length} marcadas · {reais(sum)}</b>
        {!bulk ? <div className={rowActions}>{access["finance.pay"] && <Button variant="contained" color="primary" disabled={blocked} onClick={() => setBulk("pay")}>Pagar marcadas</Button>}{access["finance.edit"] && <Button disabled={blocked} onClick={() => setBulk("date")}>Mudar vencimento</Button>}</div>
          : <form className="grid gap-3" onSubmit={e => { e.preventDefault(); if (bulk === "pay") void send("payMany", { ids: list.map(r => r.id), expectedCents: sum, account, on: day, method: "" }, finish, "Pagamentos registrados."); else void send("reschedule", { ids: list.map(r => r.id), dueOn: day }, finish) }}>
            {bulk === "pay" && <AccountChoice label="Saiu de" value={account} change={setAccount} />}<Field type="date" label={bulk === "pay" ? "Data do pagamento" : "Novo vencimento"} required value={day} input={bulk === "pay" ? { max: lists.today } : {}} onChange={e => setDay(e.target.value)} />{bulk === "pay" ? <RecentDays today={lists.today} value={day} choose={setDay} /> : <DueDays today={lists.today} value={day} choose={setDay} />}
            <Submit error={error} busy={busy} disabled={blocked || (bulk === "pay" && !account)} back={() => setBulk(undefined)}>{bulk === "pay" ? "Confirmar pagamento · " + reais(sum) : "Salvar"}</Submit></form>}</div>}
    </div>}</Loaded>
    {creating && <BillForm start={{ receivable, categoryId: personnel ? "salarios" : focus.category }} close={() => setCreating(false)} />}
    {selected !== undefined && <BillDetail key={selected} id={selected} close={() => setSelected(undefined)} />}
  </Panel>
}

export function SeriesPanel() {
  const { access } = useFinance(), { data, failed, problem } = useData<SeriesView[]>("series"), { busy, blocked, error, send } = useCommand(), [editing, setEditing] = useState<SeriesView>(), [ending, setEnding] = useState<number>(), [creating, setCreating] = useState(false)
  const every = ({ frequency, interval }: Rule) => interval === 1 ? { day: "Todo dia", week: "Toda semana", month: "Todo mês", year: "Todo ano" }[frequency] : `A cada ${interval} ${{ day: "dias", week: "semanas", month: "meses", year: "anos" }[frequency]}`
  return <Panel title="Contas recorrentes" action={access["finance.record"] && <Button variant="contained" color="primary" onClick={() => setCreating(true)}>Nova recorrência</Button>}><Loaded what="contas recorrentes" data={data} failed={failed} problem={problem}>{rows => rows.length ? <ul className="m-0 list-none p-0">{rows.map(s => <li key={s.id} className="border-0 border-t border-solid border-rule py-3">
    <div className="flex flex-wrap items-center justify-between gap-3"><span className="min-w-0 flex-[1_1_240px]"><b className="block">{s.description}</b><span className="text-muted">{[every(s.rule), s.party, s.category, s.ended ? "Encerrada" : s.next ? "próxima em " + dateLabel(s.next) : "sem próximas"].filter(Boolean).join(" · ")}</span></span><b>{reais(s.total)}{s.estimated && " est."}</b></div>
    {!s.ended && access["finance.edit"] && (ending === s.id ? <form className="mt-2 grid gap-2" onSubmit={e => { e.preventDefault(); void send("endSeries", { id: s.id, version: s.version, from: null }, () => setEnding(undefined), "Recorrência encerrada.") }}><p>As próximas previsões sem pagamento saem da lista.</p><Submit danger error={error} busy={busy} disabled={blocked} back={() => setEnding(undefined)}>Encerrar recorrência</Submit></form>
      : <div className={rowActions + " mt-2"}><Button onClick={() => setEditing(s)}>Alterar as próximas</Button><Button color="error" onClick={() => setEnding(s.id)}>Encerrar</Button></div>)}</li>)}</ul> : <Empty>Nenhuma conta recorrente.</Empty>}</Loaded>
    {creating && <BillForm start={{ repeat: true }} close={() => setCreating(false)} />}{editing && <BillForm series={{ view: editing, from: null }} close={() => setEditing(undefined)} />}</Panel>
}
