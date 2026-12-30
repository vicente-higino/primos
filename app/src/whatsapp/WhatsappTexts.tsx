import { useState, type FormEvent } from "react"
import Button from "@mui/material/Button"
import { ApiError, request } from "../api"
import { Dialog, Loaded, Panel, Submit } from "../financial/parts"
import { useLive } from "../live"
import { Notice } from "../Shell"
import { summaryClass } from "../styles"
import { Field, FilterButton, FilterGroup } from "../ui"
import { useReport } from "../useReport"
import WhatsappAnswers from "./WhatsappAnswers"
import { at } from "./labels"
import { editable, fill, isName, moments, nameMax, names, textMax, textProblem, type Moment, type NameKey, type TextKey, type TextsView } from "./messages"

const bubble = "m-0 whitespace-pre-line rounded-lg bg-chip px-3 py-2 [overflow-wrap:anywhere]"
const originalOf = (key: TextKey) => isName(key) ? "" : editable[key].text

function Edit({ target, view, close, saved }: { target: TextKey; view: TextsView; close: () => void; saved: (view: TextsView) => void }) {
  const { online } = useLive(), changes = view.changes[target] ?? [], original = originalOf(target), current = changes[0]?.text || original
  const [text, setText] = useState(current), [busy, setBusy] = useState(false), [error, setError] = useState("")
  const name = isName(target), parts = name ? undefined : editable[target].parts, max = name ? nameMax : textMax
  const value = text.trim(), problem = !value && !name ? "Escreva a mensagem." : textProblem(target, text), same = value === current
  async function save(event: FormEvent) {
    event.preventDefault()
    if (busy || problem || same) return
    setBusy(true); setError("")
    try {
      saved(await request<TextsView>("/api/whatsapp/texts", { method: "POST", body: JSON.stringify({ key: target, text: value, seen: changes[0]?.id ?? 0 }), signal: AbortSignal.timeout(20_000) }))
    } catch (reason) { setError(reason instanceof ApiError ? reason.message : "Sem resposta do servidor. Tente de novo."); setBusy(false) }
  }
  return <Dialog title={name ? names[target] : editable[target].when} busy={busy} close={close}>
    <form onSubmit={save} className="grid gap-4" noValidate>
      <Field label={name ? "Nome" : "Mensagem"} value={text} multiline={!name} minRows={name ? undefined : 3} maxRows={8} disabled={busy} error={!!problem && !same}
        hint={!same && problem ? problem : parts ? `Mantenha ${Object.keys(parts).map(p => `{${p}}`).join(" e ")}. ${value.length}/${max}` : `${value.length}/${max}`}
        input={{ autoCapitalize: name ? "words" : "sentences" }} onChange={event => { setText(event.target.value); setError("") }} />
      {!name && !problem && <div><b>O cliente recebe</b><div className={bubble}>{fill(value, parts)}</div></div>}
      {value !== original && <Button type="button" variant="outlined" className="justify-self-start" disabled={busy} onClick={() => { setText(original); setError("") }}>{name ? "Tirar o nome" : "Usar o original"}</Button>}
      <Submit error={error} busy={busy} disabled={!!problem || same || !online}>Salvar</Submit>
    </form>
    {changes.length > 0 && <details><summary className={summaryClass}>Mudanças anteriores</summary>
      <ul className="m-0 grid list-none gap-3 p-0">{changes.map(c => <li key={c.id}><small>{at(c.at)} · {c.actor}</small><div className={bubble}>{c.text || (name ? "Sem nome" : "Original: " + original)}</div></li>)}</ul>
    </details>}
  </Dialog>
}

/** What the agent says to customers, for whoever controls it. Those about money, safety and privacy can only be read. */
export default function WhatsappTexts() {
  const { online } = useLive(), [moment, setMoment] = useState<Moment | "answers">("start"), [editing, setEditing] = useState<TextKey>(), [refresh, setRefresh] = useState(0), [done, setDone] = useState("")
  const { data, failed, problem } = useReport<TextsView>("/api/whatsapp/texts", true, refresh)
  const open = (key: TextKey) => { setDone(""); setEditing(key) }
  return <Loaded what="mensagens" data={data} failed={failed} problem={problem}>{view => {
    const rows = view.rows.filter(r => r.moment === moment), mine = rows.filter(r => r.edit), fixed = rows.filter(r => !r.edit)
    return <div className="grid gap-4">
      {!view.canEdit && <Notice severity="info">Na demonstração, as mensagens não podem ser mudadas.</Notice>}
      {done && <Notice severity="success">{done}</Notice>}
      <Panel title="Apresentação">
        <dl className="m-0 grid gap-3 min-[600px]:grid-cols-2">{(Object.keys(names) as NameKey[]).map(key => <div key={key} className="flex flex-wrap items-center gap-3">
          <div className="mr-auto min-w-0 [overflow-wrap:anywhere]"><dt className="text-sm text-muted">{names[key]}</dt><dd className="m-0"><b>{view.changes[key]?.[0]?.text || "Sem nome"}</b></dd></div>
          {view.canEdit && <Button variant="outlined" disabled={!online} aria-label={"Mudar " + names[key].toLowerCase()} onClick={() => open(key)}>Mudar</Button>}
        </div>)}</dl>
      </Panel>
      <FilterGroup label="Momento da conversa">{(Object.keys(moments) as Moment[]).map(key =>
        <FilterButton key={key} pressed={moment === key} count={view.rows.filter(r => r.moment === key).length} onClick={() => setMoment(key)}>{moments[key]}</FilterButton>)}
        <FilterButton pressed={moment === "answers"} onClick={() => setMoment("answers")}>Respostas prontas</FilterButton></FilterGroup>
      {moment === "answers" && <WhatsappAnswers />}
      {mine.length > 0 && <Panel title="Podem ser mudadas"><ul className="m-0 grid list-none gap-5 p-0">{mine.map(row => {
        const last = view.changes[row.edit!]?.[0]
        return <li key={row.key} className="grid gap-2">
          <div className="flex flex-wrap items-center gap-3"><span className="mr-auto"><b>{row.when}</b>{last?.text && <><br /><small>Mudada por {last.actor} · {at(last.at)}</small></>}</span>
            {view.canEdit && <Button variant="outlined" disabled={!online} aria-label={"Mudar texto: " + row.when} onClick={() => open(row.edit!)}>Mudar texto</Button>}</div>
          <div className={bubble}>{row.sample}</div>
        </li>
      })}</ul></Panel>}
      {fixed.length > 0 && <Panel title="Texto fixo"><ul className="m-0 grid list-none gap-5 p-0">{fixed.map(row => <li key={row.key} className="grid gap-2"><b>{row.when}</b><div className={bubble}>{row.sample}</div></li>)}</ul></Panel>}
      {editing && <Edit key={editing} target={editing} view={view} close={() => { setEditing(undefined); setRefresh(n => n + 1) }} saved={() => { setEditing(undefined); setDone("Salvo. Vale a partir da próxima mensagem."); setRefresh(n => n + 1) }} />}
    </div>
  }}</Loaded>
}
