import { useState } from "react"
import Button from "@mui/material/Button"
import { dateLabel } from "../finance"
import { Dialog, Line, Loaded, Panel, reais, Submit } from "../financial/parts"
import { addDays } from "../payments"
import { Notice } from "../Shell"
import { formRow, managementRow, rowActions } from "../styles"
import { ChoiceGroup, Empty, Field, FilterButton, FilterGroup, SelectField } from "../ui"
import Audiences from "./Audiences"
import { useCommand, useCrm, useData } from "./context"
import { CountInput, DayInput, MoneyInput } from "./Inputs"
import { objectives, type CampaignFields, type CampaignRow, type Objective, type OfferRow } from "./model"
import { standingTone } from "./OfferForm"
import { standings, type Promotion } from "./offers"

function CampaignForm({ row, start, close }: { row?: CampaignRow; start?: Partial<CampaignFields>; close: () => void }) {
  const { lists } = useCrm(), command = useCommand()
  const [f, setFields] = useState<CampaignFields>(row ? { name: row.name, description: row.description, objective: row.objective, segmentId: row.segmentId, startsOn: row.startsOn, endsOn: row.endsOn, budget: row.budget, maxUses: row.maxUses, perCustomer: row.perCustomer, owner: row.owner, notes: row.notes }
    : { name: "", description: "", objective: "frequency", segmentId: null, startsOn: lists.today, endsOn: addDays(lists.today, 29), budget: null, maxUses: null, perCustomer: null, owner: lists.staff[0] ?? "", notes: "", ...start })
  const set = (part: Partial<CampaignFields>) => setFields({ ...f, ...part })
  return <Dialog wide title={row ? "Alterar campanha" : "Nova campanha"} busy={command.busy} close={close}>
    <form className="grid min-w-0 gap-4" onSubmit={e => { e.preventDefault(); void command.send("saveCampaign", { fields: f, ...(row ? { id: row.id, revision: row.revision } : {}) }, close, row ? "Campanha alterada." : "Campanha criada. Falta incluir ofertas e ativar.") }}>
      <Field label="Nome" required value={f.name} input={{ maxLength: 80 }} onChange={e => set({ name: e.target.value })} />
      <SelectField label="Objetivo" value={f.objective} onChange={e => set({ objective: e.target.value as Objective })}>{(Object.keys(objectives) as Objective[]).map(o => <option key={o} value={o}>{objectives[o]}</option>)}</SelectField>
      <SelectField label="Público" value={f.segmentId ?? ""} onChange={e => set({ segmentId: Number(e.target.value) || null })}><option value="">Todos, com ou sem cadastro</option>{lists.segments.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</SelectField>
      <div className={formRow}><DayInput label="Começa em" value={f.startsOn} change={v => v && set({ startsOn: v })} /><DayInput label="Termina em" value={f.endsOn} min={f.startsOn} change={v => v && set({ endsOn: v })} />
        <MoneyInput label="Orçamento em descontos" value={f.budget ?? undefined} change={v => set({ budget: v || null })} /><CountInput label="Usos no total" least={1} value={f.maxUses ?? undefined} change={v => set({ maxUses: v ?? null })} /><CountInput label="Usos por cliente" least={1} value={f.perCustomer ?? undefined} change={v => set({ perCustomer: v ?? null })} /></div>
      <ChoiceGroup label="Responsável" maxButtons={6} value={f.owner} options={[...new Set([...lists.staff, ...(f.owner ? [f.owner] : [])])].map(s => [s, s] as const)} change={owner => set({ owner })} />
      <Field label="Descrição" value={f.description} input={{ maxLength: 500 }} onChange={e => set({ description: e.target.value })} />
      <Field label="Anotações internas" multiline minRows={2} value={f.notes} input={{ maxLength: 1000 }} onChange={e => set({ notes: e.target.value })} />
      <Submit error={command.error || (f.endsOn < f.startsOn ? "O fim vem antes do início." : "")} busy={command.busy} disabled={command.blocked || !f.name.trim() || f.endsOn < f.startsOn} back={close}>{row ? "Salvar" : "Criar campanha"}</Submit>
    </form></Dialog>
}
export function CampaignCopy({ row, close }: { row: CampaignRow; close: () => void }) {
  const { lists } = useCrm(), command = useCommand(), length = Math.round((Date.parse(row.endsOn) - Date.parse(row.startsOn)) / 86_400_000)
  const first = row.endsOn >= lists.today ? addDays(row.endsOn, 1) : lists.today
  const [name, setName] = useState((row.name + " · nova").slice(0, 60)), [startsOn, setStart] = useState<string | undefined>(first), [endsOn, setEnd] = useState<string | undefined>(addDays(first, length))
  const ready = !!name.trim() && !!startsOn && !!endsOn && endsOn >= startsOn
  return <Dialog title={"Repetir " + row.name} busy={command.busy} close={close}><form className="grid gap-4" onSubmit={e => { e.preventDefault(); void command.send("duplicateCampaign", { id: row.id, name, startsOn, endsOn }, close, "Campanha copiada. As ofertas estão como rascunho.") }}>
    <Field label="Nome" required value={name} input={{ maxLength: 60 }} onChange={e => setName(e.target.value)} />
    <div className={formRow}><DayInput label="Começa em" value={startsOn} change={setStart} /><DayInput label="Termina em" value={endsOn} min={startsOn} change={setEnd} /></div>
    <Submit error={command.error} busy={command.busy} disabled={command.blocked || !ready} back={close}>Copiar para este período</Submit></form></Dialog>
}

/** The most the campaign could give away. Without a ceiling the screen says so instead of guessing. */
function exposure(row: CampaignRow, offers: OfferRow[]) {
  const mine = offers.filter(o => row.offers.some(x => x.id === o.id)).map(o => (o.draft ?? o.definition) as Promotion)
  // The largest single discount: the offer's own maximum, or its fixed amounts when it has no percentage.
  const each = mine.map(d => d.maxCents ?? (d.benefits.length > 0 && d.benefits.every(b => b.kind === "amount" && !b.each) ? d.benefits.reduce((sum, b) => sum + (b.kind === "amount" ? b.cents : 0), 0) : null))
  const uses = row.maxUses ?? (row.audience !== null && row.perCustomer ? row.audience * row.perCustomer : null)
  const possible = uses !== null && each.length > 0 && each.every(c => c !== null) ? uses * Math.max(...each as number[]) : null
  if (possible === null && !row.budget) return "Sem teto. Defina um orçamento ou limites."
  return "Até " + reais(Math.min(possible ?? Infinity, row.budget ?? Infinity))
}
function CampaignCard({ row, offers, edit, copy }: { row: CampaignRow; offers: OfferRow[]; edit: () => void; copy: () => void }) {
  const { access, open, lists } = useCrm(), command = useCommand(), [ending, setEnding] = useState(false), manage = access["campaigns.manage"]
  const set = (status: "active" | "paused" | "archived", message: string) => void command.send("setCampaign", { id: row.id, revision: row.revision, status }, () => setEnding(false), message)
  const near = row.budget !== null && row.spentCents >= row.budget * 0.8
  return <article aria-label={row.name} className={managementRow + " grid! gap-2"}>
    <div className="flex flex-wrap items-baseline justify-between gap-2"><b className="text-[1.1rem]">{row.name}</b><span className={"font-semibold " + standingTone[row.standing]}>{standings[row.standing]}</span></div>
    <small>{objectives[row.objective]} · {dateLabel(row.startsOn)} a {dateLabel(row.endsOn)}{row.owner && " · " + row.owner}</small>
    {row.description && <p className="m-0! text-inherit!">{row.description}</p>}
    <div><Line label="Público" value={row.audience === null ? "Todos" : `${row.audience.toLocaleString("pt-BR")} · ${lists.segments.find(s => s.id === row.segmentId)?.name ?? "segmento"}`} />
      <Line label="Usos" value={row.uses.toLocaleString("pt-BR") + (row.maxUses ? " de " + row.maxUses.toLocaleString("pt-BR") : "")} /><Line label="Descontos dados" value={reais(row.spentCents)} /><Line label="Descontos possíveis" value={exposure(row, offers)} /></div>
    {near && <Notice severity="warning">{row.spentCents >= row.budget! ? "Orçamento esgotado. As ofertas pararam de aplicar." : "Mais de 80% do orçamento usado."}</Notice>}
    <div role="group" aria-label="Ofertas da campanha" className="flex flex-wrap gap-2">{row.offers.map(o => <Button key={o.id} onClick={() => open("offers", { offer: o.id })}>{o.name} · {standings[o.standing]}</Button>)}
      {access["promotions.edit"] && row.status !== "archived" && <Button onClick={() => open("offers", { campaign: row.id })}>{row.offers.length ? "Incluir outra oferta" : "Incluir oferta"}</Button>}</div>
    {command.error && <p role="alert" className="m-0! text-danger!">{command.error}</p>}
    {ending ? <div className={rowActions}><span className="self-center">Encerrar de vez?</span><Button onClick={() => setEnding(false)}>Voltar</Button><Button color="error" disabled={command.blocked} onClick={() => set("archived", "Campanha encerrada.")}>Encerrar</Button></div>
      : <div className={rowActions + " max-[760px]:grid-cols-2!"}>
        {manage && row.status !== "archived" && <><Button onClick={edit}>Alterar</Button>
          {row.status === "active" ? <Button disabled={command.blocked} onClick={() => set("paused", "Campanha pausada.")}>Pausar</Button> : <Button variant="contained" color="primary" disabled={command.blocked || !row.offers.length} onClick={() => set("active", "Campanha ativa.")}>{row.status === "paused" ? "Retomar" : "Ativar"}</Button>}</>}
        {manage && <Button onClick={copy}>Repetir em outro período</Button>}
        {access["promotions.results"] && row.uses > 0 && <Button onClick={() => open("results", { by: "campaign", from: row.startsOn, to: row.endsOn < lists.today ? row.endsOn : lists.today })}>Resultados</Button>}
        {manage && row.status !== "archived" && <Button color="error" className="min-[761px]:ml-auto" onClick={() => setEnding(true)}>Encerrar</Button>}</div>}
  </article>
}

export default function Campaigns() {
  const { access, focus } = useCrm(), [archived, setArchived] = useState(false), [form, setForm] = useState<{ row?: CampaignRow; start?: Partial<CampaignFields> }>(), [copy, setCopy] = useState<CampaignRow>()
  const { data, failed, problem } = useData<CampaignRow[]>("campaigns" + (archived ? "?archived=1" : "")), offers = useData<OfferRow[]>("offers?kinds=promotion").data ?? [], only = typeof focus.campaign === "number" ? focus.campaign : undefined
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-4">{access["campaigns.manage"] && !archived && <Audiences plan={start => setForm({ start })} />}<Panel title="Campanhas" action={access["campaigns.manage"] && <Button variant="contained" color="primary" onClick={() => setForm({})}>Nova campanha</Button>}>
    <FilterGroup label="Situação" className="mb-4"><FilterButton pressed={!archived} onClick={() => setArchived(false)}>Atuais</FilterButton><FilterButton pressed={archived} onClick={() => setArchived(true)}>Encerradas</FilterButton></FilterGroup>
    <Loaded what="campanhas" data={data} failed={failed} problem={problem}>{rows => { const shown = only ? [...rows].sort((a, b) => Number(b.id === only) - Number(a.id === only)) : rows
      return shown.length ? <div>{shown.map(row => <CampaignCard key={row.id} row={row} offers={offers} edit={() => setForm({ row })} copy={() => setCopy(row)} />)}</div> : <Empty>Nenhuma campanha aqui.</Empty> }}</Loaded>
    {form && <CampaignForm row={form.row} start={form.start} close={() => setForm(undefined)} />}{copy && <CampaignCopy row={copy} close={() => setCopy(undefined)} />}
  </Panel></div>
}
