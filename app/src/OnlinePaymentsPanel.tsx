import { useEffect, useState, type ReactNode } from "react"
import Button from "@mui/material/Button"
import { ApiError, request } from "./api"
import { dateLabel, financialDate, validPeriod } from "./finance"
import { Dialog, Line, Loaded, Panel, periodOf, reais, type Period, type PeriodName } from "./financial/parts"
import { useLive } from "./live"
import { groups, kinds, lookupLabels, origins, type Group, type Kind, type OnlinePaymentCheck, type OnlinePaymentDetail, type OnlinePaymentPage, type Origin, type RefundState, type Status } from "./onlinePayments"
import type { Access } from "./permissions"
import { Notice } from "./Shell"
import Returns from "./store/Returns"
import { useStoreCall } from "./store/useStoreCall"
import { rowActions, summaryClass } from "./styles"
import { ChoiceGroup, Empty, Field } from "./ui"
import { useReport } from "./useReport"

type Opened = { id: string; number: string }
type OrderView = (opened: Opened, close: () => void) => ReactNode
const pageSize = 50
const stamp = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }), at = (time: string) => stamp.format(new Date(time)).replace(", ", " · ")
const periods = [["today", "Hoje"], ["week", "7 dias"], ["thirty", "30 dias"], ["last", "Mês passado"], ["custom", "Escolher"]] as const
const tones: Record<Status["group"], string> = { paid: "text-ok", returned: "text-info", waiting: "text-warning", unpaid: "text-muted", attention: "text-danger" }
const refundLabels: Record<RefundState, string> = { pending: "Enviando", confirmed: "Devolvido", refused: "Recusado pelo Mercado Pago", review: "Conferir no Mercado Pago", manual: "Resolvido fora do Primos" }
const nameOf = (p: { order: string | null; code: string }) => p.order ? "#" + p.order : p.code

function Check({ id }: { id: string }) {
  const { online } = useLive(), [busy, setBusy] = useState(false), [error, setError] = useState(""), [result, setResult] = useState<OnlinePaymentCheck>()
  async function check() {
    setBusy(true); setError(""); setResult(undefined)
    try { setResult(await request<OnlinePaymentCheck>(`/api/payments/online/${id}/check`, { method: "POST", body: "{}", signal: AbortSignal.timeout(30_000) })) }
    catch (reason) { setError(reason instanceof ApiError ? reason.message : "Sem resposta. Tente de novo.") } finally { setBusy(false) }
  }
  const seen = result?.lookup
  return <section className="grid gap-3" aria-label="Situação no Mercado Pago">
    <Button variant="contained" color="primary" className="min-h-12 justify-self-start max-[760px]:w-full" disabled={busy || !online} onClick={() => void check()}>{busy ? "Conferindo…" : "Conferir no Mercado Pago"}</Button>
    {error && <p role="alert" className="text-danger">{error}</p>}
    {result && <div role="status" className="grid gap-2" ref={shown}>
      {!seen ? <Notice severity="warning">O Mercado Pago não encontrou esta cobrança na conta atual.</Notice>
        : result.differences.length ? <Notice severity="warning"><b>Diferente do Primos</b>{result.differences.map(text => <div key={text}>{text}</div>)}</Notice>
        : <Notice severity="success">Igual no Primos e no Mercado Pago.</Notice>}
      {seen && <div><Line label="Situação no Mercado Pago" value={lookupLabels[seen.state] + (seen.disputed ? " · contestado" : "")} /><Line label="Valor" value={reais(seen.cents)} /><Line label="Devolvido" value={reais(seen.refundedCents)} /></div>}
    </div>}
  </section>
}

/** On a phone the answer comes below what is on the screen. */
const shown = (element: HTMLElement | null) => element?.scrollIntoView({ block: "nearest" })
/** A number to paste in Mercado Pago's own site. */
function Copy({ label, value }: { label: string; value: string }) {
  const [state, setState] = useState("")
  // The clipboard is missing on plain HTTP, where the number can still be selected.
  const copy = async () => { try { await navigator.clipboard.writeText(value); setState("Copiado") } catch { setState("Selecione o número e copie") } }
  return <div className="flex flex-wrap items-center justify-between gap-2 border-0 border-t border-solid border-rule py-2">
    <span className="min-w-0 flex-1">{label}<b className="block select-all [overflow-wrap:anywhere]">{value}</b></span>
    <span className="flex items-center gap-2"><span role="status">{state}</span><Button className="min-h-12" aria-label={`Copiar ${label.toLowerCase()}`} onClick={() => void copy()}>Copiar</Button></span></div>
}

function Detail({ id, refresh, close, open, order }: { id: string; refresh: number; close: () => void; open: (id: string) => void; order?: (opened: Opened) => void }) {
  const { online, orders } = useLive(), report = useReport<OnlinePaymentDetail>("/api/payments/online/" + id, online, refresh, orders)
  return <Dialog wide title={report.data ? "Pagamento " + nameOf(report.data) : "Pagamento"} close={close}><Loaded what="pagamento" {...report}>{p => <>
    <div>
      <Line label={<b className={tones[p.status.group]}>{p.status.label}</b>} value={reais(p.cents)} strong />
      {p.returned > 0 && <><Line label="Devolvido" value={"− " + reais(p.returned)} /><Line label="Líquido" value={reais(p.cents - p.returned)} /></>}
      <Line label="Forma" value={`${kinds[p.kind]} · ${origins[p.origin]}`} />
      <Line label="Cliente" value={<span className="whitespace-normal">{p.customer}</span>} />
      {p.order && <Line label="Código do pedido online" value={p.code} />}
      <Line label="Cobrança criada" value={at(p.createdAt)} />
      {p.confirmedAt ? <Line label="Pagamento confirmado" value={at(p.confirmedAt)} /> : <Line label="Válido até" value={at(p.expiresAt)} />}
      {p.money && <><Line label="Taxa cadastrada" value={p.money.fee === null ? "Sem taxa cadastrada" : reais(p.money.fee)} />
        <Line label="Conta" value={p.money.account ?? "Sem conta"} />{p.money.settlesOn && <Line label="Repasse previsto" value={dateLabel(p.money.settlesOn)} />}</>}
      {p.reference && <Copy label="Número do pagamento" value={p.reference} />}
      {p.operation && <Copy label="Número da operação" value={p.operation} />}
    </div>
    {order && p.orderId && p.order && <Button className="min-h-12 justify-self-start max-[760px]:w-full" onClick={() => order({ id: p.orderId!, number: p.order! })}>Abrir pedido #{p.order}</Button>}
    <Check key={p.id} id={p.id} />
    {p.refunds.length > 0 && <section aria-label="Devoluções"><b>Devoluções</b>{p.refunds.map(r => <Line key={r.id} label={<>{refundLabels[r.state]}<small className="block text-muted">{at(r.finishedAt ?? r.at)} · {r.by}</small></>} value={reais(r.cents)} />)}</section>}
    {p.others.length > 0 && <section aria-label="Outras tentativas"><b>Outras tentativas deste pedido</b><ul className="m-0 list-none p-0">{p.others.map(o => <li key={o.id} className="flex flex-wrap items-center justify-between gap-3 border-0 border-t border-solid border-rule py-2">
      <span>{kinds[o.kind]} · {reais(o.cents)} · <b className={tones[o.status.group]}>{o.status.label}</b><small className="block text-muted">{at(o.at)}</small></span><Button className="min-h-12" onClick={() => open(o.id)}>Ver tentativa</Button></li>)}</ul></section>}
    <details open><summary className={summaryClass}>Histórico do pedido online</summary><ol className="m-0 list-none p-0">{p.events.map((e, i) => <li key={i} className="border-0 border-t border-solid border-rule py-2"><b>{e.action}</b>{e.detail && " · " + e.detail}<small className="block text-muted">{at(e.at)} · {e.actor}</small></li>)}</ol></details>
  </>}</Loaded></Dialog>
}

/** Gestão → Pagamentos online: what was charged through Mercado Pago, paid or not. The Caixa's machines are not here. */
export default function OnlinePaymentsPanel({ access, refresh, order }: { access: Access; refresh: number; order?: OrderView }) {
  const { online, clock, orders } = useLive(), today = financialDate(clock)
  const [choice, setChoice] = useState<PeriodName>("week"), [dates, setDates] = useState<Pick<Period, "from" | "to">>({ from: today, to: today })
  const [group, setGroup] = useState<Group>("all"), [origin, setOrigin] = useState<Origin | "all">("all"), [kind, setKind] = useState<Kind | "all">("all")
  const [typed, setTyped] = useState(""), [search, setSearch] = useState(""), [offset, setOffset] = useState(0)
  const [opened, setOpened] = useState<string>(), [seen, setSeen] = useState<Opened>(), [changes, setChanges] = useState(0)
  const call = useStoreCall()
  useEffect(() => { const timer = setTimeout(() => { setSearch(typed.trim()); setOffset(0) }, 300); return () => clearTimeout(timer) }, [typed])
  const { from, to } = choice === "custom" ? dates : periodOf(choice, today), valid = validPeriod(from, to, today)
  const report = useReport<OnlinePaymentPage>("/api/payments/online", online && valid, refresh + changes, orders, JSON.stringify({ from, to, group, origin, kind, search, offset }))
  const pick = <T,>(set: (value: T) => void) => (value: T) => { set(value); setOffset(0) }
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
    {report.data && report.data.returns.length > 0 && <Returns rows={report.data.returns} call={call} refresh={() => setChanges(n => n + 1)} />}
    {report.data && report.data.attention > 0 && !access["orders.refund"] && <Notice severity="warning">{report.data.attention} {report.data.attention === 1 ? "pagamento espera" : "pagamentos esperam"} a decisão de quem pode registrar reembolsos.</Notice>}
    <Panel>
      <div className="grid gap-4">
        <ChoiceGroup label="Período" value={choice} change={next => { if (next === "custom") setDates({ from, to }); pick(setChoice)(next) }} options={periods} />
        {choice === "custom" && <div className="grid grid-cols-2 gap-3 max-[420px]:grid-cols-1"><Field type="date" label="De" value={from} input={{ min: "2020-01-01", max: today }} onChange={e => pick(setDates)({ from: e.target.value, to })} /><Field type="date" label="Até" value={to} input={{ min: from, max: today }} onChange={e => pick(setDates)({ from, to: e.target.value })} /></div>}
        {!valid && <p role="alert" className="text-danger!">Escolha um período de até um ano, terminando hoje ou antes.</p>}
        <Field label="Buscar" type="search" value={typed} placeholder="Pedido, cliente ou número do Mercado Pago" input={{ maxLength: 80, autoComplete: "off", enterKeyHint: "search" }} onChange={e => setTyped(e.target.value)} />
        <details><summary className={summaryClass}>Filtros{(origin !== "all" || kind !== "all") && " · " + [origin !== "all" && origins[origin], kind !== "all" && kinds[kind]].filter(Boolean).join(" · ")}</summary><div className="grid grid-cols-2 gap-4 max-[960px]:grid-cols-1">
          <ChoiceGroup label="Origem" value={origin} change={pick(setOrigin)} options={[["all", "Todas"], ...Object.entries(origins) as [Origin, string][]]} />
          <ChoiceGroup label="Forma" value={kind} change={pick(setKind)} options={[["all", "Todas"], ...Object.entries(kinds) as [Kind, string][]]} />
        </div></details>
        {valid && <Loaded what="pagamentos" {...report}>{({ rows, more, counts, received, returned }) => <div aria-busy={!report.current} className={`grid gap-4 ${report.current ? "" : "opacity-60"}`}>
          <ChoiceGroup label="Situação" value={group} change={pick(setGroup)} options={(Object.keys(groups) as Group[]).map(key => [key, groups[key], { detail: String(counts[key]), tone: key === "attention" && counts[key] ? "danger" : "neutral" }] as const)} />
          <div role="group" aria-label="Totais do período"><Line label="Recebido" value={reais(received)} /><Line label="Devolvido" value={"− " + reais(returned)} /><Line label="Líquido, antes das taxas" value={reais(received - returned)} strong /></div>
          {rows.length ? <ul className="m-0 list-none p-0" aria-label="Pagamentos online">{rows.map(p => <li key={p.id} className="border-0 border-t border-solid border-rule">
            <button type="button" className="flex min-h-16 w-full cursor-pointer touch-manipulation items-center justify-between gap-3 border-0 bg-transparent px-1 py-2.5 text-left [font:inherit] text-inherit hover:bg-black/5" onClick={() => setOpened(p.id)}>
              <span className="min-w-0 [overflow-wrap:anywhere]"><b>{nameOf(p)} · {p.customer}</b><small className="block">{at(p.at)} · {kinds[p.kind]} · {origins[p.origin]}</small></span>
              <span className="max-w-[45%] shrink-0 text-right"><b className="whitespace-nowrap">{reais(p.cents)}</b><b className={`block text-[.9rem] ${tones[p.status.group]}`}>{p.status.label}</b></span></button></li>)}</ul>
            : <Empty>{search ? "Nenhum pagamento encontrado neste período." : "Nenhum pagamento online neste período."}</Empty>}
          {(offset > 0 || more) && <div className={rowActions}>{offset > 0 && <Button className="min-h-12" onClick={() => setOffset(Math.max(0, offset - pageSize))}>Mais recentes</Button>}{more && <Button className="min-h-12" onClick={() => setOffset(offset + pageSize)}>Anteriores</Button>}</div>}
        </div>}</Loaded>}
      </div>
    </Panel>
    {opened && <Detail key={opened} id={opened} refresh={refresh + changes} close={() => setOpened(undefined)} open={setOpened} order={order && setSeen} />}
    {seen && order?.(seen, () => setSeen(undefined))}
  </div>
}
