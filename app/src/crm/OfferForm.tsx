import { useEffect, useEffectEvent, useState, type FormEvent } from "react"
import Button from "@mui/material/Button"
import { ApiError, request } from "../api"
import { DataTable, Dialog, Loaded, percent, reais, Submit } from "../financial/parts"
import { Notice } from "../Shell"
import { formRow, rowActions, summaryClass } from "../styles"
import { ChoiceGroup, Field, SelectField, Loading } from "../ui"
import BenefitList, { benefitIssue } from "./BenefitForm"
import { useCommand, useCrm, useData } from "./context"
import { Check, CountInput, DayInput, MoneyInput } from "./Inputs"
import type { OfferRow } from "./model"
import { namesOf } from "./names"
import { describe, standings, type Definitions, type Limits, type OfferKind, type Promotion, type Reward, type Rules, type Standing } from "./offers"
import { blank, presets } from "./presets"
import { conditionIssue, RuleEditor } from "./Rules"

export const standingTone: Record<Standing, string> = { draft: "text-muted", scheduled: "text-info", active: "text-ok", paused: "text-warning", expired: "text-muted", archived: "text-muted" }

export const rulesIssue = (rules: Rules) => rules.groups.flatMap(g => g.items).map(conditionIssue).find(Boolean) ?? ""
/** Zero is an empty field here: a limit of nothing would never let anyone use the offer. */
const limitIssue = (limits: Limits) => Object.values(limits).some(v => v === 0) ? "Preencha ou apague os limites de uso." : ""
export function offerIssue(d: Promotion | Reward): string {
  if (!d.benefits.length) return "Escolha o que o cliente recebe."
  if ("group" in d && d.combine === "group" && !d.group.trim()) return "Dê um nome ao grupo de ofertas."
  if (d.startsOn && d.endsOn && d.endsOn < d.startsOn) return "O fim vem antes do início."
  return d.benefits.map(benefitIssue).find(Boolean) || rulesIssue(d.rules) || limitIssue(d.limits)
}
/** Rules saved by this screen carry no empty group. */
export const tidy = <D extends { rules: Rules }>(d: D): D => ({ ...d, rules: { ...d.rules, groups: d.rules.groups.filter(g => g.items.length) } })

export function LimitFields({ value, change, promotion }: { value: Limits; change: (value: Limits) => void; promotion?: boolean }) {
  const set = (key: keyof Limits) => (v: number | undefined) => change({ ...value, [key]: v })
  return <div className={formRow}>
    <CountInput label="Usos no total" least={1} value={value.total} change={set("total")} /><CountInput label="Usos por dia" least={1} value={value.perDay} change={set("perDay")} />
    <CountInput label="Usos por cliente" least={1} value={value.perCustomer} change={set("perCustomer")} /><CountInput label="Usos por cliente por ano" least={1} value={value.perYear} change={set("perYear")} />
    {promotion && <MoneyInput label="Orçamento total em descontos" value={value.budget} change={set("budget")} />}
  </div>
}

type Checked = { warnings: string[]; products: { id: string; name: string; priceCents: number; units: number; discountCents: number; costCents: number | null; marginCents: number | null; marginPercent: number | null }[] }
export type Draft<K extends OfferKind> = { kind: K; id?: number; revision?: number; name: string; campaignId: number | null; definition: Definitions[K]; row?: OfferRow }

/**
 * The last step of every offer: the sentence that describes it, what may go wrong, and the choice between keeping a
 * draft and putting it on. Publishing saves first, so what goes on is exactly what is on this screen.
 */
export function ReviewStep<K extends OfferKind>({ draft, back, done, accept }: { draft: Draft<K>; back: () => void; done: () => void; accept?: boolean }) {
  const { lists, access } = useCrm(), command = useCommand(), publisher = useCommand()
  // Trying again after a refused publication continues the draft it already saved.
  const [saved, setSaved] = useState(draft.id === undefined ? undefined : { id: draft.id, revision: draft.revision! })
  const [checked, setChecked] = useState<Checked>(), [problem, setProblem] = useState(""), [sure, setSure] = useState(false), [accepted, setAccepted] = useState(false)
  const { kind, name, definition } = draft, published = (draft.row?.version ?? 0) > 0
  const canPublish = access[kind === "promotion" ? "promotions.publish" : "loyalty.manage"], margins = kind === "promotion" || kind === "reward"
  const body = { kind, name, campaignId: draft.campaignId, definition, ...saved }
  const check = useEffectEvent((signal: AbortSignal) => {
    if (margins) request<Checked>("/api/crm/offers/check", { method: "POST", body: JSON.stringify(body), signal }).then(setChecked).catch(reason => { if (!signal.aborted) setProblem(reason instanceof ApiError ? reason.message : "Não foi possível conferir. Tente novamente.") })
  })
  useEffect(() => { const controller = new AbortController(); check(controller.signal); return () => controller.abort() }, [])
  const save = () => command.send("saveOffer", body, done, "Rascunho salvo.")
  const publish = () => command.send("saveOffer", body, reply => {
    if (!saved && !reply.id) { command.setError("O rascunho foi salvo. Abra-o na lista para publicar."); return }
    // A new item starts at zero and each save adds one.
    const next = saved ? { id: saved.id, revision: saved.revision + 1 } : { id: Number(reply.id), revision: 0 }
    setSaved(next)
    void publisher.send("publishOffer", { ...next, ...(accept ? { accept: accepted } : {}) }, done, published ? "Nova versão publicada." : "Oferta no ar.")
  }, "")
  return <div className="grid min-w-0 gap-4">
    <p className="m-0 text-[1.1rem] font-semibold">{describe(kind, definition, namesOf(lists))}</p>
    {margins && !checked && !problem && <Loading row>Conferindo custos e outras ofertas…</Loading>}
    {problem && <Notice severity="error">{problem}</Notice>}
    {checked?.warnings.map(text => <Notice key={text} severity="warning">{text}</Notice>)}
    {!!checked?.products.length && <DataTable label="Margem por produto" columns={[{ title: "Produto" }, { title: "Preço", end: true }, { title: "Desconto", end: true }, { title: "Ingredientes", end: true }, { title: "Sobra", end: true }]}
      rows={checked.products.map(p => ({ key: p.id, tone: p.marginCents !== null && p.marginCents < 0 ? "text-danger" : "", cells: [p.units > 1 ? `${p.units}× ${p.name}` : p.name, reais(p.priceCents * p.units), reais(p.discountCents), p.costCents === null ? "Sem custo" : reais(p.costCents), p.marginCents === null ? "—" : `${reais(p.marginCents)} · ${percent(p.marginPercent)}`] }))} />}
    {accept && <Check label="Entendi: o cashback reduz a receita no dia em que o cliente usa. Até lá aparece como saldo em aberto, não como despesa." value={accepted} change={setAccepted} />}
    {published && canPublish && <Check label="Publicar vale para os próximos pedidos. Os já aceitos ficam como estão." value={sure} change={setSure} />}
    {command.error && <p role="alert" className="text-danger">{command.error}</p>}
    {publisher.error && <p role="alert" className="text-danger">{publisher.error} O rascunho foi salvo.</p>}
    <div className={rowActions}>
      <Button type="button" disabled={command.busy || publisher.busy} onClick={back}>Voltar</Button>
      <Button type="button" disabled={command.blocked || publisher.busy} onClick={() => void save()}>Salvar rascunho</Button>
      {canPublish && <Button type="button" variant="contained" color="primary" disabled={command.blocked || publisher.busy || (accept && !accepted) || (published && !sure)} onClick={() => void publish()}>{published ? "Publicar nova versão" : "Publicar agora"}</Button>}
    </div>
  </div>
}

const triggers = [["auto", "Aplicada sozinha"], ["choice", "Escolhida por quem atende"], ["code", "Só com cupom"]] as const
const combos = [["together", "Soma com outras"], ["group", "Só a melhor do grupo"], ["alone", "Não combina"]] as const

export function PromotionForm({ start, close }: { start: Draft<"promotion">; close: () => void }) {
  const { lists } = useCrm(), [draft, setDraft] = useState(start), [step, setStep] = useState<"edit" | "check">("edit"), [issue, setIssue] = useState("")
  const d = draft.definition, set = (part: Partial<Promotion>) => { setDraft({ ...draft, definition: { ...d, ...part } }); setIssue("") }
  function next(event: FormEvent) {
    event.preventDefault()
    const found = !draft.name.trim() ? "Dê um nome à promoção." : offerIssue(d)
    setIssue(found)
    if (!found) { setDraft({ ...draft, definition: tidy(d) }); setStep("check") }
  }
  return <Dialog wide title={draft.id === undefined ? "Nova promoção" : "Alterar promoção"} close={close}>
    {step === "check" ? <ReviewStep draft={draft} back={() => setStep("edit")} done={close} /> : <form noValidate className="grid min-w-0 gap-5" onSubmit={next}>
      <Field label="Nome" required value={draft.name} input={{ maxLength: 80 }} onChange={e => { setDraft({ ...draft, name: e.target.value }); setIssue("") }} />
      <section className="grid min-w-0 gap-3"><h3 className="m-0">O que o cliente recebe</h3><BenefitList value={d.benefits} change={benefits => set({ benefits })} />
        <MoneyInput label="Desconto máximo por pedido" value={d.maxCents} change={maxCents => set({ maxCents })} /></section>
      <section className="grid min-w-0 gap-3"><h3 className="m-0">Quando vale</h3>
        <div className={formRow}><DayInput label="Começa em" value={d.startsOn} change={startsOn => set({ startsOn })} /><DayInput label="Termina em" value={d.endsOn} min={d.startsOn} change={endsOn => set({ endsOn })} /></div>
        <RuleEditor value={d.rules} change={rules => set({ rules })} /></section>
      <section className="grid min-w-0 gap-3"><h3 className="m-0">Como se aplica</h3>
        <ChoiceGroup label="Aplicação" value={d.trigger} options={triggers} change={trigger => set({ trigger })} />
        <ChoiceGroup label="Com outras ofertas" value={d.combine} options={combos} change={combine => set({ combine })} />
        {d.combine === "group" && <Field label="Nome do grupo" required value={d.group} input={{ maxLength: 40 }} onChange={e => set({ group: e.target.value })} />}
        <CountInput label="Ordem quando duas disputam o mesmo item" zero most={100} hint="A maior vem primeiro." value={d.priority} change={v => set({ priority: v ?? 0 })} /></section>
      <section className="grid min-w-0 gap-3"><h3 className="m-0">Limites</h3><LimitFields promotion value={d.limits} change={limits => set({ limits })} /></section>
      <details><summary className={summaryClass}>Campanha e textos</summary><div className="grid gap-3">
        <SelectField label="Campanha" value={draft.campaignId ?? ""} onChange={e => setDraft({ ...draft, campaignId: Number(e.target.value) || null })}><option value="">Nenhuma</option>{lists.campaigns.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</SelectField>
        <Field label="Texto para o cliente" value={d.text} input={{ maxLength: 300 }} onChange={e => set({ text: e.target.value })} />
        <Field label="Anotação interna" multiline minRows={2} value={d.internal} input={{ maxLength: 1000 }} onChange={e => set({ internal: e.target.value })} /></div></details>
      <Submit error={issue} back={close}>Conferir</Submit>
    </form>}
  </Dialog>
}
export function PresetDialog({ choose, close }: { choose: (definition: Promotion, name: string) => void; close: () => void }) {
  return <Dialog wide title="Nova promoção" close={close}><div className="grid gap-4">
    <Button className="justify-self-start" onClick={() => choose(blank(), "")}>Começar do zero</Button>
    {[...new Set(presets.map(p => p.group))].map(group => <section key={group} aria-label={group} className="grid gap-2"><h3 className="m-0">{group}</h3>
      <div className="grid grid-cols-2 gap-2 max-[560px]:grid-cols-1">{presets.filter(p => p.group === group).map(p => <Button key={p.name} className="justify-start text-left" onClick={() => choose(p.build(), p.name)}>{p.name}</Button>)}</div></section>)}
  </div></Dialog>
}

type History = { version: number; actor: string; at: string; summary: string }[]
export function HistoryDialog({ row, close }: { row: OfferRow; close: () => void }) {
  const { data, failed, problem } = useData<History>(`offers/${row.id}/history`)
  return <Dialog title={"Versões · " + row.name} close={close}><Loaded what="versões" data={data} failed={failed} problem={problem}>{versions => versions.length ? <ol className="m-0 grid list-none gap-4 p-0">{versions.map(v => <li key={v.version} className="border-0 border-t border-solid border-rule pt-3">
    <b>Versão {v.version}{v.version === row.version && " · em uso"}</b><p className="my-1">{v.summary}</p><small className="text-muted">{new Date(v.at).toLocaleString("pt-BR")} · {v.actor}</small></li>)}</ol> : <p>Ainda não foi publicada.</p>}</Loaded></Dialog>
}
export function DuplicateDialog({ row, close }: { row: OfferRow; close: () => void }) {
  const command = useCommand(), period = row.definition as { startsOn?: string; endsOn?: string }
  const [name, setName] = useState((row.name + " · cópia").slice(0, 80)), [startsOn, setStart] = useState(period.startsOn), [endsOn, setEnd] = useState(period.endsOn)
  const dated = row.kind !== "tiers"
  return <Dialog title={"Duplicar " + row.name} busy={command.busy} close={close}><form className="grid gap-4" onSubmit={e => { e.preventDefault(); void command.send("duplicateOffer", { id: row.id, name, ...(dated ? { startsOn: startsOn ?? null, endsOn: endsOn ?? null } : {}) }, close, "Cópia salva como rascunho.") }}>
    <Field label="Nome" required value={name} input={{ maxLength: 80 }} onChange={e => setName(e.target.value)} />
    {dated && <div className={formRow}><DayInput label="Começa em" value={startsOn} change={setStart} /><DayInput label="Termina em" value={endsOn} min={startsOn} change={setEnd} /></div>}
    <Submit error={command.error} busy={command.busy} disabled={command.blocked || !name.trim() || (!!startsOn && !!endsOn && endsOn < startsOn)} back={close}>Duplicar</Submit>
  </form></Dialog>
}

/** Status buttons shared by promotions, rewards and programs. Archiving asks once more. */
export function OfferActions({ row, edit, history, duplicate, canEdit, canPublish, canPause = canPublish }: { row: OfferRow; edit: () => void; history: () => void; duplicate?: () => void; canEdit: boolean; canPublish: boolean; canPause?: boolean }) {
  const command = useCommand(), [archiving, setArchiving] = useState(false)
  const set = (status: "active" | "paused" | "archived", message: string) => void command.send("setOffer", { id: row.id, revision: row.revision, status }, () => setArchiving(false), message)
  if (archiving) return <div className="grid gap-2" role="group" aria-label="Confirmar arquivamento"><p className="m-0">Arquivar <b>{row.name}</b>?{row.status === "active" && " Ela sai do ar agora."}</p>
    {command.error && <p role="alert" className="text-danger">{command.error}</p>}
    <div className={rowActions}><Button onClick={() => setArchiving(false)}>Voltar</Button><Button color="error" disabled={command.blocked} onClick={() => set("archived", "Arquivada.")}>Arquivar</Button></div></div>
  return <div className="grid gap-2">{command.error && <p role="alert" className="text-danger">{command.error}</p>}
    <div className={rowActions + " max-[760px]:grid-cols-2!"}>
      {row.status === "archived" ? canPublish && <Button disabled={command.blocked} onClick={() => set("paused", "Restaurada. Continua fora do ar.")}>Restaurar</Button> : <>
        {canEdit && <Button onClick={edit}>{row.version && !row.changed ? "Alterar" : "Continuar rascunho"}</Button>}
        {row.status === "active" && canPause && <Button disabled={command.blocked} onClick={() => set("paused", "Pausada.")}>Pausar</Button>}
        {row.status === "paused" && canPublish && <Button variant="contained" color="primary" disabled={command.blocked} onClick={() => set("active", "No ar de novo.")}>Reativar</Button>}
        {duplicate && canEdit && <Button onClick={duplicate}>Duplicar</Button>}
      </>}
      {row.version > 0 && <Button onClick={history}>Versões</Button>}
      {row.status !== "archived" && canPublish && <Button color="error" className="min-[761px]:ml-auto" onClick={() => setArchiving(true)}>Arquivar</Button>}
    </div></div>
}
export function OfferHead({ row }: { row: OfferRow }) {
  return <div className="flex flex-wrap items-baseline justify-between gap-2"><b className="text-[1.1rem]">{row.name}</b><span className={`font-semibold ${standingTone[row.standing]}`}>{standings[row.standing]}{row.changed && " · alteração não publicada"}</span></div>
}

