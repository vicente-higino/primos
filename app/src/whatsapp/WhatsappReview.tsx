import { useEffect, useRef, useState, type FormEvent } from "react"
import Button from "@mui/material/Button"
import { ApiError, request } from "../api"
import { Panel } from "../financial/parts"
import { useLive } from "../live"
import { Notice } from "../Shell"
import { summaryClass } from "../styles"
import { ChoiceGroup, Field, FilterButton, FilterGroup, Loading } from "../ui"
import { useReport } from "../useReport"
import { differences, ranking, shownText, type Shown } from "./corrections"
import { at } from "./labels"
import { changedText, exampleLimit, mistakeKinds, verdicts, type ChatView, type Correction, type CorrectionSummary, type MistakeKind, type Verdict } from "./model"
import { Messages } from "./WhatsappMessages"

function Order({ title, order }: { title: string; order: Shown }) {
  return <div className="min-w-0"><b>{title}</b>
    <ul className="m-0 list-none p-0">{order.lines.map((line, i) => <li key={i}>{shownText(line)}</li>)}</ul>
    <small>{[order.type && (order.type === "Delivery" ? "Entrega" : "Retirada"), order.method].filter(Boolean).join(" · ")}</small>
  </div>
}

/** What the customer wrote, and what the agent answered. */
function Source({ row }: { row: Correction }) {
  const { source } = row
  if (!source) return <p className="m-0! text-muted">{row.chatId === null ? "A conversa já foi apagada." : "Mensagem de origem não encontrada."}</p>
  return <div className="grid gap-1 border-0 border-l-3 border-solid border-ok pl-3">
    <span className="text-sm text-muted">{source.sure ? "Mensagem que levou a isso" : "Cliente escreveu antes"}</span>
    {source.said.map((m, i) => <blockquote key={i} className="m-0 whitespace-pre-line font-semibold">“{m.text}” <span className="text-sm font-normal text-muted">{at(m.at)}</span></blockquote>)}
    {source.reply && <p className="m-0! whitespace-pre-line text-sm text-muted"><b>Atendente respondeu:</b> {source.reply}</p>}
  </div>
}

function Changes({ row }: { row: Correction }) {
  const found = row.sent === "marked" ? [] : differences(row.before, row.after), rest = row.changed.filter(c => ["address", "name", "notes"].includes(c)).map(c => changedText[c])
  if (row.sent === "marked") return null
  return <div><b>O que mudou</b>
    <ul className="m-0 list-none p-0">
      {found.map((d, i) => <li key={i}>{d.subject}: {d.was && <del className="text-danger">{d.was}</del>}{d.was && d.now && " → "}{d.now && <ins className="font-semibold no-underline">{d.now}</ins>}{!d.was && " (faltou)"}{!d.now && " (sobrou)"}</li>)}
      {rest.length > 0 && <li>{found.length ? "Também mudou " : "Mudou "}{rest.join(", ")}</li>}
      {!found.length && !rest.length && <li>Nada. As opções de costume só foram escritas por extenso.</li>}
    </ul>
  </div>
}

/** Read here without leaving the review. Only the inbox has controls to act on the chat. */
function Conversation({ id, open }: { id: number; open: (id: number) => void }) {
  const { orders } = useLive(), [before, setBefore] = useState(""), [refresh, setRefresh] = useState(0)
  const { data, current, gone, failed } = useReport<ChatView>("/api/whatsapp/chat?id=" + id + (before ? "&before=" + encodeURIComponent(before) : ""), true, refresh, orders)
  const log = useRef<HTMLDivElement>(null), chat = current ? data : undefined, loaded = !!chat
  useEffect(() => { if (log.current) log.current.scrollTop = log.current.scrollHeight }, [before, loaded])
  if (gone) return <Notice severity="info">Esta conversa não existe mais.</Notice>
  if (failed) return <Notice severity="error" action={<Button onClick={() => setRefresh(n => n + 1)}>Tentar de novo</Button>}>Não foi possível abrir a conversa.</Notice>
  if (!chat) return <Loading>Abrindo a conversa…</Loading>
  return <div className="grid min-w-0 gap-2">
    <div ref={log} tabIndex={0} role="log" aria-label="Mensagens" className="flex max-h-[min(50dvh,26rem)] flex-col gap-1 overflow-y-auto rounded-lg bg-canvas px-3 pb-3 [&_p]:m-0! [&_p]:text-ink!">
      <Messages entries={chat.entries} />
      {!chat.entries.length && <span>As mensagens desta conversa já foram apagadas.</span>}
    </div>
    <div className="flex flex-wrap gap-2">
      {chat.more && <Button onClick={() => setBefore(chat.entries[0].at)}>Mensagens anteriores</Button>}
      {before && <Button onClick={() => setBefore("")}>Voltar às recentes</Button>}
      <Button onClick={() => open(id)}>Abrir conversa</Button>
    </div>
  </div>
}

type Draft = { verdict: Verdict | ""; kind: MistakeKind; example: string }
/** Scoped to this visit, never written to browser storage. */
export type ReviewDrafts = Map<number, Draft>
type Actions = { drafts: ReviewDrafts; open: (id: number) => void; done: () => void; editing: () => void }

function Review({ row, open, drafts, done, editing }: Actions & { row: Correction }) {
  const { online } = useLive(), [reading, setReading] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("")
  const [draft, setDraft] = useState<Draft>(() => drafts.get(row.id) ?? { verdict: row.verdict ?? "", kind: row.kind, example: row.example })
  const { verdict, kind, example } = draft
  const [showExample, setShowExample] = useState(!!example)
  function change(edit: Partial<Draft>) {
    const next = { ...draft, ...edit }
    editing()
    drafts.set(row.id, next)
    setDraft(next)
  }
  const saved = verdict === (row.verdict ?? "") && (verdict !== "agent" || (example.trim() === row.example && kind === row.kind))
  async function save(event: FormEvent) {
    event.preventDefault()
    if (!verdict || busy || saved || !online) return
    setBusy(true); setError("")
    try {
      await request("/api/whatsapp/correction", { method: "POST", body: JSON.stringify({ id: row.id, verdict, ...(verdict === "agent" ? { kind } : {}), example: verdict === "agent" ? example.trim() : "" }), signal: AbortSignal.timeout(20_000) })
      drafts.delete(row.id)
      done()
    } catch (reason) { setError(reason instanceof ApiError ? reason.message : "Sem resposta do servidor. Tente de novo.") }
    finally { setBusy(false) }
  }
  return <div className="grid min-w-0 gap-2 [overflow-wrap:anywhere]">
    <div className="flex flex-wrap items-center gap-2">
      <span className="mr-auto text-sm text-muted">{at(row.at)} · {row.actor}{row.sent === "marked" ? " · Apontado na conversa" : row.sent === "kitchen" ? " · Registrado pela equipe" : ""}</span>
      {row.chatId !== null && <Button aria-expanded={reading} onClick={() => setReading(!reading)}>{reading ? "Fechar conversa" : "Ver conversa"}</Button>}
    </div>
    {reading && row.chatId !== null ? <Conversation id={row.chatId} open={open} /> : <Source row={row} />}
    <div>
      <Changes row={row} />
      {row.sent === "marked" ? row.before.lines.length > 0 && <Order title="Pedido naquele momento" order={row.before} />
        : <details><summary className={summaryClass}>Comparar pedidos completos</summary>
          <div className="grid gap-3 pb-2 min-[600px]:grid-cols-2"><Order title="Atendente anotou" order={row.before} /><Order title="Equipe deixou" order={row.after} /></div>
        </details>}
    </div>
    <form onSubmit={save} className="grid gap-2 border-0 border-t border-solid border-rule pt-3">
      <ChoiceGroup compact disabled={busy} label="O que houve" options={Object.entries(verdicts) as [Verdict, string][]} value={verdict} change={verdict => change({ verdict })} />
      {verdict === "agent" && <>
        <details><summary className={summaryClass}>Tipo de erro · {mistakeKinds[kind]}</summary>
          <ChoiceGroup disabled={busy} label="Tipo de erro" className="[&>span]:sr-only" options={Object.entries(mistakeKinds) as [MistakeKind, string][]} value={kind} change={kind => change({ kind })} />
        </details>
        <details open={showExample} onToggle={event => setShowExample(event.currentTarget.open)}><summary className={summaryClass}>Exemplo para os testes (opcional){example && " · preenchido"}</summary>
          <div className="grid gap-2">
            {row.source?.talk && !example && <Button disabled={busy} className="justify-self-start" onClick={() => change({ example: row.source!.talk })}>Usar a conversa</Button>}
            <Field label="Mensagens do exemplo" hint="Uma mensagem por linha, sem nome, telefone ou endereço. As respostas começam com Atendente:" value={example} multiline maxRows={16} input={{ maxLength: exampleLimit, readOnly: busy }} onChange={event => change({ example: event.target.value })} />
          </div>
        </details>
      </>}
      {error && <p role="alert" className="m-0! text-danger!">{error}</p>}
      {verdict && !saved && <Button type="submit" variant="contained" color="primary" className="justify-self-start" disabled={busy || !online}>{busy ? "Salvando…" : "Salvar revisão"}</Button>}
    </form>
  </div>
}

function Cases({ rows, actions }: { rows: CorrectionSummary[]; actions: Actions }) {
  const { orders } = useLive(), [selected, select] = useState(rows[0].id), [refresh, setRefresh] = useState(0)
  const index = Math.max(0, rows.findIndex(row => row.id === selected)), { id } = rows[index]
  const { data, current, failed, gone } = useReport<Correction>("/api/whatsapp/correction?id=" + id, true, refresh, orders)
  return <div className="grid min-w-0 gap-2 border-0 border-t border-solid border-rule pt-3">
    {rows.length > 1 && <div className="flex flex-wrap items-center justify-between gap-2">
      <Button disabled={!index} onClick={() => select(rows[index - 1].id)}>Anterior</Button>
      <span aria-live="polite" className="text-sm tabular-nums">{index + 1} de {rows.length}</span>
      <Button disabled={index + 1 === rows.length} onClick={() => select(rows[index + 1].id)}>Próxima</Button>
    </div>}
    {gone ? <Notice severity="info">Esta correção não existe mais.</Notice>
      : failed ? <Notice severity="error" action={<Button onClick={() => setRefresh(n => n + 1)}>Tentar de novo</Button>}>Não foi possível abrir a correção.</Notice>
      : current && data ? <Review key={data.id + (data.verdict ?? "")} row={data} {...actions} />
      : <Loading>Carregando correção…</Loading>}
  </div>
}

/** One list of reviewed cases. Selecting a reason opens the same review as a pending correction. */
function Reviewed({ rows, actions }: { rows: CorrectionSummary[]; actions: Actions }) {
  const [expanded, expand] = useState(""), groups = ranking(rows), mistakes = rows.filter(r => r.verdict === "agent" && !r.fixed).length, versions = [...new Set(rows.flatMap(r => r.fixed ?? []))], others = rows.filter(r => r.verdict !== "agent").length
  function group(key: string, title: string, cases: CorrectionSummary[], back?: string) {
    if (!cases.length) return null
    const open = expanded === key
    return <li key={key} className="min-w-0 border-0 border-b border-solid border-rule py-1 [overflow-wrap:anywhere]">
      <Button variant="text" className="w-full justify-between! gap-3 text-left text-ok!" aria-expanded={open} onClick={() => expand(open ? "" : key)}>
        <span>{title}{back && <span className="block text-sm font-semibold text-danger">Corrigido na versão {back}, e voltou</span>}<span className="block text-sm font-normal text-muted">Última em {at(cases[0].at)}</span></span>
        <span className="shrink-0 tabular-nums">{cases.length} <span aria-hidden>{open ? "▴" : "▾"}</span></span>
      </Button>
      {open && <div className="pb-3"><Cases rows={cases} actions={actions} /></div>}
    </li>
  }
  return <div className="grid gap-4">
    <section aria-label="O que melhorar primeiro">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="m-0 text-lg">O que melhorar primeiro</h3>
        <strong className={mistakes ? "text-danger" : ""}>Erros do atendente · {mistakes}</strong>
      </div>
      {groups.length > 0 && <ol className="m-0 list-none p-0">{groups.map(({ kind, subject, rows, back }, i) =>
        group(kind + "|" + subject, (i + 1) + ". " + mistakeKinds[kind] + (subject && " · " + subject), rows, back))}</ol>}
    </section>
    {versions.length > 0 && <section aria-label="Já corrigidos">
      <h3 className="m-0 text-lg">Já corrigidos</h3>
      <ul className="m-0 list-none p-0">{versions.map(v => group("fixed|" + v, "Corrigido na versão " + v, rows.filter(r => r.fixed === v)))}</ul>
    </section>}
    {others > 0 && <section aria-label="Outras revisões">
      <h3 className="m-0 text-lg">Outras revisões</h3>
      <ul className="m-0 list-none p-0">{(["customer", "other"] as const).map(v => group(v, verdicts[v], rows.filter(r => r.verdict === v)))}</ul>
    </section>}
  </div>
}

export default function WhatsappReview({ rows, open, drafts, done }: Omit<Actions, "editing"> & { rows: CorrectionSummary[] }) {
  const waiting = rows.filter(c => !c.verdict), reviewed = rows.filter(c => c.verdict)
  const [seen, setSeen] = useState(!waiting.length && !!reviewed.length), [saved, setSaved] = useState(false)
  const actions = { drafts, open, editing: () => setSaved(false), done: () => { setSaved(true); done() } }
  const filters = <FilterGroup label="Correções" className="max-[540px]:w-full">
    <FilterButton pressed={!seen} count={waiting.length} onClick={() => { setSeen(false); setSaved(false) }}>Para revisar</FilterButton>
    <FilterButton pressed={seen} count={reviewed.length} onClick={() => { setSeen(true); setSaved(false) }}>Revisadas</FilterButton>
  </FilterGroup>
  return <Panel title="Correções da equipe" action={filters}>
    {saved && <div role="status" className="mb-2 font-semibold text-ok">Revisão salva.</div>}
    {seen ? reviewed.length ? <Reviewed rows={reviewed} actions={actions} /> : <span>Nenhuma correção revisada neste período.</span>
      : waiting.length ? <Cases rows={waiting} actions={actions} /> : <span>Nenhuma correção para revisar.</span>}
  </Panel>
}
