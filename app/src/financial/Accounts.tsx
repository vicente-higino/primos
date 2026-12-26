import { useState } from "react"
import Button from "@mui/material/Button"
import Checkbox from "@mui/material/Checkbox"
import { dateLabel } from "../finance"
import { RecentDays } from "../QuickFill"
import ReasonField from "../ReasonField"
import SearchField from "../SearchField"
import { Notice } from "../Shell"
import { checkLabel, formRow, metrics, rowActions, summaryClass } from "../styles"
import { ChoiceGroup, Empty, Field, SelectField } from "../ui"
import { BillDetail, BillForm, type BillStart } from "./Bills"
import { query, useCommand, useData, useFinance } from "./context"
import { accountKinds, drawerAccount, movementKinds, ownerKinds, type Account, type AccountKind, type AccountsView, type Movement, type MovementPage, type OwnerKind } from "./model"
import { AccountChoice, DataTable, Dialog, Line, Loaded, Money, More, Panel, PeriodPicker, periodOf, read, ReasonForm, reais, shortDate, Submit, typed } from "./parts"

function AccountForm({ account, close }: { account?: Account; close: () => void }) {
  const { lists } = useFinance(), { busy, blocked, error, send } = useCommand(), drawer = account?.kind === "drawer"
  const [name, setName] = useState(account?.name ?? ""), [kind, setKind] = useState<AccountKind>(account?.kind ?? "checking"), [institution, setInstitution] = useState(account?.institution ?? ""), [reference, setReference] = useState(account?.reference ?? ""), [notes, setNotes] = useState(account?.notes ?? "")
  const [opening, setOpening] = useState(account?.opening != null && !drawer ? typed(account.opening) : ""), [on, setOn] = useState(account?.openingOn ?? lists.today), [inFunds, setInFunds] = useState(account?.inFunds ?? true), cents = opening.trim() ? read(opening) : null
  return <Dialog title={account ? "Editar conta" : "Nova conta"} busy={busy} close={close}><form className="grid gap-4" onSubmit={e => { e.preventDefault(); void send("saveAccount", { id: account?.id, version: account?.version, fields: { name, kind, institution, reference, notes, inFunds, openingCents: drawer ? null : cents, openingOn: drawer || cents !== null ? on : null } }, close, "Conta salva.") }}>
    <Field label="Nome" required value={name} input={{ maxLength: 60 }} onChange={e => setName(e.target.value)} />
    {!drawer && <SelectField label="Tipo" value={kind} onChange={e => setKind(e.target.value as AccountKind)}>{Object.entries(accountKinds).filter(([k]) => k !== "drawer").map(([k, label]) => <option key={k} value={k}>{label}</option>)}</SelectField>}
    {drawer ? <Field type="date" label="Contar a partir de" required value={on} input={{ max: lists.today }} onChange={e => setOn(e.target.value)} />
      : <div className={formRow}><Money label="Saldo inicial (R$)" required={false} signed value={opening} change={setOpening} hint={cents === null && !opening.trim() ? "Sem ele, a conta não tem saldo." : undefined} /><Field type="date" label="No início do dia" value={on} input={{ max: lists.today }} onChange={e => setOn(e.target.value)} /></div>}
    <label className={checkLabel}><Checkbox color="success" checked={inFunds} onChange={e => setInFunds(e.target.checked)} />Somar no dinheiro disponível</label>
    <details><summary className={summaryClass}>Mais detalhes</summary><div className="grid gap-4 pb-2"><Field label="Instituição" value={institution} input={{ maxLength: 80 }} onChange={e => setInstitution(e.target.value)} /><Field label="Referência interna" value={reference} input={{ maxLength: 80 }} onChange={e => setReference(e.target.value)} /><Field label="Observações" multiline minRows={2} value={notes} onChange={e => setNotes(e.target.value.slice(0, 500))} /></div></details>
    <Submit error={error} busy={busy} disabled={blocked || !name.trim() || (!!opening.trim() && cents === null) || !on}>Salvar conta</Submit>
  </form></Dialog>
}

type Move = { from?: string; to?: string; cents?: number; on?: string; cashMovementId?: number; afterShiftId?: number }
function TransferForm({ start = {}, close }: { start?: Move; close: () => void }) {
  const { lists } = useFinance(), { busy, blocked, error, send } = useCommand(), fixed = start.cashMovementId !== undefined || start.afterShiftId !== undefined
  const [from, setFrom] = useState(start.from ?? ""), [to, setTo] = useState(start.to ?? ""), [value, setValue] = useState(start.cents ? typed(start.cents) : ""), [on, setOn] = useState(start.on ?? lists.today), [note, setNote] = useState(""), cents = read(value), drawer = from === drawerAccount || to === drawerAccount
  return <Dialog title={fixed ? "Informar destino" : "Transferir entre contas"} busy={busy} close={close}><form className="grid gap-4" onSubmit={e => { e.preventDefault(); void send("transfer", { from, to, cents, on: drawer && !fixed ? lists.today : on, note, cashMovementId: start.cashMovementId, afterShiftId: start.afterShiftId }, close, "Transferência registrada.") }}>
    {!(fixed && start.from) && <AccountChoice label="Sai de" value={from} change={setFrom} except={to} drawer={!fixed} />}{!(fixed && start.to) && <AccountChoice label="Entra em" value={to} change={setTo} except={from} drawer={!fixed} />}
    {fixed ? <Line label={`Caixa físico · ${dateLabel(on)}`} value={reais(start.cents!)} strong /> : <><Money label="Valor (R$)" value={value} change={setValue} />{!drawer && <><Field type="date" label="Data" required value={on} input={{ max: lists.today }} onChange={e => setOn(e.target.value)} /><RecentDays today={lists.today} value={on} choose={setOn} /></>}{drawer && lists.drawerOpen && <Notice severity="info">Entra no turno aberto como {from === drawerAccount ? "sangria" : "suprimento"}.</Notice>}</>}
    <Field label="Observação (opcional)" value={note} input={{ maxLength: 240 }} onChange={e => setNote(e.target.value)} />
    <Submit error={error} busy={busy} disabled={blocked || !from || !to || !cents || cents < 0}>Transferir{cents ? " · " + reais(cents) : ""}</Submit>
  </form></Dialog>
}

function AdjustForm({ account, close }: { account: Account; close: () => void }) {
  const { lists } = useFinance(), { busy, blocked, error, send } = useCommand(), [value, setValue] = useState(""), [note, setNote] = useState(""), cents = read(value), difference = cents === null ? 0 : cents - account.balance!
  return <Dialog title={"Ajustar saldo · " + account.name} busy={busy} close={close}><form className="grid gap-4" onSubmit={e => { e.preventDefault(); void send("adjustBalance", { account: account.id, expectedCents: account.balance, actualCents: cents, on: lists.today, note }, close, "Ajuste registrado.") }}>
    <Line label="Saldo registrado" value={reais(account.balance!)} /><Money label="Saldo real hoje (R$)" signed value={value} change={setValue} />{difference !== 0 && cents !== null && <Line label="Ajuste" value={reais(difference)} strong />}
    <ReasonField reasons={["Tarifa do banco", "Rendimento", "Lançamento esquecido"]} value={note} change={setNote} /><Submit error={error} busy={busy} disabled={blocked || cents === null || !difference || !note.trim()}>Registrar ajuste</Submit></form></Dialog>
}

export function OwnerForm({ close, start }: { close: () => void; start?: { cents: number; on: string; cashMovementId: number; incoming: boolean } }) {
  const { lists } = useFinance(), { busy, blocked, error, send } = useCommand(), [kind, setKind] = useState<OwnerKind>(start?.incoming ? "contribution" : "withdrawal"), [account, setAccount] = useState(start ? drawerAccount : ""), [value, setValue] = useState(start ? typed(start.cents) : ""), [on, setOn] = useState(start?.on ?? lists.today), [note, setNote] = useState(""), cents = read(value)
  return <Dialog title="Movimento dos sócios" busy={busy} close={close}><form className="grid gap-4" onSubmit={e => { e.preventDefault(); void send("owner", { kind, account, cents, on: account === drawerAccount && !start ? lists.today : on, note, cashMovementId: start?.cashMovementId }, close, "Movimento registrado.") }}>
    <ChoiceGroup label="Tipo" value={kind} change={setKind} options={(Object.keys(ownerKinds) as OwnerKind[]).filter(k => !start || (k === "contribution") === start.incoming).map(k => [k, ownerKinds[k]] as const)} />
    {start ? <Line label={"Caixa físico · " + dateLabel(on)} value={reais(start.cents)} strong /> : <><Money label="Valor (R$)" value={value} change={setValue} /><AccountChoice label={kind === "contribution" ? "Entrou em" : "Saiu de"} value={account} change={setAccount} /><Field type="date" label="Data" required value={on} input={{ max: lists.today }} onChange={e => setOn(e.target.value)} /><RecentDays today={lists.today} value={on} choose={setOn} /></>}
    <Field label="Observação (opcional)" value={note} input={{ maxLength: 240 }} onChange={e => setNote(e.target.value)} /><Submit error={error} busy={busy} disabled={blocked || !account || !cents || cents < 0}>Registrar{cents ? " · " + reais(cents) : ""}</Submit></form></Dialog>
}

type Open = { type: "account"; account?: Account } | { type: "transfer"; start?: Move } | { type: "adjust"; account: Account } | { type: "bill"; start: BillStart } | { type: "owner"; start: { cents: number; on: string; cashMovementId: number; incoming: boolean } }
export default function Accounts() {
  const { access, open: go } = useFinance(), { data, failed, problem } = useData<AccountsView>("accounts"), { busy, blocked, error, send } = useCommand(), [dialog, setDialog] = useState<Open>(), manage = access["finance.accounts"], [archived, setArchived] = useState(false)
  return <><Loaded what="contas" data={data} failed={failed} problem={problem}>{view => { const shown = view.accounts.filter(a => a.archived === archived); return <div className="grid gap-4">
    <Panel title="Dinheiro disponível" action={manage && <div className={rowActions}><Button variant="contained" color="primary" onClick={() => setDialog({ type: "transfer" })}>Transferir</Button><Button onClick={() => setDialog({ type: "account" })}>Nova conta</Button></div>}>
      <strong className="block text-3xl">{reais(view.funds)}</strong>
      {view.missing > 0 && <Notice severity="warning">{view.missing} {view.missing === 1 ? "conta sem saldo inicial está" : "contas sem saldo inicial estão"} fora do total.</Notice>}
      {view.unassigned.count > 0 && <Notice severity="warning">{view.unassigned.count} recebimentos deste mês sem conta, {reais(view.unassigned.total)}. Escolha a conta de cada forma em Gestão → Pagamentos.</Notice>}
    </Panel>
    {!archived && (view.gaps.length > 0 || view.loose.length > 0) && <Panel title="Dinheiro do caixa sem destino"><ul className="m-0 list-none p-0">
      {view.gaps.map(g => <li key={"g" + g.shiftId} className="flex flex-wrap items-center justify-between gap-3 border-0 border-t border-solid border-rule py-3"><span className="min-w-0 flex-[1_1_240px]"><b className="block">{g.amount < 0 ? "Retirado" : "Colocado"} entre os turnos #{g.after} e #{g.shiftId}</b><span className="text-muted">{dateLabel(g.on)} · fundo diferente da última contagem</span></span><b>{reais(Math.abs(g.amount))}</b>
        {manage && g.after && <Button disabled={blocked} onClick={() => setDialog({ type: "transfer", start: { ...(g.amount < 0 ? { from: drawerAccount } : { to: drawerAccount }), cents: Math.abs(g.amount), on: g.on, afterShiftId: g.after! } })}>Informar destino</Button>}</li>)}
      {view.loose.map(l => <li key={l.id} className="grid gap-2 border-0 border-t border-solid border-rule py-3"><div className="flex flex-wrap justify-between gap-3"><span><b className="block">{l.amount < 0 ? "Sangria" : "Suprimento"} · {l.reason}</b><span className="text-muted">{dateLabel(l.on)} · {l.actor}</span></span><b>{reais(Math.abs(l.amount))}</b></div>
        <div className={rowActions}>{access["finance.record"] && access["finance.pay"] && <Button onClick={() => setDialog({ type: "bill", start: { receivable: l.amount > 0, description: l.reason, cents: Math.abs(l.amount), cashMovementId: l.id, on: l.on } })}>{l.amount < 0 ? "Foi uma despesa" : "Foi uma receita"}</Button>}{manage && <Button onClick={() => setDialog({ type: "transfer", start: { ...(l.amount < 0 ? { from: drawerAccount } : { to: drawerAccount }), cents: Math.abs(l.amount), on: l.on, cashMovementId: l.id } })}>{l.amount < 0 ? "Foi para outra conta" : "Veio de outra conta"}</Button>}{access["finance.owners"] && <Button onClick={() => setDialog({ type: "owner", start: { cents: Math.abs(l.amount), on: l.on, cashMovementId: l.id, incoming: l.amount > 0 } })}>Sócios</Button>}</div></li>)}</ul></Panel>}
    {shown.map(a => <Panel key={a.id} title={a.name} action={<Button onClick={() => go("movements", { account: a.id })}>Extrato</Button>}>
      <p className="mt-0! mb-2!">{[accountKinds[a.kind], a.institution, a.reference, !a.inFunds && "fora do disponível"].filter(Boolean).join(" · ")}</p>
      {a.balance === null ? <Notice severity="info">Sem saldo inicial.</Notice> : <><strong className={`block text-2xl ${a.balance < 0 ? "text-danger" : ""}`}>{reais(a.balance)}</strong>
        <div className={metrics + " my-3"}><span>Entrou no mês<strong>{reais(a.month.in)}</strong></span><span>Saiu no mês<strong>{reais(a.month.out)}</strong></span><span>Previsto em 30 dias<strong>{reais(a.projected!)}</strong></span>{a.kind !== "drawer" && <><span>Conciliado<strong>{reais(a.reconciled!)}</strong></span><span>A conferir<strong>{a.pending.count}</strong></span></>}</div>
        <small>{a.kind === "drawer" ? `Contado desde ${dateLabel(a.openingOn!)}` : `Saldo inicial ${reais(a.opening!)} em ${dateLabel(a.openingOn!)}`}{a.kind !== "drawer" && ` · última conciliação ${a.reconciledAt ? new Date(a.reconciledAt).toLocaleDateString("pt-BR") : "nenhuma"}`}</small></>}
      {manage && <div className={rowActions + " mt-3"}><Button onClick={() => setDialog({ type: "account", account: a })}>{a.balance === null ? "Informar saldo inicial" : "Editar"}</Button>{a.kind !== "drawer" && !a.archived && a.balance !== null && <Button onClick={() => setDialog({ type: "adjust", account: a })}>Ajustar saldo</Button>}
        {a.kind !== "drawer" && <Button disabled={blocked} className="min-[761px]:ml-auto" onClick={() => void send("archiveAccount", { id: a.id, version: a.version, archived: !a.archived })}>{busy ? "Salvando…" : a.archived ? "Restaurar" : "Arquivar"}</Button>}</div>}
    </Panel>)}
    {error && <p role="alert" className="text-danger">{error}</p>}
    {view.accounts.some(a => a.archived) && <Button className="justify-self-start" onClick={() => setArchived(!archived)}>{archived ? "Ver contas em uso" : "Ver contas arquivadas"}</Button>}
  </div> }}</Loaded>
    {dialog?.type === "account" && <AccountForm account={dialog.account} close={() => setDialog(undefined)} />}{dialog?.type === "transfer" && <TransferForm start={dialog.start} close={() => setDialog(undefined)} />}{dialog?.type === "adjust" && <AdjustForm account={dialog.account} close={() => setDialog(undefined)} />}
    {dialog?.type === "bill" && <BillForm start={dialog.start} close={() => setDialog(undefined)} />}{dialog?.type === "owner" && <OwnerForm start={dialog.start} close={() => setDialog(undefined)} />}</>
}

export function Movements() {
  const { focus, lists, access } = useFinance(), command = useCommand(), { busy, blocked, error, send } = command
  const [period, setPeriod] = useState(periodOf("month", lists.today)), [account, setAccount] = useState(focus.account ?? ""), [kind, setKind] = useState(focus.kind ?? ""), [search, setSearch] = useState(""), [pending, setPending] = useState(false), [offset, setOffset] = useState(0), [picked, setPicked] = useState<Movement>(), [bill, setBill] = useState<number>()
  const { data, failed, problem, current } = useData<MovementPage>("movements?" + query({ account, kind, search, pending, from: period.from, to: period.to, offset }))
  const reversible = (m: Movement) => access["finance.edit"] && m.entryId && !m.reversed && !m.reversal && !m.billId && ["transfer", "adjustment", "owner", "courier", "supplier"].includes(m.kind)
  return <Panel title="Movimentações"><PeriodPicker value={period} change={p => { setPeriod(p); setOffset(0) }} options={["today", "week", "month", "last", "custom"]} />
    <div className="my-3 grid gap-3 sm:grid-cols-2"><SelectField label="Conta" value={account} onChange={e => { setAccount(e.target.value as string); setOffset(0) }}><option value="">Todas</option>{lists.accounts.filter(a => a.ready).map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</SelectField>
      <SelectField label="Tipo" value={kind} onChange={e => { setKind(e.target.value as string); setOffset(0) }}><option value="">Todos</option>{Object.entries(movementKinds).filter(([k]) => k !== "opening").map(([k, label]) => <option key={k} value={k}>{label}</option>)}</SelectField>
      <SearchField label="Buscar movimentação" value={search} update={text => { setSearch(text); setOffset(0) }} /><label className={checkLabel}><Checkbox color="success" checked={pending} onChange={e => { setPending(e.target.checked); setOffset(0) }} />Só as não conciliadas</label></div>
    <Loaded what="movimentações" data={data} failed={failed} problem={problem}>{page => <div className={current ? "" : "opacity-60"}><Line label="Entradas" value={reais(page.in)} /><Line label="Saídas" value={reais(page.out)} />
      {page.rows.length ? <DataTable label="Movimentações" open={key => { const row = page.rows.find(r => r.ref + r.accountId === key)!; if (row.billId) setBill(row.billId); else { command.setError(""); setPicked(row) } }} columns={[{ title: "Descrição" }, { title: "Data" }, { title: "Conta" }, { title: "Conferida" }, { title: "Valor", end: true }]}
        rows={page.rows.map(m => ({ key: m.ref + m.accountId, tone: m.reversed || m.reversal ? "text-muted" : "", cells: [m.description, shortDate(m.on), m.account, m.reconciled ? "Sim" : "—", <b key="v" className={m.amount < 0 ? "" : "text-ok"}>{m.amount > 0 && "+"}{reais(m.amount)}</b>] }))} /> : <Empty>Nenhuma movimentação neste período.</Empty>}<More offset={offset} more={page.more} step={100} change={setOffset} /></div>}</Loaded>
    {picked && <Dialog title={picked.description} busy={busy} close={() => setPicked(undefined)}><div><Line label={movementKinds[picked.kind]} value={reais(picked.amount)} strong /><Line label="Data" value={dateLabel(picked.on)} /><Line label="Conta" value={picked.account} />{picked.actor && <Line label="Registrado por" value={picked.actor} />}<Line label="Referência" value={picked.ref} />{(picked.reversed || picked.reversal) && <Line label="Situação" value={picked.reversal ? "É um estorno" : "Estornada"} />}</div>
      {reversible(picked) && <ReasonForm reasons={["Valor errado", "Conta errada", "Lançado duas vezes", ...(picked.ref.startsWith("cash:") ? ["Classificação errada"] : [])]} label={picked.ref.startsWith("cash:") ? "Motivo do estorno ou da nova classificação" : "Motivo do estorno"} action="Estornar" busy={busy} blocked={blocked} error={error} back={() => setPicked(undefined)} send={reason => void send("reverse", { id: picked.entryId, reason }, () => setPicked(undefined), "Estorno registrado.")} />}</Dialog>}
    {bill !== undefined && <BillDetail id={bill} close={() => setBill(undefined)} />}</Panel>
}
