import { useState, type FormEvent } from "react"
import Button from "@mui/material/Button"
import { Dialog, Loaded, Panel, Submit } from "../financial/parts"
import { managementRow } from "../styles"
import { Empty, Field, FilterButton, FilterGroup } from "../ui"
import { useCrm, useData } from "./context"
import type { OfferRow } from "./model"
import { HistoryDialog, OfferActions, OfferHead, ReviewStep, rulesIssue, tidy, type Draft } from "./OfferForm"
import { always, everyItem, type CashbackProgram, type Definitions, type OfferKind, type PointsProgram, type ReferralProgram, type StampCard, type TierProgram } from "./offers"
import { CardFields, CashbackFields, PointsFields, ReferralFields, TierFields } from "./ProgramFields"

type Kind = Exclude<OfferKind, "promotion" | "reward">
const order: Kind[] = ["points", "cashback", "card", "tiers", "referral"]
const titles: Record<Kind, string> = { points: "Pontos", cashback: "Cashback", card: "Cartão de selos", tiers: "Níveis", referral: "Indicação" }

const earning = { rules: always, of: everyItem, minCents: 0, includeFee: false, includeDiscounted: true, includeCashback: false, whenRedeeming: true, methods: [], rounding: "down" as const, holdDays: 0, enrolled: false }
/** Forms start with the amounts empty: the restaurant decides what it gives. */
const fresh: { [K in Kind]: () => Definitions[K] } = {
  points: () => ({ ...earning, term: "pontos", earn: { mode: "amount", cents: 0, points: 1 }, welcome: 0 }),
  cashback: () => ({ ...earning, percent: 0, cents: 0, first: 0, validDays: 60, use: { minCents: 0, percent: 5_000, withOffers: false, methods: [] } }),
  card: () => ({ text: "", of: everyItem, rules: always, needed: 0, perUnit: true, minCents: 0, rewardId: 0, repeat: true, carry: true, enrolled: false }),
  tiers: () => ({ period: "days", days: 365, graceDays: 30, levels: [{ name: "Bronze", tone: "warning" }, { name: "Prata", tone: "neutral" }, { name: "Ouro", tone: "ok" }].map(l => ({ ...l, id: l.name.toLowerCase(), spentCents: 0, orders: 0, points: 100, cashback: 0, benefits: "" })) }),
  referral: () => ({ minCents: 0, referrer: { kind: "none" }, referred: { kind: "none" }, holdDays: 7 }),
}

const issues: { [K in Kind]: (d: Definitions[K]) => string } = {
  points: (d: PointsProgram) => !d.term.trim() ? "Diga como os pontos se chamam." : (d.earn.mode === "amount" && !d.earn.cents) || !d.earn.points ? "Informe quanto o cliente ganha." : rulesIssue(d.rules),
  cashback: (d: CashbackProgram) => !d.percent && !d.cents && !d.first ? "Informe quanto o cliente ganha." : !d.use.percent ? "Informe quanto do pedido o cashback pode pagar." : rulesIssue(d.rules),
  card: (d: StampCard) => d.needed < 2 ? "Informe quantos selos completam o cartão, a partir de 2." : !d.rewardId ? "Escolha a recompensa do cartão." : rulesIssue(d.rules),
  tiers: (d: TierProgram) => d.levels.some(l => !l.name.trim()) ? "Dê um nome a cada nível." : d.levels.some((l, i) => i > 0 && (l.spentCents < d.levels[i - 1].spentCents || l.orders < d.levels[i - 1].orders)) ? "Cada nível precisa exigir pelo menos o que o anterior exige."
    : d.levels.some((l, i) => i > 0 && l.spentCents === d.levels[i - 1].spentCents && l.orders === d.levels[i - 1].orders) ? "Dois níveis exigem o mesmo. Informe gasto ou pedidos mínimos." : d.period === "days" && !d.days ? "Informe quantos dias contam." : "",
  referral: (d: ReferralProgram) => d.referrer.kind === "none" && d.referred.kind === "none" ? "Escolha pelo menos um prêmio."
    : [d.referrer, d.referred].some(g => (g.kind === "coupon" && !g.offerId) || ((g.kind === "points" || g.kind === "cashback") && !g.amount)) ? "Complete o prêmio." : "",
}
function programIssue(kind: Kind, definition: Definitions[Kind]) {
  const { startsOn, endsOn } = definition
  return startsOn && endsOn && endsOn < startsOn ? "O fim vem antes do início." : issues[kind](definition as never)
}

function ProgramForm({ start, close }: { start: Draft<Kind>; close: () => void }) {
  const { lists } = useCrm(), [draft, setDraft] = useState(start), [step, setStep] = useState<"edit" | "check">("edit"), [issue, setIssue] = useState("")
  const { kind, definition } = draft
  const set = (part: object) => { setDraft({ ...draft, definition: { ...definition, ...part } as Definitions[Kind] }); setIssue("") }
  function next(event: FormEvent) {
    event.preventDefault()
    const found = !draft.name.trim() ? "Dê um nome." : programIssue(kind, definition)
    setIssue(found)
    if (found) return
    setDraft({ ...draft, definition: "rules" in definition ? tidy(definition) : definition })
    setStep("check")
  }
  return <Dialog wide title={titles[kind]} close={close}>
    {step === "check" ? <ReviewStep draft={draft} accept={kind === "cashback" && !lists.config.cashbackPolicy} back={() => setStep("edit")} done={close} />
      : <form noValidate className="grid min-w-0 gap-5" onSubmit={next}>
        <Field label="Nome do programa" required value={draft.name} input={{ maxLength: 80 }} onChange={e => { setDraft({ ...draft, name: e.target.value }); setIssue("") }} />
        {kind === "points" ? <PointsFields value={definition as PointsProgram} set={set} />
          : kind === "cashback" ? <CashbackFields value={definition as CashbackProgram} set={set} />
          : kind === "card" ? <CardFields value={definition as StampCard} set={set} />
          : kind === "tiers" ? <TierFields value={definition as TierProgram} set={set} />
          : <ReferralFields value={definition as ReferralProgram} set={set} />}
        <Submit error={issue} back={close}>Conferir</Submit>
      </form>}
  </Dialog>
}

export default function Programs() {
  const { access } = useCrm(), manage = access["loyalty.manage"], [archived, setArchived] = useState(false)
  const { data, failed, problem } = useData<OfferRow[]>("offers?kinds=" + order.join(",") + (archived ? "&archived=1" : ""))
  const [editing, setEditing] = useState<Draft<Kind>>(), [history, setHistory] = useState<OfferRow>()
  const edit = (row: OfferRow) => setEditing({ kind: row.kind as Kind, id: row.id, revision: row.revision, name: row.name, campaignId: row.campaignId, definition: (row.draft ?? row.definition) as Definitions[Kind], row })
  function panel(kind: Kind, rows: OfferRow[]) {
    if (archived && !rows.length) return null
    // Several stamp cards may run together. The others have one program each.
    const add = manage && !archived && (kind === "card" || !rows.length)
    return <Panel key={kind} title={titles[kind]} action={add && <Button aria-label={"Configurar " + titles[kind]} onClick={() => setEditing({ kind, name: titles[kind], campaignId: null, definition: fresh[kind]() })}>{rows.length ? "Novo cartão" : "Configurar"}</Button>}>
      {rows.map(row => <article key={row.id} aria-label={row.name} className={managementRow + " grid! gap-2"}>
        <OfferHead row={row} /><p className="m-0! text-inherit!">{row.summary}</p>
        <OfferActions row={row} edit={() => edit(row)} history={() => setHistory(row)} canEdit={manage} canPublish={manage} />
      </article>)}
      {!rows.length && <p className="m-0!">Desativado.</p>}
    </Panel>
  }
  return <div className="grid gap-4">
    <FilterGroup label="Situação"><FilterButton pressed={!archived} onClick={() => setArchived(false)}>Em uso</FilterButton><FilterButton pressed={archived} onClick={() => setArchived(true)}>Arquivados</FilterButton></FilterGroup>
    <Loaded what="programas" data={data} failed={failed} problem={problem}>{all => <>{order.map(kind => panel(kind, all.filter(r => r.kind === kind)))}{archived && !all.length && <Empty>Nada arquivado.</Empty>}</>}</Loaded>
    {editing && <ProgramForm start={editing} close={() => setEditing(undefined)} />}
    {history && <HistoryDialog row={history} close={() => setHistory(undefined)} />}
  </div>
}
