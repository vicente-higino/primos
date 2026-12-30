import { useState, type FormEvent } from "react"
import Button from "@mui/material/Button"
import { ApiError, request } from "../api"
import { Dialog, Loaded, Panel, Submit } from "../financial/parts"
import { useLive } from "../live"
import { Notice } from "../Shell"
import { Empty, Field } from "../ui"
import { useReport } from "../useReport"
import { answerProblem, limits, type AnswerCommand, type AnswerRow, type AnswersView } from "./answers"
import { at } from "./labels"
import { newId } from "./model"

const bubble = "whitespace-pre-line rounded-lg bg-chip px-3 py-2 [overflow-wrap:anywhere]"
const reason = (error: unknown) => error instanceof ApiError ? error.message : "Sem resposta do servidor. Tente de novo."
const send = (command: AnswerCommand) => request<AnswersView>("/api/whatsapp/answers", { method: "POST", body: JSON.stringify(command), signal: AbortSignal.timeout(20_000) })
const commandOf = ({ id, title, phrases, text, active, seen }: AnswerRow): AnswerCommand => ({ id, title, phrases, text, active, seen })

function Edit({ row, close, saved }: { row?: AnswerRow; close: () => void; saved: () => void }) {
  // The id stays the same for a second try, so a lost answer never makes two.
  const { online } = useLive(), [id] = useState(() => row?.id ?? newId()), [title, setTitle] = useState(row?.title ?? ""), [asks, setAsks] = useState(row?.phrases.join("\n") ?? ""), [text, setText] = useState(row?.text ?? "")
  const [tried, setTried] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("")
  const phrases = asks.split("\n").map(p => p.trim()).filter(Boolean), problem = answerProblem({ title, phrases, text }), wrong = (field: "title" | "phrases" | "text") => tried && problem?.field === field ? problem.message : undefined
  async function save(event: FormEvent) {
    event.preventDefault()
    setTried(true)
    if (busy || problem) return
    setBusy(true); setError("")
    try { await send({ id, title: title.trim(), phrases, text: text.trim(), active: row?.active ?? true, seen: row?.seen ?? 0 }); saved() } catch (failure) { setError(reason(failure)); setBusy(false) }
  }
  return <Dialog title={row ? "Mudar resposta" : "Nova resposta"} busy={busy} close={close}>
    <form onSubmit={save} className="grid gap-4" noValidate>
      <Field label="Assunto" value={title} disabled={busy} error={!!wrong("title")} hint={wrong("title")} input={{ maxLength: limits.title, autoCapitalize: "sentences" }} onChange={event => setTitle(event.target.value)} />
      <Field label="Palavras do cliente" value={asks} multiline minRows={3} maxRows={6} disabled={busy} error={!!wrong("phrases")} hint={wrong("phrases") ?? "Uma por linha, como: estacionamento"} input={{ autoCapitalize: "none" }} onChange={event => { setAsks(event.target.value); setError("") }} />
      <Field label="Resposta" value={text} multiline minRows={3} maxRows={8} disabled={busy} error={!!wrong("text")} hint={wrong("text") ?? `${text.trim().length}/${limits.text}`} input={{ autoCapitalize: "sentences" }} onChange={event => { setText(event.target.value); setError("") }} />
      <Submit error={error} busy={busy} disabled={!online}>Salvar</Submit>
    </form>
  </Dialog>
}

type Tried = { by: "team" | "agent" | "answer" | "none"; titles: string[] }
const outcome = ({ by, titles }: Tried) => by === "answer" ? "Recebe: " + titles.join(" e ") + "." : by === "team" ? "Passa à equipe." : by === "agent" ? "O atendente já responde sozinho." : "Nenhuma resposta pronta. O atendente segue como em qualquer conversa."

function Try() {
  const { online } = useLive(), [text, setText] = useState(""), [result, setResult] = useState<{ ok: boolean; text: string }>(), [busy, setBusy] = useState(false)
  async function ask(event: FormEvent) {
    event.preventDefault()
    if (busy || !text.trim()) return
    setBusy(true); setResult(undefined)
    try { const found = await request<Tried>("/api/whatsapp/answers/try", { method: "POST", body: JSON.stringify({ text: text.trim() }), signal: AbortSignal.timeout(20_000) }); setResult({ ok: found.by === "answer", text: outcome(found) }) } catch (failure) { setResult({ ok: false, text: reason(failure) }) } finally { setBusy(false) }
  }
  return <Panel title="Testar pergunta"><form onSubmit={ask} className="grid gap-3">
    <Field label="Pergunta do cliente" value={text} input={{ maxLength: 200, enterKeyHint: "go" }} onChange={event => { setText(event.target.value); setResult(undefined) }} />
    <Button type="submit" variant="outlined" className="justify-self-start" disabled={busy || !online || !text.trim()}>{busy ? "Testando…" : "Testar"}</Button>
    {result && <Notice severity={result.ok ? "success" : "info"}>{result.text}</Notice>}
  </form></Panel>
}

/** What the team wants answered to common questions, such as parking. */
export default function WhatsappAnswers() {
  const { online } = useLive(), [refresh, setRefresh] = useState(0), [editing, setEditing] = useState<AnswerRow | "new">(), [busy, setBusy] = useState(false), [note, setNote] = useState<{ ok: boolean; text: string }>()
  const { data, failed, problem } = useReport<AnswersView>("/api/whatsapp/answers", true, refresh)
  const done = (text: string) => { setEditing(undefined); setNote({ ok: true, text }); setRefresh(n => n + 1) }
  async function turn(row: AnswerRow) {
    setBusy(true); setNote(undefined)
    try { await send({ ...commandOf(row), active: !row.active }); done(row.active ? "Resposta desligada." : "Resposta ligada.") } catch (failure) { setNote({ ok: false, text: reason(failure) }); setRefresh(n => n + 1) } finally { setBusy(false) }
  }
  return <Loaded what="respostas" data={data} failed={failed} problem={problem}>{view => <div className="grid gap-4">
    {note && <Notice severity={note.ok ? "success" : "error"}>{note.text}</Notice>}
    <Panel title="Respostas prontas" action={view.canEdit && <Button variant="contained" color="primary" disabled={!online || busy} onClick={() => { setNote(undefined); setEditing("new") }}>Nova resposta</Button>}>
      {view.answers.length ? <ul className="m-0 grid list-none gap-6 p-0">{view.answers.toSorted((a, b) => Number(b.active) - Number(a.active)).map(row => <li key={row.id} className="grid gap-2">
        <div className="flex flex-wrap items-center gap-3"><span className="mr-auto min-w-0 [overflow-wrap:anywhere]"><b>{row.title}{!row.active && " · Desligada"}</b><br /><small>{row.phrases.join(", ")}</small><small className="block">{row.actor} · {at(row.at)}</small></span>
          {view.canEdit && <div className="flex flex-wrap gap-3"><Button variant="outlined" disabled={!online || busy} aria-label={"Mudar resposta: " + row.title} onClick={() => { setNote(undefined); setEditing(row) }}>Mudar</Button>
            <Button variant="outlined" color={row.active ? "error" : "primary"} disabled={!online || busy} aria-label={(row.active ? "Desligar: " : "Ligar: ") + row.title} onClick={() => void turn(row)}>{row.active ? "Desligar" : "Ligar"}</Button></div>}</div>
        <div className={bubble}>{row.text}</div>
      </li>)}</ul> : <Empty>Nenhuma resposta pronta.</Empty>}
    </Panel>
    <Try />
    {editing && <Edit row={editing === "new" ? undefined : editing} close={() => { setEditing(undefined); setRefresh(n => n + 1) }} saved={() => done("Resposta salva.")} />}
  </div>}</Loaded>
}
