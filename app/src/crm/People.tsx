import { useEffect, useEffectEvent, useState } from "react"
import Button from "@mui/material/Button"
import { fullPhone } from "../customers"
import { DataTable, Dialog, Loaded, More, Panel, reais, Submit } from "../financial/parts"
import { useHistoryState } from "../navigation"
import SearchField from "../SearchField"
import { ChoiceGroup, Empty, Field } from "../ui"
import { useCommand, useCrm } from "./context"
import { dateLabel } from "../finance"
import { dayOrNone, phoneText, plural, RhythmMark, Tags, usePost } from "./customerParts"
import { customerStatuses, type CustomerPage, type CustomerStatus, type ProfileFields } from "./model"
import Profile, { isTab, type Tab } from "./Profile"

export const blankProfile: ProfileFields = { name: "", phone: "", shared: false, preferredName: "", business: false, whatsapp: "", email: "", document: "", birthday: null, origin: "", preferredSource: null, preferredMethod: null, status: "active", phones: [], addresses: [], preferences: [], tagIds: [] }

function NewCustomer({ close, created }: { close: () => void; created: (id: number) => void }) {
  const { busy, blocked, error, send } = useCommand()
  const [name, setName] = useState(""), [phone, setPhone] = useState("")
  const taken = error.includes("já tem cadastro")
  const save = (shared: boolean) => void send("saveProfile", { fields: { ...blankProfile, name, phone, shared } }, reply => { close(); if (reply.id) created(Number(reply.id)) }, "Cliente cadastrado.")
  return <Dialog title="Novo cliente" busy={busy} close={close}><form className="grid gap-4" onSubmit={e => { e.preventDefault(); save(false) }}>
    <Field label="Nome" required autoFocus value={name} input={{ maxLength: 120, autoComplete: "off" }} onChange={e => setName(e.target.value)} />
    <Field label="Telefone com DDD" required value={phone} error={!!phone && !fullPhone(phone)} input={{ inputMode: "tel", maxLength: 24, autoComplete: "off" }} onChange={e => setPhone(e.target.value)} />
    {taken && <Button type="button" disabled={blocked} onClick={() => save(true)}>É outra pessoa neste número</Button>}
    <Submit error={error} busy={busy} disabled={blocked || !name.trim() || !fullPhone(phone)}>Cadastrar</Submit>
  </form></Dialog>
}

/** Kept in the browser history: a number and a tab, never a name. */
type Opened = { id: number; tab: Tab }
const isOpened = (v: unknown): v is Opened | null => v === null || (typeof v === "object" && "id" in v && typeof v.id === "number" && "tab" in v && isTab(v.tab))
type Sort = "name" | "recent" | "spent"
export default function People() {
  const { access, lists, focus } = useCrm()
  const [chosen, setChosen] = useHistoryState<Opened | null>("cliente", typeof focus.customer === "number" ? { id: focus.customer, tab: "summary" } : null, isOpened)
  const [search, setSearch] = useState(""), [status, setStatus] = useState<CustomerStatus | "">(""), [tag, setTag] = useState(focus.tag ? String(focus.tag) : ""), [segment, setSegment] = useState(focus.segment ? String(focus.segment) : ""), [sort, setSort] = useState<Sort>((focus.sort as Sort) ?? "name"), [given, setGiven] = useState<{ group?: string; came?: { kind: "new" | "back"; from: string; to: string } }>(() => ({ group: typeof focus.group === "string" ? focus.group : undefined, came: (focus.came === "new" || focus.came === "back") && focus.from && focus.to ? { kind: focus.came, from: String(focus.from), to: String(focus.to) } : undefined })), [offset, setOffset] = useState(0), [adding, setAdding] = useState(false)
  const { data, failed, problem } = usePost<CustomerPage>(chosen === null ? "customers" : null, { ...(search.trim() ? { search: search.trim() } : {}), ...(status ? { status } : {}), ...(tag ? { tag: Number(tag) } : {}), ...(segment ? { segment: Number(segment) } : {}), ...given, sort, offset })
  const show = (id: number) => setChosen({ id, tab: "summary" })
  // Another section asked for a customer or a filtered list, whatever this entry remembered.
  const asked = useEffectEvent(() => {
    if (typeof focus.customer === "number") setChosen({ id: focus.customer, tab: "summary" }, true)
    else if (chosen && Object.keys(focus).length) setChosen(null, true)
  })
  useEffect(() => asked(), [])
  const from = <T,>(set: (value: T) => void) => (value: T) => { set(value); setOffset(0) }
  if (chosen !== null) return <Profile key={chosen.id} id={chosen.id} tab={chosen.tab} setTab={tab => setChosen({ id: chosen.id, tab })} back={() => setChosen(null)} show={show} />
  const money = access["customers.insights"], tags = lists.tags.filter(t => !t.archived)
  return <Panel title="Clientes" action={access["customers.edit"] && <Button variant="contained" color="primary" onClick={() => setAdding(true)}>Novo cliente</Button>}>
    {(given.group || given.came) && <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-md bg-chip p-3"><div className="min-w-0 flex-[1_1_260px]"><b>{given.came ? `${given.came.kind === "new" ? "Primeira compra" : "Já compravam e voltaram"} de ${dateLabel(given.came.from)} a ${dateLabel(given.came.to)}` : data?.group?.label ?? "Grupo de clientes"}</b>{data?.group && <span className="block">{data.group.why}</span>}</div><Button onClick={() => { setGiven({}); setOffset(0) }}>Ver todos</Button></div>}
    <div className="grid gap-3">
      <SearchField label="Buscar por nome ou telefone" value={search} update={from(setSearch)} />
      <details open={!!(status || tag || segment)}><summary className="min-h-12 cursor-pointer py-3 font-semibold text-ok">Filtros{[status, tag, segment].some(Boolean) && " · " + [status, tag, segment].filter(Boolean).length}</summary><div className="grid gap-3 pb-3">
        <ChoiceGroup label="Situação" value={status || "all"} change={v => from(setStatus)(v === "all" ? "" : v)} options={[["all", "Em uso"], ...Object.entries(customerStatuses)] as [CustomerStatus | "all", string][]} />
        {tags.length > 0 && <ChoiceGroup label="Etiqueta" maxButtons={6} value={tag || "all"} change={v => from(setTag)(v === "all" ? "" : v)} options={[["all", "Todas"], ...tags.map(t => [String(t.id), t.name] as const)]} />}
        {lists.segments.length > 0 && <ChoiceGroup label="Segmento" maxButtons={6} value={segment || "all"} change={v => from(setSegment)(v === "all" ? "" : v)} options={[["all", "Todos"], ...lists.segments.map(s => [String(s.id), s.name] as const)]} />}
      </div></details>
      <ChoiceGroup label="Ordem" value={sort} change={from(setSort)} options={[["name", "Nome"], ["recent", "Compra mais recente"], ...(money ? [["spent", "Maior gasto"] as const] : [])]} />
    </div>
    <div className="mt-4"><Loaded what="clientes" data={data} failed={failed} problem={problem}>{page => <>
      <p role="status">{plural(page.total, "cliente", "clientes")}</p>
      {page.rows.length ? <DataTable label="Clientes" open={id => show(Number(id))} columns={[{ title: "Cliente" }, { title: "Telefone" }, { title: "Etiquetas" }, { title: "Compras", end: true }, { title: "Ritmo" }, ...(money ? [{ title: "Gasto", end: true }] : []), { title: "Última compra", end: true }]}
        rows={page.rows.map(r => ({ key: r.id, cells: [r.name + (r.status === "active" ? "" : " · " + customerStatuses[r.status]), phoneText(r.phone), <Tags key="t" ids={r.tags} tags={lists.tags} />, r.purchases, <RhythmMark key="r" value={r.rhythm} />, ...(money ? [reais(r.spentCents ?? 0)] : []), dayOrNone(r.lastOn, "Nunca")] }))} /> : <Empty>Nenhum cliente encontrado.</Empty>}
      <More offset={offset} more={page.more} step={50} change={setOffset} />
    </>}</Loaded></div>
    {adding && <NewCustomer close={() => setAdding(false)} created={show} />}
  </Panel>
}
