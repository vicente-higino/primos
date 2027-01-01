import { useState, type FormEvent, type ReactNode } from "react"
import Button from "@mui/material/Button"
import { ApiError, download, request } from "../api"
import { DataTable, Line, Loaded, Panel } from "../financial/parts"
import { useLive } from "../live"
import { Notice } from "../Shell"
import { summaryClass } from "../styles"
import { ChoiceGroup, Empty, Field, FilterButton, FilterGroup } from "../ui"
import { useReport } from "../useReport"
import { differences, ranking, shownText, type Improvement, type Shown } from "./corrections"
import { changedText, middle, mistakeKinds, orderKinds, replyLimits, sumFigures, sumMore, teamLimits, verdicts, type MistakeKind, type Correction, type DayFigures, type Performance, type Verdict } from "./model"

const periods = [["7", "7 dias"], ["30", "30 dias"], ["90", "90 dias"]] as const
const count = new Intl.NumberFormat("pt-BR"), share = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 0 })
const usd = (micro: number, digits = micro > 0 && micro < 10_000 ? 4 : 2) => "US$ " + (micro / 1e6).toLocaleString("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits })
const stamp = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
const dayText = (day: string) => day.slice(8) + "/" + day.slice(5, 7)
const handed = (d: DayFigures) => Object.values(d.handoffs).reduce((sum, n) => sum + n, 0)
const minutes = (seconds: number) => seconds < 60 ? Math.round(seconds) + " s" : Math.round(seconds / 60) + " min"
const decimal = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 })
const quick = replyLimits.indexOf(10) + 1

function Figure({ label, value, detail, tone = "" }: { label: string; value: string; detail?: string; tone?: string }) {
  return <div className="grid content-start gap-0.5 rounded-lg border border-solid border-rule bg-white p-3">
    <dt className="text-sm text-muted">{label}</dt>
    <dd className="m-0 grid"><strong className={"text-xl tabular-nums " + tone}>{value}</strong>{detail && <small>{detail}</small>}</dd>
  </div>
}

const Group = ({ title, children }: { title: string; children: ReactNode }) => <section aria-label={title}><h3 className="mt-0 mb-2 text-base">{title}</h3><dl className="m-0 grid grid-cols-2 gap-3 min-[760px]:grid-cols-4">{children}</dl></section>
/** How each figure is counted, in the words of the screen (owner request, 2026-12-31). */
const rules: [string, string][] = [
  ["Conversas", "Contatos que escreveram, contados uma vez por dia."],
  ["Feitos sem a equipe", "Pedidos em que ninguém da equipe assumiu, escreveu ou corrigiu nas 3 horas antes. Aprovar uma resposta não conta como ajuda."],
  ["Resumos sem confirmação", "Conversas que receberam um resumo e, em 3 horas, não viraram pedido nem passaram à equipe. Não quer dizer venda perdida: o motivo não é conhecido."],
  ["Passadas à equipe", "Uma vez por conversa, dia e motivo. Quando alguém assume por conta própria, não conta."],
  ["Espera pela equipe", "Da passagem até a primeira ação da equipe: responder, também pelo celular, assumir, passar ou resolver."],
  ["Tempo de resposta", "Da última mensagem do cliente até a resposta sair. As que esperam aprovação não entram."],
  ["Perguntas por pedido", "Perguntas do atendente antes de cada pedido, sem contar o resumo."],
  ["Perguntas repetidas", "A mesma pergunta duas vezes seguidas, em até 30 minutos."],
  ["Erros do atendente", "Só o que um gerente marcou como erro. Mudança do cliente e pergunta normal não entram."],
  ["Envios sem confirmação", "Mensagens que falharam ou ficaram sem resposta do WhatsApp."],
  ["Consultas à OpenAI", "Chamadas feitas, divididas pelas conversas do período. O custo é o uso cobrado, estimado pela tabela de preços."],
]

function Order({ title, order }: { title: string; order: Shown }) {
  return <div className="min-w-0"><b>{title}</b>
    <ul className="m-0 list-none p-0">{order.lines.map((line, i) => <li key={i}>{shownText(line)}</li>)}</ul>
    <small>{[order.type && (order.type === "Delivery" ? "Entrega" : "Retirada"), order.method].filter(Boolean).join(" · ")}</small>
  </div>
}

/** What the customer wrote, and what the agent answered. */
function Source({ row }: { row: Correction }) {
  const { source } = row
  if (!source) return <p className="m-0 text-muted">{row.chatId === null ? "A conversa já foi apagada." : "Mensagem de origem não encontrada."}</p>
  return <div className="grid gap-1 rounded-lg border border-solid border-rule p-3">
    <b>{source.sure ? "Mensagem que levou a isso" : "Cliente escreveu antes"}</b>
    {source.said.map((m, i) => <blockquote key={i} className="m-0 whitespace-pre-line">“{m.text}” <small>{stamp.format(new Date(m.at))}</small></blockquote>)}
    {source.reply && <p className="m-0 whitespace-pre-line text-sm text-muted"><b>Atendente respondeu:</b> {source.reply}</p>}
  </div>
}

function Changes({ row }: { row: Correction }) {
  const found = row.sent === "marked" ? [] : differences(row.before, row.after), rest = row.changed.filter(c => ["address", "name", "notes"].includes(c)).map(c => changedText[c])
  if (row.sent === "marked") return null
  return <div><b>O que mudou</b>
    <ul className="m-0 list-none p-0">
      {found.map((d, i) => <li key={i}>{d.subject}: {d.was && <del className="text-danger">{d.was}</del>}{d.was && d.now && " → "}{d.now && <ins className="font-semibold no-underline">{d.now}</ins>}{!d.was && " (faltou)"}{!d.now && " (sobrou)"}</li>)}
      {rest.length > 0 && <li>Também: {rest.join(", ")}</li>}
      {!found.length && !rest.length && <li>Nada. As opções de costume só foram escritas por extenso.</li>}
    </ul>
  </div>
}

function Review({ row, open, done }: { row: Correction; open: (chatId: number) => void; done: () => void }) {
  const { online } = useLive(), [verdict, setVerdict] = useState<Verdict | "">(row.verdict ?? ""), [kind, setKind] = useState<MistakeKind>(row.kind), [example, setExample] = useState(row.example), [busy, setBusy] = useState(false), [error, setError] = useState("")
  const saved = verdict === (row.verdict ?? "") && (verdict !== "agent" || (example.trim() === row.example && kind === row.kind))
  const asks = verdict === "agent" && row.sent !== "marked" && orderKinds.includes(kind)
  async function save(event: FormEvent) {
    event.preventDefault()
    if (!verdict || busy) return
    setBusy(true); setError("")
    try {
      await request("/api/whatsapp/correction", { method: "POST", body: JSON.stringify({ id: row.id, verdict, ...(verdict === "agent" ? { kind } : {}), example: verdict === "agent" ? example.trim() : "" }), signal: AbortSignal.timeout(20_000) })
      done()
    } catch (reason) { setError(reason instanceof ApiError ? reason.message : "Sem resposta do servidor. Tente de novo.") }
    finally { setBusy(false) }
  }
  return <li className="grid gap-3 border-0 border-t border-solid border-rule py-4 first:border-t-0 first:pt-0 [overflow-wrap:anywhere]">
    <div className="flex flex-wrap items-center gap-x-3">
      <span className="mr-auto"><b>{stamp.format(new Date(row.at))} · {row.actor}</b><br /><small>{[row.sent === "marked" && "Apontado na conversa", row.sent === "kitchen" && "Registrado pela equipe", row.verdict === "agent" && mistakeKinds[row.kind]].filter(Boolean).join(" · ")}</small></span>
      {row.chatId !== null && <Button onClick={() => open(row.chatId!)}>Abrir conversa</Button>}
    </div>
    <Source row={row} />
    <Changes row={row} />
    {row.sent === "marked" ? row.before.lines.length > 0 && <Order title="Pedido naquele momento" order={row.before} />
      : <div className="grid gap-3 min-[600px]:grid-cols-2"><Order title="Atendente anotou" order={row.before} /><Order title="Equipe deixou" order={row.after} /></div>}
    <form onSubmit={save} className="grid gap-3">
      <ChoiceGroup label="O que houve" options={Object.entries(verdicts) as [Verdict, string][]} value={verdict} change={setVerdict} />
      {verdict === "agent" && <ChoiceGroup label="Tipo de erro" options={Object.entries(mistakeKinds) as [MistakeKind, string][]} value={kind} change={setKind} />}
      {asks && <Field label="Exemplo para os testes (opcional)" hint="Reescreva o pedido do cliente sem nome, telefone ou endereço." value={example} multiline maxRows={4} input={{ maxLength: 400 }} onChange={event => setExample(event.target.value.replace(/\n/g, " "))} />}
      {asks && row.source && !example && <Button variant="outlined" className="justify-self-start" onClick={() => setExample(row.source!.said.map(m => m.text).join(" ").replace(/\s+/g, " ").slice(0, 400))}>Usar a mensagem do cliente</Button>}
      {error && <p role="alert" className="m-0 text-danger!">{error}</p>}
      {verdict && !saved && <Button type="submit" variant="contained" color="primary" className="justify-self-start" disabled={busy || !online}>{busy ? "Salvando…" : "Salvar revisão"}</Button>}
    </form>
  </li>
}

/** What to improve first, by how often a manager said it was the agent's mistake. */
function Ranking({ list, total, open }: { list: Improvement[]; total: number; open: (chatId: number) => void }) {
  return <Panel title="O que melhorar primeiro"><ol className="m-0 list-none p-0">{list.map(({ kind, subject, rows }, i) => <li key={kind + subject} className="border-0 border-t border-solid border-rule first:border-t-0 [overflow-wrap:anywhere]">
    <details><summary className={summaryClass}><span><b>{i + 1}. {mistakeKinds[kind]}{subject && " · " + subject}</b><br /><small>{rows.length === 1 ? "1 erro" : rows.length + " erros"} de {total} · último em {stamp.format(new Date(rows.reduce((at, r) => r.at > at ? r.at : at, "")))}</small></span></summary>
      <ul className="m-0 grid list-none gap-3 p-0 pb-3">{rows.slice(0, 5).map(row => <li key={row.id} className="grid gap-2"><Source row={row} /><Changes row={row} />
        {row.chatId !== null && <Button variant="outlined" className="justify-self-start" onClick={() => open(row.chatId!)}>Abrir conversa de {stamp.format(new Date(row.at))}</Button>}</li>)}
        {rows.length > 5 && <li><small>Mais {rows.length - 5} em Correções da equipe.</small></li>}</ul>
    </details></li>)}</ol></Panel>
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
      const sum = sumFigures(found.days), answers = sum.replies.reduce((a, b) => a + b, 0), fast = sum.replies.slice(0, quick).reduce((a, b) => a + b, 0), mistakes = found.corrections.filter(c => c.verdict === "agent"), more = sumMore(found.days), half = middle(sum.replies), took = more?.teamWaits.reduce((a, b) => a + b, 0) ?? 0, late = teamLimits.indexOf(5) + 1
      const counted = found.days.find(d => d.more)?.day, partial = more && found.days.some(d => !d.more && d.chats) ? "Desde " + dayText(counted!) : undefined
      const improve = ranking(found.corrections)
      const waiting = found.corrections.filter(c => !c.verdict).length
      const reasons = Object.entries(sum.handoffs).sort(([, a], [, b]) => b - a), used = found.days.filter(d => d.chats || d.orders || d.calls || handed(d))
      return <>
        <Group title="Pedidos">
          <Figure label="Pedidos" value={count.format(sum.orders)} detail={sum.chats ? `${count.format(sum.chats)} conversas` : undefined} />
          <Figure label="Feitos sem a equipe" value={sum.orders ? share.format(sum.alone / sum.orders) : "—"} detail={sum.orders ? `${sum.alone} de ${sum.orders}` : undefined} />
          <Figure label="Resumos sem confirmação" value={more ? count.format(more.unconfirmed) : "—"} detail={partial} />
          <Figure label="Cancelados depois" value={count.format(sum.canceled)} />
        </Group>
        <Group title="Erros">
          <Figure label="Erros do atendente" value={count.format(mistakes.length)} tone={mistakes.length ? "text-danger" : ""} detail={waiting ? `${waiting} para revisar` : undefined} />
          <Figure label="Cliente mudou" value={count.format(found.corrections.filter(c => c.verdict === "customer").length)} />
          <Figure label="Corrigidos pela equipe" value={count.format(sum.corrected)} />
          <Figure label="Envios sem confirmação" value={more ? count.format(more.unsure) : "—"} detail={partial} />
        </Group>
        <Group title="Conversa e equipe">
          <Figure label="Tempo de resposta" value={more?.answers ? minutes(more.replySeconds / more.answers) + " em média" : "—"} detail={answers ? `${half === null ? "" : half < replyLimits.length ? `Metade em até ${replyLimits[half]} s · ` : `Metade passa de ${replyLimits.at(-1)} s · `}${share.format(fast / answers)} em até 10 s · ${count.format(answers)} respostas` : undefined} />
          <Figure label="Perguntas por pedido" value={more?.orders ? decimal.format(more.questions / more.orders) : "—"} detail={more ? `${count.format(more.repeated)} ${more.repeated === 1 ? "repetida" : "repetidas"}` : undefined} />
          <Figure label="Passadas à equipe" value={count.format(handed(sum))} detail={more?.untouched ? `${more.untouched} sem resposta da equipe` : undefined} />
          <Figure label="Espera pela equipe" value={took ? minutes(more!.teamSeconds / took) + " em média" : "—"} detail={took ? `${more!.teamWaits.slice(0, late).reduce((a, b) => a + b, 0)} de ${took} em até ${teamLimits[late - 1]} min` : undefined} />
        </Group>
        <Group title="OpenAI">
          <Figure label="Custo" value={usd(sum.microUsd)} />
          <Figure label="Custo por pedido" value={sum.orders ? usd(sum.microUsd / sum.orders, 4) : "—"} />
          <Figure label="Consultas à OpenAI" value={sum.chats ? decimal.format(sum.calls / sum.chats) + " por conversa" : "—"} detail={sum.calls ? `${count.format(sum.calls)} no período` : undefined} />
        </Group>
        {improve.length > 0 && <Ranking list={improve} total={mistakes.length} open={open} />}
        <Corrections data={found} open={open} done={() => setRefresh(n => n + 1)} />
        <Panel title="Por que passou à equipe">{reasons.length ? reasons.map(([reason, n]) => <Line key={reason} label={reason} value={count.format(n)} />) : <Empty>Nenhuma conversa passou à equipe neste período.</Empty>}</Panel>
        <Panel title="Por dia">{used.length ? <details><summary className={summaryClass}>{used.length === 1 ? "1 dia com movimento" : used.length + " dias com movimento"}</summary>
          <DataTable label="Desempenho por dia" columns={[{ title: "Dia" }, { title: "Conversas", end: true }, { title: "Pedidos", end: true }, { title: "Sem a equipe", end: true }, { title: "Passadas", end: true }, { title: "Corrigidos", end: true }, { title: "OpenAI", end: true }]}
            rows={used.toReversed().map(d => ({ key: d.day, cells: [dayText(d.day), d.chats, d.orders, d.alone, handed(d), d.corrected, usd(d.microUsd)] }))} /></details> : <Empty>Sem movimento neste período.</Empty>}</Panel>
        <details className="rounded-lg border border-solid border-rule bg-white px-3"><summary className={summaryClass}>Como cada número é contado</summary><dl className="m-0 grid gap-2 pb-3">{rules.map(([name, how]) => <div key={name}><dt className="font-semibold">{name}</dt><dd className="m-0">{how}</dd></div>)}</dl></details>
      </>
    }}</Loaded>
  </div>
}
