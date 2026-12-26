import { useRef, useState } from "react"
import Button from "@mui/material/Button"
import Checkbox from "@mui/material/Checkbox"
import Typography from "@mui/material/Typography"
import { download, request, requestId } from "./api"
import { cents } from "./cash"
import { dateLabel, financialDate } from "./finance"
import { useLive } from "./live"
import { noAccount, receivableViews, type Receivable, type ReceivableFilter, type ReceivablePage, type ReceivableView, type SettlementCommand, type SettlementPage, type SettlementRow } from "./receivables"
import { Notice } from "./Shell"
import { ledgerLine, managementPanel, managementRow, modalHeading, rowActions, summaryClass } from "./styles"
import { money } from "./ticketLabels"
import { RecentDays } from "./QuickFill"
import ReasonField from "./ReasonField"
import { ChoiceGroup, CloseButton, Field, Modal, SelectField, Loading } from "./ui"
import { useReport } from "./useReport"

const reais = (units: number) => money(units / 100)
const adjustReasons = { in: ["Taxa devolvida", "Chegou depois"], out: ["Tarifa cobrada depois", "Contestação do cliente"] }
const typed = (units: number) => (units / 100).toFixed(2).replace(".", ",")
const query = (values: Record<string, string | number | undefined>) => new URLSearchParams(Object.entries(values).flatMap(([k, v]) => v === undefined || v === "" ? [] : [[k, String(v)]])).toString()

/** Sends a change once per attempt: the same one tried again after a lost answer keeps its id. */
function useChange(done: () => void) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const attempt = useRef<{ id: string; body: string }>(undefined)
  async function send(command: SettlementCommand) {
    const body = JSON.stringify(command)
    if (attempt.current?.body !== body) attempt.current = { id: requestId(), body }
    setBusy(true)
    setError("")
    try {
      await request("/api/payments/settlements", { method: "POST", body: JSON.stringify({ ...command, requestId: attempt.current.id }) })
      done()
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Não foi possível registrar.") } finally { setBusy(false) }
  }
  return { busy, error, send }
}

function SettleDialog({ rows, today, close, done }: { rows: Receivable[]; today: string; close: () => void; done: () => void }) {
  const expected = rows.reduce((sum, r) => sum + r.net, 0)
  const [received, setReceived] = useState(typed(Math.max(0, expected)))
  const [on, setOn] = useState(today)
  const [note, setNote] = useState("")
  const { busy, error, send } = useChange(done)
  const units = cents(received)
  const difference = units === null ? 0 : units - expected
  return <Modal aria-labelledby="settle-title" onCancel={e => busy ? e.preventDefault() : close()}>
    <form className="grid gap-4" onSubmit={e => { e.preventDefault(); if (units !== null) void send({ action: "settle", paymentIds: rows.map(r => r.id), expectedCents: expected, receivedCents: units, receivedOn: on, note }) }}>
      <div className={modalHeading}><Typography variant="h2" id="settle-title">Confirmar repasse</Typography><CloseButton disabled={busy} onClick={close} /></div>
      <div>
        <div className={ledgerLine}><span>{rows.length} {rows.length === 1 ? "recebimento" : "recebimentos"} · {rows[0].account ?? "Sem conta"}</span><b>{reais(rows.reduce((sum, r) => sum + r.gross - r.refunded, 0))}</b></div>
        <div className={ledgerLine}><span>Taxas</span><b>− {reais(rows.reduce((sum, r) => sum + r.fee, 0))}</b></div>
        <div className={ledgerLine}><b>Esperado</b><strong>{reais(expected)}</strong></div>
      </div>
      <Field label="Valor que entrou na conta (R$)" required value={received} input={{ inputMode: "decimal", maxLength: 15 }} error={units === null} onChange={e => setReceived(e.target.value)} />
      <Field type="date" label="Data do depósito" required value={on} input={{ max: today }} onChange={e => setOn(e.target.value)} />
      <RecentDays today={today} value={on} choose={setOn} />
      {units !== null && difference !== 0 && <div role="status" className={ledgerLine + " text-danger"}><b>Diferença</b><strong>{reais(difference)}</strong></div>}
      {difference ? <ReasonField label="Explique a diferença" reasons={["Taxa diferente", "Tarifa do banco", "Falta um recebimento"]} value={note} change={setNote} />
        : <Field label="Observação (opcional)" value={note} input={{ maxLength: 240 }} onChange={e => setNote(e.target.value)} />}
      {error && <p role="alert" className="text-danger">{error}</p>}
      <Button type="submit" variant="contained" color="primary" disabled={busy || units === null || !on || on > today || (difference !== 0 && !note.trim())}>{busy ? "Registrando…" : "Confirmar repasse" + (units === null ? "" : " · " + reais(units))}</Button>
    </form>
  </Modal>
}

function Waiting({ filter, setFilter, refresh, changed, notice }: { filter: ReceivableFilter; setFilter: (filter: ReceivableFilter) => void; refresh: number; changed: (message: string) => void; notice: string }) {
  const { online, orders } = useLive()
  const [view, setView] = useState<ReceivableView>("today")
  const [offset, setOffset] = useState(0)
  const [picked, setPicked] = useState<Map<number, Receivable>>(new Map())
  const [settling, setSettling] = useState(false)
  const [problem, setProblem] = useState("")
  const { data, failed, current } = useReport<ReceivablePage>("/api/payments/receivables?" + query({ view, ...filter, offset }), online, refresh, orders)
  if (failed && !data) return <Notice severity="error">Falha ao carregar os repasses.</Notice>
  if (!data) return <Loading>Carregando repasses…</Loading>
  const { totals, rows, more, filters, today } = data
  // A refund made meanwhile changes what a marked payment is worth.
  const chosen = [...picked.values()].map(old => rows.find(r => r.id === old.id) ?? old)
  const account = chosen[0]?.accountId
  const change = (part: ReceivableFilter) => { setFilter({ ...filter, ...part }); setOffset(0); setPicked(new Map()) }
  const show = (next: ReceivableView) => { setView(next); setOffset(0); setPicked(new Map()) }
  // Only payments of one account can arrive in one deposit.
  const fitting = rows.filter(r => !chosen.length ? r.accountId === rows[0]?.accountId : r.accountId === account)
  const all = fitting.length > 0 && fitting.every(r => picked.has(r.id))
  const sum = totals[view]
  return <>
    {notice && <p role="status" className="!text-ok">{notice}</p>}
    <ChoiceGroup label="Repasses das operadoras" value={view} change={show} options={(Object.keys(receivableViews) as ReceivableView[]).map(key =>
      [key, receivableViews[key], { detail: `${reais(totals[key].net)} · ${totals[key].count}`, tone: key === "overdue" && totals[key].count ? "danger" : "neutral" }] as const)} />
    <details className="mt-2"><summary className={summaryClass}>Filtros{Object.values(filter).some(Boolean) && " · ativos"}</summary>
      <div className="grid gap-3 pb-3 sm:grid-cols-2">
        {([["account", "Conta", [...filters.accounts, { id: noAccount, name: "Sem conta" }]], ["terminal", "Maquininha", filters.terminals], ["method", "Forma de pagamento", filters.methods]] as const).map(([key, label, options]) =>
          <SelectField key={key} label={label} value={filter[key] ?? ""} onChange={e => change({ [key]: e.target.value || undefined })}><option value="">Todas</option>
            {options.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}</SelectField>)}
        <div className="grid grid-cols-2 gap-3">
          <Field type="date" label="Previsto de" value={filter.from ?? ""} onChange={e => change({ from: e.target.value || undefined })} />
          <Field type="date" label="Até" value={filter.to ?? ""} onChange={e => change({ to: e.target.value || undefined })} />
        </div>
      </div></details>
    <div className={current ? "" : "opacity-60"}>
      {rows.length > 0 ? <>
        <div className={ledgerLine}><span>Bruto {reais(sum.gross)} · Taxas {reais(sum.fees)}</span><b>Líquido esperado {reais(sum.net)}</b></div>
        <Button className="my-2" onClick={() => setPicked(all ? new Map() : new Map([...picked, ...fitting.map(r => [r.id, r] as const)]))}>{all ? "Desmarcar todos" : "Marcar todos" + (fitting.length < rows.length ? " de " + (fitting[0]?.account ?? "sem conta") : "")}</Button>
        <ul className="m-0 list-none p-0" aria-label="Recebimentos a conciliar">{rows.map(r => {
          const other = chosen.length > 0 && r.accountId !== account
          return <li key={r.id}><label className={`flex min-h-14 cursor-pointer items-center gap-2 border-0 border-t border-solid border-rule py-1.5 ${other ? "opacity-50" : ""}`}>
            <Checkbox color="success" checked={picked.has(r.id)} disabled={other} onChange={() => { const next = new Map(picked); if (!next.delete(r.id)) next.set(r.id, r); setPicked(next) }} />
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{r.order ? "#" + r.order : "Fiado"} · {[r.name, r.terminal].filter(Boolean).join(" · ")}
              <small>{dateLabel(financialDate(Date.parse(r.paidAt)))} · previsto {dateLabel(r.settlesOn)}{r.account && " · " + r.account}{r.refunded > 0 && " · devolvido " + reais(r.refunded)}</small></span>
            <span className="text-right"><b className="whitespace-nowrap">{reais(r.net)}</b><small className="whitespace-nowrap">{reais(r.gross)} − {reais(r.fee)}</small></span></label></li>
        })}</ul>
        <div className={rowActions + " my-3"}>{offset > 0 && <Button onClick={() => setOffset(Math.max(0, offset - 100))}>Anteriores</Button>}{more && <Button onClick={() => setOffset(offset + 100)}>Próximos</Button>}</div>
      </> : <p role="status">{view === "overdue" ? "Nenhum repasse atrasado." : view === "today" ? "Nenhum repasse previsto para hoje." : "Nenhum repasse futuro."}</p>}
      <Button disabled={!online} onClick={() => { setProblem(""); void download("/api/payments/receivables/csv?" + query(filter), "primos-repasses.csv").catch(() => setProblem("Não foi possível baixar.")) }}>Baixar CSV</Button>
      {problem && <p role="alert" className="!text-danger">{problem}</p>}
    </div>
    {chosen.length > 0 && <div className="sticky bottom-0 mt-3 flex flex-wrap items-center justify-between gap-3 border-0 border-t-2 border-solid border-current bg-white py-3">
      <b>{chosen.length} marcados · {reais(chosen.reduce((total, r) => total + r.net, 0))}</b>
      <Button variant="contained" color="primary" disabled={!online} onClick={() => setSettling(true)}>Confirmar repasse</Button></div>}
    {settling && <SettleDialog rows={chosen} today={today} close={() => setSettling(false)} done={() => { setSettling(false); setPicked(new Map()); changed("Repasse confirmado.") }} />}
  </>
}

function Settled({ row, today, changed }: { row: SettlementRow; today: string; changed: (message: string) => void }) {
  const [form, setForm] = useState<"adjust" | "cancel">()
  const [side, setSide] = useState<"in" | "out">("in")
  const [amount, setAmount] = useState("")
  const [on, setOn] = useState(today)
  const [reason, setReason] = useState("")
  const { online } = useLive()
  const { busy, error, send } = useChange(() => { setForm(undefined); setReason(""); setAmount(""); changed(form === "cancel" ? "Conciliação desfeita." : "Ajuste registrado.") })
  const units = cents(amount)
  // The usual adjustment is the one that closes the gap.
  const start = () => { setSide(row.difference < 0 ? "in" : "out"); setAmount(row.difference ? typed(Math.abs(row.difference)) : ""); setForm("adjust") }
  return <li className="border-0 border-t border-solid border-rule py-3">
    <div className="flex flex-wrap items-baseline justify-between gap-2"><b>{dateLabel(row.receivedOn)} · {row.account ?? "Sem conta"}</b>{row.canceled ? <s>{reais(row.received)}</s> : <b>{reais(row.received + row.adjustments.reduce((sum, a) => sum + a.amount, 0))}</b>}</div>
    <small>{row.payments.length} {row.payments.length === 1 ? "recebimento" : "recebimentos"} · esperado {reais(row.due)} · {row.actor}{row.note && " · " + row.note}</small>
    {row.canceled ? <small className="!text-danger">Desfeita por {row.canceled.by} · {row.canceled.reason}</small>
      : row.difference !== 0 && <small className="!text-danger font-semibold">Diferença {reais(row.difference)}</small>}
    {row.adjustments.map((a, i) => <small key={i}>Ajuste {dateLabel(a.on)} · {reais(a.amount)} · {a.reason} · {a.actor}</small>)}
    <details><summary className={summaryClass}>Ver recebimentos{!row.canceled && " e corrigir"}</summary>
      {row.payments.map(p => <div key={p.id} className={ledgerLine}><span>{p.order ? "#" + p.order : "Fiado"} · {[p.name, p.terminal].filter(Boolean).join(" · ")}</span><b>{reais(p.net)}</b></div>)}
      {!row.canceled && !form && <div className="mt-3 flex flex-wrap justify-between gap-3"><Button disabled={!online} onClick={start}>Registrar ajuste</Button><Button color="error" disabled={!online} onClick={() => setForm("cancel")}>Desfazer conciliação</Button></div>}
      {form && <form className="mt-3 grid gap-3 border-0 border-s-4 border-solid border-accent ps-3" onSubmit={e => {
        e.preventDefault()
        if (form === "cancel") void send({ action: "cancel", id: row.id, reason })
        else if (units) void send({ action: "adjust", id: row.id, amountCents: side === "in" ? units : -units, on, reason })
      }}>
        {form === "adjust" ? <>
          <ChoiceGroup label="Ajuste" value={side} change={next => { setSide(next); if (adjustReasons[side].includes(reason)) setReason("") }} options={[["in", "Entrou mais dinheiro"], ["out", "Operadora descontou"]]} />
          <Field label="Valor (R$)" required value={amount} input={{ inputMode: "decimal", maxLength: 15 }} error={!!amount && !units} onChange={e => setAmount(e.target.value)} />
          <Field type="date" label="Data" value={on} input={{ max: today }} onChange={e => setOn(e.target.value)} />
          <RecentDays today={today} value={on} choose={setOn} />
        </> : <p>Os recebimentos voltam para a lista de repasses a confirmar.</p>}
        <ReasonField reasons={form === "cancel" ? ["Confirmado por engano", "Valor errado", "Conta errada"] : adjustReasons[side]} value={reason} change={setReason} />
        {error && <p role="alert" className="!text-danger">{error}</p>}
        <div className={rowActions}><Button type="button" disabled={busy} onClick={() => setForm(undefined)}>Voltar</Button>
          <Button type="submit" variant="contained" color={form === "cancel" ? "error" : "primary"} disabled={busy || !reason.trim() || (form === "adjust" && (!units || !on || on > today))}>{form === "cancel" ? "Desfazer" : "Registrar ajuste"}</Button></div>
      </form>}
    </details>
  </li>
}

function Received({ filter, refresh, changed, notice }: { filter: ReceivableFilter; refresh: number; changed: (message: string) => void; notice: string }) {
  const { online, clock, orders } = useLive()
  const [offset, setOffset] = useState(0)
  const { data, failed } = useReport<SettlementPage>("/api/payments/settlements?" + query({ account: filter.account, offset }), online, refresh, orders)
  if (failed && !data) return <Notice severity="error">Falha ao carregar as conciliações.</Notice>
  if (!data) return <Loading>Carregando conciliações…</Loading>
  return <>
    {notice && <p role="status" className="!text-ok">{notice}</p>}
    <div className={managementRow}><span>Total recebido das operadoras</span><b>{reais(data.totals.received)}</b></div>
    {data.totals.open > 0 && <div className={managementRow + " text-danger"}><span>{data.totals.open} {data.totals.open === 1 ? "conciliação com diferença" : "conciliações com diferença"}</span><b>{reais(data.totals.difference)}</b></div>}
    {data.rows.length ? <ul className="m-0 list-none p-0" aria-label="Conciliações">{data.rows.map(row => <Settled key={row.id} row={row} today={financialDate(clock)} changed={changed} />)}</ul> : <p>Nenhum repasse conciliado.</p>}
    <div className={rowActions}>{offset > 0 && <Button onClick={() => setOffset(Math.max(0, offset - 50))}>Mais recentes</Button>}{data.more && <Button onClick={() => setOffset(offset + 50)}>Anteriores</Button>}</div>
  </>
}

/** Gestão → Repasses: provider money still to arrive and what already did. Sales are not counted here again. */
export default function ReceivablesPanel({ refresh }: { refresh: number }) {
  const [page, setPage] = useState<"waiting" | "received">("waiting")
  const [filter, setFilter] = useState<ReceivableFilter>({})
  const [changes, setChanges] = useState(0)
  const [notice, setNotice] = useState("")
  const changed = (message: string) => { setNotice(message); setChanges(n => n + 1) }
  return <section className={managementPanel}>
    <Typography variant="h2">Repasses e conciliação</Typography>
    <ChoiceGroup className="my-3" label="Situação" value={page} change={value => { setPage(value); setNotice("") }} options={[["waiting", "A receber"], ["received", "Recebidos"]]} />
    {page === "waiting" ? <Waiting filter={filter} setFilter={setFilter} refresh={refresh + changes} changed={changed} notice={notice} />
      : <Received filter={filter} refresh={refresh + changes} changed={changed} notice={notice} />}
  </section>
}
