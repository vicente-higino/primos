import { useState } from "react"
import Button from "@mui/material/Button"
import { download } from "../api"
import { Dialog, Loaded, Panel, Submit } from "../financial/parts"
import { managementRow, rowActions } from "../styles"
import { ChoiceGroup, Empty, Field, SelectField } from "../ui"
import { useCommand, useCrm, useData } from "./context"
import { lifeGroups } from "./groups"
import { CustomerPicker, plural, usePost } from "./customerParts"
import type { CustomerPage, SegmentRow } from "./model"
import RulesEditor, { namesOf, oneRule } from "./SegmentRulesEditor"
import { complete, describeSegment, suggestions, type SegmentRules } from "./segments"

type Draft = { id?: number; version?: number; name: string; rules: SegmentRules | null }
function SegmentForm({ start, close }: { start: Draft; close: () => void }) {
  const { busy, blocked, error, send } = useCommand(), [name, setName] = useState(start.name), [rules, setRules] = useState(start.rules), [model, setModel] = useState(""), fresh = start.id === undefined
  function startFrom(value: string) {
    const found = suggestions.find(s => s.name === value)
    setModel(value)
    if (found) { setRules(structuredClone(found.rules)); setName(found.name) }
  }
  return <Dialog title={fresh ? "Novo segmento" : "Editar segmento"} wide busy={busy} close={close}><form className="grid gap-4" onSubmit={e => { e.preventDefault(); void send("saveSegment", { id: start.id, version: start.version, name, rules }, close, "Segmento salvo.") }}>
    {fresh && <ChoiceGroup label="Tipo" value={rules ? "dynamic" : "fixed"} change={v => setRules(v === "dynamic" ? oneRule() : null)} options={[["dynamic", "Automático", { detail: "Atualiza sozinho" }], ["fixed", "Lista fixa", { detail: "Você escolhe quem entra" }]]} />}
    {rules && fresh && <SelectField label="Começar de um modelo" value={model} onChange={e => startFrom(String(e.target.value))}><option value="">Sem modelo</option>{suggestions.map(s => <option key={s.name}>{s.name}</option>)}</SelectField>}
    <Field label="Nome" required value={name} input={{ maxLength: 60 }} onChange={e => setName(e.target.value)} />
    {rules && <RulesEditor key={model} rules={rules} change={setRules} />}
    <Submit error={error} busy={busy} disabled={blocked || !name.trim() || (!!rules && !complete(rules))} back={close}>Salvar segmento</Submit>
  </form></Dialog>
}

function Members({ segment, close }: { segment: SegmentRow; close: () => void }) {
  const { busy, blocked, error, send } = useCommand(), { data, failed } = usePost<CustomerPage>("customers", { segment: segment.id })
  const set = (add: number[], remove: number[]) => void send("setMembers", { id: segment.id, add, remove }, undefined, "Lista alterada.")
  return <Dialog title={segment.name} busy={busy} close={close}>
    <CustomerPicker label="Buscar cliente para incluir" except={data?.rows.map(r => r.id)} choose={r => set([r.id], [])} />
    {error && <p role="alert" className="text-danger">{error}</p>}
    <Loaded what="clientes da lista" data={data} failed={failed}>{page => <><p role="status">{plural(page.total, "cliente", "clientes")}{page.more && " · mostrando 50"}</p>
      <ul aria-label="Clientes da lista" className="m-0 list-none p-0">{page.rows.map(r => <li key={r.id} className={managementRow}><b>{r.name}</b><Button disabled={blocked} aria-label={"Retirar " + r.name} onClick={() => set([], [r.id])}>Retirar</Button></li>)}</ul></>}</Loaded>
  </Dialog>
}

export default function Segments() {
  const { access, lists, open, focus } = useCrm(), { data, failed, problem } = useData<SegmentRow[]>("segments"), { blocked, error, send } = useCommand()
  const group = lifeGroups(lists.config).find(g => g.key === focus.group), suggested = group ? { name: group.label, rules: group.rules } : suggestions.find(s => s.name === focus.suggestion), edit = access["customers.edit"] || access["campaigns.manage"]
  const [form, setForm] = useState<Draft | undefined>(suggested && edit ? { name: suggested.name, rules: structuredClone(suggested.rules) } : undefined), [members, setMembers] = useState<SegmentRow>()
  const [archived, setArchived] = useState(false), [broken, setBroken] = useState("")
  const save = (s: SegmentRow) => { setBroken(""); void download(`/api/crm/export/customers?format=xlsx&segment=${s.id}`, s.name + ".xlsx").catch(() => setBroken("Não foi possível exportar.")) }
  return <Panel title="Segmentos" action={edit && <Button variant="contained" color="primary" onClick={() => setForm({ name: "", rules: oneRule() })}>Novo segmento</Button>}>
    {(error || broken) && <p role="alert" className="text-danger!">{error || broken}</p>}
    <Loaded what="segmentos" data={data} failed={failed} problem={problem}>{all => {
      const rows = all.filter(s => s.archived === archived)
      return <>{all.some(s => s.archived) && <ChoiceGroup label="Mostrar" className="mb-3" value={archived ? "old" : "live"} change={v => setArchived(v === "old")} options={[["live", "Em uso"], ["old", "Arquivados"]]} />}
        {!rows.length && <Empty>Nenhum segmento.</Empty>}
        <ul aria-label="Segmentos" className="m-0 list-none p-0">{rows.map(s => <li key={s.id} className={managementRow}>
          <div className="min-w-0 flex-[1_1_260px]"><b>{s.name}</b><small>{s.dynamic ? "Automático" : "Lista fixa"}{!s.archived && " · " + plural(s.count, "cliente", "clientes")}</small>{s.rules && <span className="block">Cliente que: {describeSegment(s.rules, namesOf(lists))}</span>}</div>
          <div className={rowActions}>
            {!s.archived && access["customers.view"] && <Button onClick={() => open("people", { segment: s.id })}>Ver clientes</Button>}
            {!s.archived && access["customers.export"] && <Button onClick={() => save(s)}>Exportar</Button>}
            {edit && !s.archived && <Button onClick={() => s.dynamic ? setForm({ id: s.id, version: s.version, name: s.name, rules: s.rules }) : setMembers(s)}>{s.dynamic ? "Editar" : "Editar lista"}</Button>}
            {edit && <Button disabled={blocked} onClick={() => void send("archiveSegment", { id: s.id, version: s.version, archived: !s.archived }, undefined, s.archived ? "Segmento reativado." : "Segmento arquivado.")}>{s.archived ? "Reativar" : "Arquivar"}</Button>}
          </div></li>)}</ul></>
    }}</Loaded>
    {form && <SegmentForm start={form} close={() => setForm(undefined)} />}{members && <Members segment={members} close={() => setMembers(undefined)} />}
  </Panel>
}
