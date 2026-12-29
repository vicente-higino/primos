import { useState, type FormEvent, type ReactNode } from "react"
import Button from "@mui/material/Button"
import { ApiError, download, request } from "../api"
import { DataTable, Line, Loaded, Panel } from "../financial/parts"
import { useLive } from "../live"
import { Notice } from "../Shell"
import { summaryClass } from "../styles"
import { ChoiceGroup, Empty, Field, FilterButton, FilterGroup } from "../ui"
import { useReport } from "../useReport"
import { changedText, lineText, replyLimits, sumFigures, verdicts, type Correction, type DayFigures, type Performance, type Snapshot, type Verdict } from "./model"

const periods = [["7", "7 dias"], ["30", "30 dias"], ["90", "90 dias"]] as const
const count = new Intl.NumberFormat("pt-BR"), share = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 0 })
const usd = (micro: number, digits = micro > 0 && micro < 10_000 ? 4 : 2) => "US$ " + (micro / 1e6).toLocaleString("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits })
const stamp = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
const dayText = (day: string) => day.slice(8) + "/" + day.slice(5, 7)
const handed = (d: DayFigures) => Object.values(d.handoffs).reduce((sum, n) => sum + n, 0)
const quick = replyLimits.indexOf(10) + 1

function Figure({ label, value, detail, tone = "" }: { label: string; value: string; detail?: string; tone?: string }) {
  return <div className="grid content-start gap-0.5 rounded-lg border border-solid border-rule bg-white p-3">
    <dt className="text-sm text-muted">{label}</dt>
    <dd className="m-0 grid"><strong className={"text-xl tabular-nums " + tone}>{value}</strong>{detail && <small>{detail}</small>}</dd>
  </div>
}

function Order({ title, order }: { title: string; order: Snapshot }) {
  return <div className="min-w-0"><b>{title}</b>
    <ul className="m-0 list-none p-0">{order.lines.map((line, i) => <li key={i}>{lineText(line)}</li>)}</ul>
    <small>{[order.type && (order.type === "Delivery" ? "Entrega" : "Retirada"), order.method].filter(Boolean).join(" · ")}</small>
  </div>
}

function Review({ row, open, done }: { row: Correction; open: (chatId: number) => void; done: () => void }) {
  const { online } = useLive(), [verdict, setVerdict] = useState<Verdict | "">(row.verdict ?? ""), [example, setExample] = useState(row.example), [busy, setBusy] = useState(false), [error, setError] = useState("")
  const saved = verdict === (row.verdict ?? "") && (verdict !== "agent" || example.trim() === row.example)
  async function save(event: FormEvent) {
    event.preventDefault()
    if (!verdict || busy) return
    setBusy(true); setError("")
    try {
      await request("/api/whatsapp/correction", { method: "POST", body: JSON.stringify({ id: row.id, verdict, example: verdict === "agent" ? example.trim() : "" }), signal: AbortSignal.timeout(20_000) })
      done()
    } catch (reason) { setError(reason instanceof ApiError ? reason.message : "Sem resposta do servidor. Tente de novo.") }
    finally { setBusy(false) }
  }
  return <li className="grid gap-3 border-0 border-t border-solid border-rule py-4 first:border-t-0 first:pt-0 [overflow-wrap:anywhere]">
    <div className="flex flex-wrap items-center gap-x-3">
      <span className="mr-auto"><b>{stamp.format(new Date(row.at))} · {row.actor}</b><br /><small>Mudou: {row.changed.map(c => changedText[c] ?? c).join(", ")}</small></span>
      {row.chatId !== null && <Button onClick={() => open(row.chatId!)}>Abrir conversa</Button>}
    </div>
    <div className="grid gap-3 min-[600px]:grid-cols-2"><Order title="Atendente anotou" order={row.before} /><Order title="Equipe deixou" order={row.after} /></div>
    <form onSubmit={save} className="grid gap-3">
      <ChoiceGroup label="O que houve" options={Object.entries(verdicts) as [Verdict, string][]} value={verdict} change={setVerdict} />
      {verdict === "agent" && <Field label="Exemplo para os testes (opcional)" hint="Reescreva o pedido do cliente sem nome, telefone ou endereço." value={example} multiline maxRows={4} input={{ maxLength: 400 }} onChange={event => setExample(event.target.value.replace(/\n/g, " "))} />}
      {error && <p role="alert" className="m-0 text-danger!">{error}</p>}
      {verdict && !saved && <Button type="submit" variant="contained" color="primary" className="justify-self-start" disabled={busy || !online}>{busy ? "Salvando…" : "Salvar revisão"}</Button>}
    </form>
  </li>
}

function Corrections({ data, open, done }: { data: Performance; open: (chatId: number) => void; done: () => void }) {
  const [seen, setSeen] = useState(false), [failed, setFailed] = useState(false), waiting = data.corrections.filter(c => !c.verdict), list = seen ? data.corrections.filter(c => c.verdict) : waiting
  return <Panel title="Correções da equipe" action={data.examples > 0 && <Button variant="outlined" onClick={() => { setFailed(false); download("/api/whatsapp/examples", "whatsapp-learned.json").catch(() => setFailed(true)) }}>Baixar exemplos</Button>}>
    {failed && <Notice severity="error">Não foi possível baixar os exemplos.</Notice>}
    <FilterGroup label="Correções" className="mb-3">
      <FilterButton pressed={!seen} count={waiting.length} onClick={() => setSeen(false)}>Para revisar</FilterButton>
      <FilterButton pressed={seen} count={data.corrections.length - waiting.length} onClick={() => setSeen(true)}>Revisadas</FilterButton>
    </FilterGroup>
    {list.length ? <ul className="m-0 list-none p-0">{list.map(row => <Review key={row.id + (row.verdict ?? "")} row={row} open={open} done={done} />)}</ul> : <Empty>{seen ? "Nenhuma correção revisada neste período." : "Nenhuma correção para revisar."}</Empty>}
  </Panel>
}

/** How the agent is doing, for whoever controls it. The conversations themselves stay in the other tab. */
export default function WhatsappPerformance({ open }: { open: (chatId: number) => void }): ReactNode {
  const { orders } = useLive(), [days, setDays] = useState<"7" | "30" | "90">("7"), [refresh, setRefresh] = useState(0)
  const { data, failed, problem } = useReport<Performance>("/api/whatsapp/performance?days=" + days, true, refresh, orders)
  return <div className="grid gap-4">
    <ChoiceGroup label="Período" options={periods} value={days} change={setDays} />
    <Loaded what="desempenho" data={data} failed={failed} problem={problem}>{found => {
      const sum = sumFigures(found.days), answers = sum.replies.reduce((a, b) => a + b, 0), fast = sum.replies.slice(0, quick).reduce((a, b) => a + b, 0), mistakes = found.corrections.filter(c => c.verdict === "agent").length, waiting = found.corrections.filter(c => !c.verdict).length
      const reasons = Object.entries(sum.handoffs).sort(([, a], [, b]) => b - a), used = found.days.filter(d => d.chats || d.orders || d.calls || handed(d))
      return <>
        <dl className="m-0 grid grid-cols-2 gap-3 min-[760px]:grid-cols-4">
          <Figure label="Pedidos" value={count.format(sum.orders)} detail={sum.chats ? `${count.format(sum.chats)} conversas` : undefined} />
          <Figure label="Feitos sem a equipe" value={sum.orders ? share.format(sum.alone / sum.orders) : "—"} detail={sum.orders ? `${sum.alone} de ${sum.orders}` : undefined} />
          <Figure label="Passadas à equipe" value={count.format(handed(sum))} />
          <Figure label="Respostas em até 10 s" value={answers ? share.format(fast / answers) : "—"} detail={answers ? `${count.format(answers)} respostas` : undefined} />
          <Figure label="Erros do atendente" value={count.format(mistakes)} tone={mistakes ? "text-danger" : ""} detail={waiting ? `${waiting} para revisar` : undefined} />
          <Figure label="Corrigidos pela equipe" value={count.format(sum.corrected)} />
          <Figure label="Cancelados depois" value={count.format(sum.canceled)} />
          <Figure label="Custo da OpenAI" value={usd(sum.microUsd)} detail={sum.orders ? usd(sum.microUsd / sum.orders, 4) + " por pedido" : undefined} />
        </dl>
        <Corrections data={found} open={open} done={() => setRefresh(n => n + 1)} />
        <Panel title="Por que passou à equipe">{reasons.length ? reasons.map(([reason, n]) => <Line key={reason} label={reason} value={count.format(n)} />) : <Empty>Nenhuma conversa passou à equipe neste período.</Empty>}</Panel>
        <Panel title="Por dia">{used.length ? <details><summary className={summaryClass}>{used.length === 1 ? "1 dia com movimento" : used.length + " dias com movimento"}</summary>
          <DataTable label="Desempenho por dia" columns={[{ title: "Dia" }, { title: "Conversas", end: true }, { title: "Pedidos", end: true }, { title: "Sem a equipe", end: true }, { title: "Passadas", end: true }, { title: "Corrigidos", end: true }, { title: "OpenAI", end: true }]}
            rows={used.toReversed().map(d => ({ key: d.day, cells: [dayText(d.day), d.chats, d.orders, d.alone, handed(d), d.corrected, usd(d.microUsd)] }))} /></details> : <Empty>Sem movimento neste período.</Empty>}</Panel>
      </>
    }}</Loaded>
  </div>
}
