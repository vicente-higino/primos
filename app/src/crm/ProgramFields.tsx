import Button from "@mui/material/Button"
import { useState } from "react"
import { Line, reais } from "../financial/parts"
import { formRow } from "../styles"
import { ChoiceGroup, Field, SelectField } from "../ui"
import { useCrm } from "./context"
import { cashbackFor, evaluate, extras, pointsFor, type Facts, type Line as SoldLine } from "./engine"
import { Check, CountInput, DayInput, MoneyInput, PercentInput, Picks } from "./Inputs"
import { tones, type Tone } from "./model"
import { always, conditionsOf, everyItem, wholeOrder, type CashbackProgram, type Gift, type PointsProgram, type ReferralProgram, type StampCard, type Tier, type TierProgram } from "./offers"
import { ItemPicker, RuleEditor } from "./Rules"

type EarningProgram = PointsProgram | CashbackProgram
type Common = Pick<PointsProgram, keyof PointsProgram & keyof CashbackProgram>
const section = "grid min-w-0 gap-3"

/** Rules that points and cashback have in common. */
function EarningFields({ value: d, set }: { value: Common; set: (part: Partial<Common>) => void }) {
  const { lists } = useCrm()
  return <>
    <section className={section}><h3 className="m-0">O que conta</h3>
      <ItemPicker label="Itens" value={d.of} change={of => set({ of })} />
      <MoneyInput label="Pedido a partir de" value={d.minCents} change={v => set({ minCents: v ?? 0 })} />
      <div className="grid">
        <Check label="Conta a taxa de entrega" value={d.includeFee} change={includeFee => set({ includeFee })} />
        <Check label="Conta itens vendidos com desconto" value={d.includeDiscounted} change={includeDiscounted => set({ includeDiscounted })} />
        <Check label="Conta a parte paga com cashback" value={d.includeCashback} change={includeCashback => set({ includeCashback })} />
        <Check label="Ganha também quando usa recompensa ou cashback" value={d.whenRedeeming} change={whenRedeeming => set({ whenRedeeming })} />
        <Check label="Só para quem entrou na fidelidade" value={d.enrolled} change={enrolled => set({ enrolled })} />
      </div>
      <Picks label="Formas de pagamento" options={lists.methods.filter(m => m.active || d.methods.includes(m.id))} value={d.methods} change={methods => set({ methods })} />
      {!d.methods.length && <small className="text-muted">Todas, menos fiado.</small>}
    </section>
    <section className={section}><h3 className="m-0">Quando vale</h3>
      <div className={formRow}><DayInput label="Começa em" value={d.startsOn} change={startsOn => set({ startsOn })} /><DayInput label="Termina em" value={d.endsOn} min={d.startsOn} change={endsOn => set({ endsOn })} /></div>
      <RuleEditor value={d.rules} change={rules => set({ rules })} />
      <div className={formRow}>
        <CountInput label="Libera depois de quantos dias" most={365} value={d.holdDays} change={v => set({ holdDays: v ?? 0 })} />
        <CountInput label="Vence em quantos dias" least={1} most={3650} value={d.validDays} change={validDays => set({ validDays })} />
      </div>
      <ChoiceGroup label="Arredondar" value={d.rounding} options={[["down", "Para baixo"], ["nearest", "Mais próximo"], ["up", "Para cima"]]} change={rounding => set({ rounding })} />
    </section>
  </>
}

/** Tries the program on typed amounts with the calculation of a real sale, leaving out conditions about the day, customer and items. */
function Preview({ kind, definition }: { kind: "points" | "cashback"; definition: EarningProgram }) {
  const { lists } = useCrm(), [spent, setSpent] = useState<number | undefined>(10_000), [units, setUnits] = useState<number | undefined>(1)
  const count = Math.max(1, units ?? 1)
  const lines: SoldLine[] = [{ id: "a", category: "", name: "", units: count, unitCents: Math.round((spent ?? 0) / count), options: [] }]
  const customer = { id: 0, tags: [], segments: [], tier: null, enrolled: true, purchases: 1, spentCents: 0, firstOn: null, lastOn: null, registeredOn: null, birthday: null }
  const facts: Facts = { source: "Counter", type: "Pickup", method: null, areaId: null, day: lists.today, weekday: 1, minute: 720, customer }
  const priced = evaluate({ lines, feeCents: 0, facts, candidates: [] }), money = { paid: priced.totalCents, total: priced.totalCents }
  const open = { rules: always, of: everyItem, startsOn: undefined, endsOn: undefined }
  const earned = kind === "points" ? pointsFor({ ...definition as PointsProgram, ...open }, lines, priced, facts, money, extras([])) : cashbackFor({ ...definition as CashbackProgram, ...open }, lines, priced, facts, money, extras([]))
  const limited = conditionsOf(definition.rules).length > 0 || !wholeOrder(definition.of)
  return <section aria-label="Simular ganho" className="grid gap-3 rounded-md border border-solid border-rule p-3"><h3 className="m-0">Simular</h3>
    <div className={formRow}><MoneyInput label="Valor dos itens" value={spent} change={setSpent} /><CountInput label="Unidades" least={1} most={1000} value={units} change={setUnits} /></div>
    <Line label={limited ? "Ganha, se o pedido cumprir as regras" : "Ganha"} value={kind === "points" ? earned.toLocaleString("pt-BR") + " " + (definition as PointsProgram).term : reais(earned)} strong />
  </section>
}

export function PointsFields({ value: d, set }: { value: PointsProgram; set: (part: Partial<PointsProgram>) => void }) {
  const { earn } = d
  return <>
    <section className={section}><h3 className="m-0">Quanto ganha</h3>
      <Field label="Como os pontos se chamam" required value={d.term} input={{ maxLength: 30 }} onChange={e => set({ term: e.target.value })} />
      <ChoiceGroup label="Ganha por" value={earn.mode} options={[["amount", "Valor gasto"], ["order", "Pedido finalizado"], ["items", "Unidade vendida"]]}
        change={mode => set({ earn: mode === "amount" ? { mode, cents: 0, points: earn.points } : { mode, points: earn.points } })} />
      <div className={formRow}>
        <CountInput label="Pontos" required least={1} most={100_000} value={earn.points} change={v => set({ earn: { ...earn, points: v ?? 0 } })} />
        {earn.mode === "amount" && <MoneyInput label="A cada" required value={earn.cents} change={v => set({ earn: { ...earn, cents: v ?? 0 } })} />}
        <CountInput label="Máximo por pedido" least={1} value={d.maxPerOrder} change={maxPerOrder => set({ maxPerOrder })} />
        <CountInput label="Máximo por dia" least={1} value={d.maxPerDay} change={maxPerDay => set({ maxPerDay })} />
        <CountInput label="Pontos de boas-vindas" value={d.welcome} change={v => set({ welcome: v ?? 0 })} />
      </div>
      <Preview kind="points" definition={d} />
    </section>
    <EarningFields value={d} set={set} />
  </>
}

export function CashbackFields({ value: d, set }: { value: CashbackProgram; set: (part: Partial<CashbackProgram>) => void }) {
  const { lists } = useCrm(), use = (part: Partial<CashbackProgram["use"]>) => set({ use: { ...d.use, ...part } })
  return <>
    <section className={section}><h3 className="m-0">Quanto ganha</h3>
      <div className={formRow}>
        <PercentInput label="Do valor pago" value={d.percent} change={v => set({ percent: v ?? 0 })} />
        <MoneyInput label="Valor fixo por pedido" value={d.cents} change={v => set({ cents: v ?? 0 })} />
        <PercentInput label="A mais na primeira compra" value={d.first} change={v => set({ first: v ?? 0 })} />
        <MoneyInput label="Máximo por pedido" value={d.maxPerOrder} change={maxPerOrder => set({ maxPerOrder })} />
        <MoneyInput label="Máximo por cliente no mês" value={d.maxPerMonth} change={maxPerMonth => set({ maxPerMonth })} />
      </div>
      <Preview kind="cashback" definition={d} />
    </section>
    <section className={section}><h3 className="m-0">Como o cliente usa</h3>
      <div className={formRow}>
        <MoneyInput label="Usar em pedido a partir de" value={d.use.minCents} change={v => use({ minCents: v ?? 0 })} />
        <PercentInput label="Paga até quanto dos itens" required value={d.use.percent} change={v => use({ percent: v ?? 0 })} />
      </div>
      <Check label="Pode somar com promoções e cupons" value={d.use.withOffers} change={withOffers => use({ withOffers })} />
      <Picks label="Só pagando o resto em" options={lists.methods.filter(m => m.active || d.use.methods.includes(m.id))} value={d.use.methods} change={methods => use({ methods })} />
      {!d.use.methods.length && <small className="text-muted">Qualquer forma.</small>}
    </section>
    <EarningFields value={d} set={set} />
  </>
}

export function CardFields({ value: d, set }: { value: StampCard; set: (part: Partial<StampCard>) => void }) {
  const { lists } = useCrm(), rewards = lists.offers.filter(o => o.kind === "reward" && o.version > 0)
  return <>
    <CountInput label="Selos para completar" required least={2} most={100} value={d.needed} change={v => set({ needed: v ?? 0 })} />
    <SelectField label="Recompensa" required value={d.rewardId || ""} hint={rewards.length ? undefined : "Publique antes uma recompensa."} onChange={e => set({ rewardId: Number(e.target.value) })}>
      <option value="">Escolha</option>{rewards.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</SelectField>
    <ChoiceGroup label="Ganha um selo por" value={d.perUnit ? "unit" : "order"} options={[["unit", "Unidade"], ["order", "Pedido"]]} change={next => set({ perUnit: next === "unit" })} />
    <ItemPicker label="Itens que dão selo" value={d.of} change={of => set({ of })} />
    <div className={formRow}>
      <MoneyInput label="Pedido a partir de" value={d.minCents} change={v => set({ minCents: v ?? 0 })} />
      <CountInput label="Máximo por pedido" least={1} value={d.maxPerOrder} change={maxPerOrder => set({ maxPerOrder })} />
      <CountInput label="Máximo por dia" least={1} value={d.maxPerDay} change={maxPerDay => set({ maxPerDay })} />
      <CountInput label="Selos vencem em quantos dias" least={1} most={3650} value={d.validDays} change={validDays => set({ validDays })} />
      <DayInput label="Começa em" value={d.startsOn} change={startsOn => set({ startsOn })} /><DayInput label="Termina em" value={d.endsOn} min={d.startsOn} change={endsOn => set({ endsOn })} />
    </div>
    <div className="grid">
      <Check label="Recomeça depois de completo" value={d.repeat} change={repeat => set({ repeat })} />
      <Check label="Selos que sobram vão para o próximo cartão" value={d.carry} change={carry => set({ carry })} />
      <Check label="Só para quem entrou na fidelidade" value={d.enrolled} change={enrolled => set({ enrolled })} />
    </div>
    <RuleEditor value={d.rules} change={rules => set({ rules })} />
    <Field label="Texto para o cliente" value={d.text} input={{ maxLength: 300 }} onChange={e => set({ text: e.target.value })} />
  </>
}

function LevelFields({ value: l, change, remove }: { value: Tier; change: (part: Partial<Tier>) => void; remove?: () => void }) {
  return <fieldset className="m-0 grid min-w-0 gap-3 rounded-md border border-solid border-rule p-3"><legend className="px-1 font-semibold">{l.name || "Novo nível"}</legend>
    <Field label="Nome" required value={l.name} input={{ maxLength: 30 }} onChange={e => change({ name: e.target.value })} />
    <div className={formRow}><MoneyInput label="Gasto mínimo" value={l.spentCents} change={v => change({ spentCents: v ?? 0 })} /><CountInput label="Pedidos mínimos" most={100_000} value={l.orders} change={v => change({ orders: v ?? 0 })} /></div>
    <ChoiceGroup label="Pontos" compact value={String(l.points)} options={[["100", "1×"], ["125", "1,25×"], ["150", "1,5×"], ["200", "2×"], ["300", "3×"]]} change={points => change({ points: Number(points) })} />
    <PercentInput label="Cashback a mais" value={l.cashback} change={v => change({ cashback: v ?? 0 })} />
    <Field label="Vantagens" value={l.benefits} input={{ maxLength: 300 }} onChange={e => change({ benefits: e.target.value })} />
    <SelectField label="Cor" value={l.tone} onChange={e => change({ tone: e.target.value as string })}>{(Object.keys(tones) as Tone[]).map(t => <option key={t} value={t}>{tones[t]}</option>)}</SelectField>
    {remove && <Button type="button" color="error" className="justify-self-end" onClick={remove}>Retirar nível</Button>}
  </fieldset>
}
export function TierFields({ value: d, set }: { value: TierProgram; set: (part: Partial<TierProgram>) => void }) {
  const last = d.levels.at(-1)
  return <>
    <ChoiceGroup label="Contam as compras" value={d.period} options={[["days", "Dos últimos dias"], ["month", "Do mês"], ["year", "Do ano"], ["always", "Desde sempre"]]} change={period => set({ period })} />
    <div className={formRow}>
      {d.period === "days" && <CountInput label="Quantos dias" required least={1} most={3650} value={d.days} change={v => set({ days: v ?? 0 })} />}
      <CountInput label="Dias de prazo antes de baixar de nível" zero most={365} value={d.graceDays} change={v => set({ graceDays: v ?? 0 })} />
    </div>
    {d.levels.map((l, i) => <LevelFields key={l.id} value={l} change={part => set({ levels: d.levels.map((x, j) => j === i ? { ...x, ...part } : x) })}
      remove={d.levels.length > 1 ? () => set({ levels: d.levels.filter((_, j) => j !== i) }) : undefined} />)}
    {last && d.levels.length < 8 && <Button type="button" className="justify-self-start" onClick={() => set({ levels: [...d.levels, { ...last, name: "", benefits: "", id: "n" + Date.now().toString(36) }] })}>Adicionar nível</Button>}
  </>
}

function GiftFields({ label, value: g, change }: { label: string; value: Gift; change: (value: Gift) => void }) {
  const { lists } = useCrm(), coupons = lists.offers.filter(o => o.kind === "promotion" && o.trigger === "code" && o.version > 0)
  return <section className={section}>
    <ChoiceGroup label={label} value={g.kind} options={[["points", "Pontos"], ["cashback", "Cashback"], ["coupon", "Cupom"], ["none", "Nada"]]}
      change={kind => change(kind === "coupon" ? { kind, offerId: 0, days: 30 } : kind === "none" ? { kind } : { kind, amount: 0 })} />
    {(g.kind === "points" || g.kind === "cashback") && <div key={g.kind} className={formRow}>
      {g.kind === "points" ? <CountInput label="Quantos pontos" required least={1} value={g.amount} change={v => change({ ...g, amount: v ?? 0 })} /> : <MoneyInput label="Valor" required value={g.amount} change={v => change({ ...g, amount: v ?? 0 })} />}
      <CountInput label="Vence em quantos dias" least={1} most={3650} value={g.days} change={days => change({ ...g, days })} /></div>}
    {g.kind === "coupon" && <div className={formRow}>
      <SelectField label="Promoção do cupom" value={g.offerId || ""} hint={coupons.length ? undefined : "Publique antes uma promoção que use cupom."} onChange={e => change({ ...g, offerId: Number(e.target.value) })}>
        <option value="">Escolha</option>{coupons.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}</SelectField>
      <CountInput label="Vale por quantos dias" required least={1} most={365} value={g.days} change={v => change({ ...g, days: v ?? 1 })} /></div>}
  </section>
}
export function ReferralFields({ value: d, set }: { value: ReferralProgram; set: (part: Partial<ReferralProgram>) => void }) {
  return <>
    <GiftFields label="Quem indica ganha" value={d.referrer} change={referrer => set({ referrer })} />
    <GiftFields label="Quem chega ganha" value={d.referred} change={referred => set({ referred })} />
    <div className={formRow}>
      <MoneyInput label="Primeira compra a partir de" value={d.minCents} change={v => set({ minCents: v ?? 0 })} />
      <CountInput label="Libera depois de quantos dias" zero most={365} value={d.holdDays} change={v => set({ holdDays: v ?? 0 })} />
      <CountInput label="Máximo por pessoa no mês" least={1} value={d.perMonth} change={perMonth => set({ perMonth })} />
      <CountInput label="Máximo por pessoa no total" least={1} value={d.total} change={total => set({ total })} />
      <DayInput label="Começa em" value={d.startsOn} change={startsOn => set({ startsOn })} /><DayInput label="Termina em" value={d.endsOn} min={d.startsOn} change={endsOn => set({ endsOn })} />
    </div>
  </>
}
