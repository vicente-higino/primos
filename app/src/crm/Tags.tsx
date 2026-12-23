import { useState } from "react"
import Button from "@mui/material/Button"
import { Dialog, Loaded, Panel, Submit } from "../financial/parts"
import { managementRow, rowActions } from "../styles"
import { ChoiceGroup, Empty, Field } from "../ui"
import { useCommand, useCrm, useData } from "./context"
import { plural, TagMark } from "./customerParts"
import { tones, type SegmentRow, type Tag, type Tone } from "./model"

function TagForm({ tag, close }: { tag?: Tag; close: () => void }) {
  const { busy, blocked, error, send } = useCommand(), [name, setName] = useState(tag?.name ?? ""), [tone, setTone] = useState<Tone>(tag?.tone ?? "neutral")
  return <Dialog title={tag ? "Editar etiqueta" : "Nova etiqueta"} busy={busy} close={close}><form className="grid gap-4" onSubmit={e => { e.preventDefault(); void send("saveTag", { id: tag?.id, version: tag?.version, name, tone, archived: false }, close, "Etiqueta salva.") }}>
    <Field label="Nome" required autoFocus value={name} input={{ maxLength: 40 }} onChange={e => setName(e.target.value)} />
    <ChoiceGroup label="Cor" value={tone} change={setTone} options={Object.entries(tones) as [Tone, string][]} />
    <div><TagMark name={name.trim() || "Etiqueta"} tone={tone} /></div>
    <Submit error={error} busy={busy} disabled={blocked || !name.trim()} back={close}>Salvar etiqueta</Submit>
  </form></Dialog>
}

/** One tag on everyone in a segment, after the manager sees how many that is. */
function TagMany({ close }: { close: () => void }) {
  const { lists } = useCrm(), { data, failed } = useData<SegmentRow[]>("segments"), { busy, blocked, error, send } = useCommand()
  const [tagId, setTag] = useState(""), [segmentId, setSegment] = useState(""), [action, setAction] = useState<"add" | "remove">("add")
  const segment = data?.find(s => String(s.id) === segmentId), tag = lists.tags.find(t => String(t.id) === tagId)
  return <Dialog title="Etiqueta em lote" busy={busy} close={close}><Loaded what="segmentos" data={data} failed={failed}>{segments => <form className="grid gap-4" onSubmit={e => { e.preventDefault(); if (segment) void send("tagMany", { tagId: Number(tagId), segmentId: segment.id, remove: action === "remove", expected: segment.count }, close, action === "add" ? "Etiqueta aplicada." : "Etiqueta retirada.") }}>
    <ChoiceGroup label="Operação" value={action} change={setAction} options={[["add", "Aplicar"], ["remove", "Retirar", { tone: "danger" }]]} />
    <ChoiceGroup label="Etiqueta" maxButtons={6} value={tagId} change={setTag} placeholder="Escolha a etiqueta" options={lists.tags.filter(t => !t.archived).map(t => [String(t.id), t.name] as const)} />
    <ChoiceGroup label="Clientes do segmento" maxButtons={6} value={segmentId} change={setSegment} placeholder="Escolha o segmento" options={segments.filter(s => !s.archived).map(s => [String(s.id), s.name, { detail: plural(s.count, "cliente", "clientes") }] as const)} />
    {segment && tag && <p role="status"><b>{tag.name}</b> {action === "add" ? "em" : "sai de"} {plural(segment.count, "cliente", "clientes")}</p>}
    <Submit error={error} busy={busy} danger={action === "remove"} disabled={blocked || !tag || !segment?.count} back={close}>{action === "add" ? "Aplicar etiqueta" : "Retirar etiqueta"}</Submit>
  </form>}</Loaded></Dialog>
}

export default function TagsPanel() {
  const { access, lists, open } = useCrm(), { blocked, error, send } = useCommand(), edit = access["customers.edit"]
  const [editing, setEditing] = useState<Tag | "new">(), [many, setMany] = useState(false)
  const rows = [...lists.tags].sort((a, b) => Number(a.archived) - Number(b.archived))
  return <Panel title="Etiquetas" action={edit && <div className={rowActions}><Button onClick={() => setMany(true)}>Aplicar em lote</Button><Button variant="contained" color="primary" onClick={() => setEditing("new")}>Nova etiqueta</Button></div>}>
    {error && <p role="alert" className="text-danger!">{error}</p>}
    {!rows.length && <Empty>Nenhuma etiqueta.</Empty>}
    <ul aria-label="Etiquetas" className="m-0 list-none p-0">{rows.map(t => <li key={t.id} className={managementRow}>
      <div><TagMark name={t.name} tone={t.tone} /><small>{plural(t.customers ?? 0, "cliente", "clientes")}{t.archived && " · arquivada"}</small></div>
      <div className={rowActions}>
        {!t.archived && <Button onClick={() => open("people", { tag: t.id })}>Ver clientes</Button>}
        {edit && !t.archived && <Button onClick={() => setEditing(t)}>Editar</Button>}
        {edit && <Button disabled={blocked} onClick={() => void send("saveTag", { id: t.id, version: t.version, name: t.name, tone: t.tone, archived: !t.archived }, undefined, t.archived ? "Etiqueta restaurada." : "Etiqueta arquivada.")}>{t.archived ? "Restaurar" : "Arquivar"}</Button>}
      </div></li>)}</ul>
    {editing && <TagForm tag={editing === "new" ? undefined : editing} close={() => setEditing(undefined)} />}{many && <TagMany close={() => setMany(false)} />}
  </Panel>
}
