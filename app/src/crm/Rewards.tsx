import { useEffect, useState, type FormEvent } from "react"
import Button from "@mui/material/Button"
import { ApiError, fileAddress, request } from "../api"
import FileButton from "../FileButton"
import { Dialog, Loaded, Panel, reais, Submit } from "../financial/parts"
import { formRow, managementRow } from "../styles"
import { ChoiceGroup, Empty, Field, FilterButton, FilterGroup } from "../ui"
import BenefitList from "./BenefitForm"
import { useCrm, useData } from "./context"
import { CountInput, DayInput, MoneyInput } from "./Inputs"
import type { OfferRow } from "./model"
import { always, everyItem, type Benefit, type Reward } from "./offers"
import { HistoryDialog, LimitFields, OfferActions, offerIssue, OfferHead, ReviewStep, tidy, type Draft } from "./OfferForm"
import { RuleEditor } from "./Rules"

const make = (benefit: Benefit): Reward => ({ text: "", instructions: "", points: 0, combine: "together", rules: always, benefits: [benefit], limits: {} })
const models: [string, () => Reward][] = [
  ["Produto grátis", () => make({ kind: "percent", percent: 10_000, of: everyItem })],
  ["Produto com desconto", () => make({ kind: "percent", percent: 0, of: everyItem })],
  ["Desconto em reais", () => make({ kind: "amount", cents: 0, of: everyItem })],
  ["Desconto em porcentagem", () => make({ kind: "percent", percent: 0, of: everyItem })],
  ["Entrega grátis", () => make({ kind: "delivery", mode: "free", value: 0 })],
  ["Adicional ou tamanho maior", () => make({ kind: "option", options: [], of: everyItem, units: 1, percent: 10_000 })],
  ["Combo", () => make({ kind: "bundle", cents: 0, parts: [{ of: everyItem, units: 1 }, { of: everyItem, units: 1 }] })],
  ["Cashback extra", () => make({ kind: "cashback", percent: 0, cents: 0 })],
  ["Cupom", () => make({ kind: "coupon", offerId: 0, days: 30 })],
]

/** A free product must name the product, and stop at one unit: "every item free" would give away the whole order. */
function rewardIssue(d: Reward) {
  const whole = d.benefits.some(b => b.kind === "percent" && b.percent >= 10_000 && !b.of.products.length && !b.of.categories.length && !b.of.options.length)
  return whole ? "Escolha qual produto sai de graça." : d.benefits.some(b => b.kind === "percent" && b.percent >= 10_000) && !d.maxCents ? "Informe o valor máximo, para a recompensa cobrir uma unidade só." : offerIssue(d)
}

function RewardForm({ start, close }: { start: Draft<"reward">; close: () => void }) {
  const [draft, setDraft] = useState(start), [step, setStep] = useState<"edit" | "check">("edit"), [issue, setIssue] = useState("")
  const d = draft.definition, set = (part: Partial<Reward>) => { setDraft({ ...draft, definition: { ...d, ...part } }); setIssue("") }
  function next(event: FormEvent) {
    event.preventDefault()
    const found = !draft.name.trim() ? "Dê um nome à recompensa." : rewardIssue(d)
    setIssue(found)
    if (!found) { setDraft({ ...draft, definition: tidy(d) }); setStep("check") }
  }
  return <Dialog wide title={draft.id === undefined ? "Nova recompensa" : "Alterar recompensa"} close={close}>
    {step === "check" ? <ReviewStep draft={draft} back={() => setStep("edit")} done={close} /> : <form noValidate className="grid min-w-0 gap-5" onSubmit={next}>
      <Field label="Nome" required value={draft.name} input={{ maxLength: 80 }} onChange={e => { setDraft({ ...draft, name: e.target.value }); setIssue("") }} />
      <CountInput label="Custo em pontos" most={10_000_000} hint={d.points ? undefined : "Sem custo, só sai por cartão de selos ou entregue pela equipe."} value={d.points} change={v => set({ points: v ?? 0 })} />
      <section className="grid min-w-0 gap-3"><h3 className="m-0">O que o cliente recebe</h3><BenefitList value={d.benefits} change={benefits => set({ benefits })} /><MoneyInput label="Valor máximo" value={d.maxCents} change={maxCents => set({ maxCents })} /></section>
      <section className="grid min-w-0 gap-3"><h3 className="m-0">Quando pode ser usada</h3>
        <div className={formRow}><DayInput label="Começa em" value={d.startsOn} change={startsOn => set({ startsOn })} /><DayInput label="Termina em" value={d.endsOn} min={d.startsOn} change={endsOn => set({ endsOn })} /></div>
        <CountInput label="Dias de validade depois de entregue" least={1} most={3650} value={d.validDays} change={validDays => set({ validDays })} /><RuleEditor value={d.rules} change={rules => set({ rules })} />
        <ChoiceGroup label="Com promoções" value={d.combine === "alone" ? "alone" : "together"} options={[["together", "Soma"], ["alone", "Não combina"]]} change={combine => set({ combine })} /></section>
      <section className="grid min-w-0 gap-3"><h3 className="m-0">Limites</h3><LimitFields value={d.limits} change={limits => set({ limits })} /></section>
      <Field label="Descrição" value={d.text} input={{ maxLength: 300 }} onChange={e => set({ text: e.target.value })} />
      <Field label="Como entregar" value={d.instructions} input={{ maxLength: 500 }} onChange={e => set({ instructions: e.target.value })} />
      <Submit error={issue} back={close}>Conferir</Submit>
    </form>}
  </Dialog>
}

function RewardImage({ row, edit }: { row: OfferRow; edit: boolean }) {
  const { changed } = useCrm(), [url, setUrl] = useState(""), [problem, setProblem] = useState(""), [busy, setBusy] = useState(false), [round, setRound] = useState(0)
  useEffect(() => {
    if (!row.image) return
    let stop = false, made = ""
    void fileAddress(`/api/crm/offers/${row.id}/image`).then(found => { if (stop) URL.revokeObjectURL(found); else { made = found; setUrl(found) } }).catch(() => undefined)
    return () => { stop = true; if (made) URL.revokeObjectURL(made) }
  }, [row.id, row.image, round])
  async function pick(file: File) {
    if (file.size > 400_000) { setProblem("Use uma imagem de até 400 KB."); return }
    setBusy(true); setProblem("")
    try { await request(`/api/crm/offers/${row.id}/image`, { method: "PUT", body: file }); setRound(round + 1); changed("Imagem salva.") }
    catch (reason) { setProblem(reason instanceof ApiError ? reason.message : "Não foi possível enviar a imagem.") } finally { setBusy(false) }
  }
  if (!edit && !url) return null
  return <div className="flex flex-wrap items-center gap-3">{url && <img src={url} alt={row.name} className="h-20 w-20 rounded-md object-cover" />}
    {edit && <FileButton accept="image/png,image/jpeg,image/webp" disabled={busy} pick={file => void pick(file)}>{row.image ? "Trocar imagem" : "Enviar imagem"}</FileButton>}{problem && <span role="alert" className="text-danger">{problem}</span>}</div>
}

export default function Rewards() {
  const { access } = useCrm(), manage = access["loyalty.manage"], [archived, setArchived] = useState(false)
  const { data, failed, problem } = useData<OfferRow[]>("offers?kinds=reward" + (archived ? "&archived=1" : ""))
  const [editing, setEditing] = useState<Draft<"reward">>(), [choosing, setChoosing] = useState(false), [history, setHistory] = useState<OfferRow>()
  const edit = (row: OfferRow) => setEditing({ kind: "reward", id: row.id, revision: row.revision, name: row.name, campaignId: row.campaignId, definition: (row.draft ?? row.definition) as Reward, row })
  return <Panel title="Recompensas" action={manage && <Button variant="contained" color="primary" onClick={() => setChoosing(true)}>Nova recompensa</Button>}>
    <FilterGroup label="Situação" className="mb-4"><FilterButton pressed={!archived} onClick={() => setArchived(false)}>Em uso</FilterButton><FilterButton pressed={archived} onClick={() => setArchived(true)}>Arquivadas</FilterButton></FilterGroup>
    <Loaded what="recompensas" data={data} failed={failed} problem={problem}>{rows => rows.length ? <div>{rows.map(row => <article key={row.id} aria-label={row.name} className={managementRow + " grid! gap-2"}>
      <OfferHead row={row} /><p className="m-0! text-inherit!">{row.summary}</p>
      <small>{row.uses.toLocaleString("pt-BR")} {row.uses === 1 ? "uso" : "usos"} · {reais(row.discountCents)} em descontos</small>
      <RewardImage row={row} edit={manage && !archived} />
      <OfferActions row={row} edit={() => edit(row)} history={() => setHistory(row)} canEdit={manage} canPublish={manage} />
    </article>)}</div> : <Empty>Nenhuma recompensa aqui.</Empty>}</Loaded>
    {choosing && <Dialog title="Nova recompensa" close={() => setChoosing(false)}><div className="grid gap-2">{models.map(([name, build]) => <Button key={name} className="justify-start text-left" onClick={() => { setChoosing(false); setEditing({ kind: "reward", name, campaignId: null, definition: build() }) }}>{name}</Button>)}</div></Dialog>}
    {editing && <RewardForm start={editing} close={() => setEditing(undefined)} />}
    {history && <HistoryDialog row={history} close={() => setHistory(undefined)} />}
  </Panel>
}
