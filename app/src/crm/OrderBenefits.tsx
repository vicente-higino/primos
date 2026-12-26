import { useState } from "react"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { cents } from "../cash"
import { ledgerLine } from "../styles"
import { money } from "../ticketLabels"
import ReasonField from "../ReasonField"
import { ChoiceGroup, Field, FilterButton, FilterGroup, Modal } from "../ui"
import { preferenceKinds, type Quote } from "./model"
import type { AskedBenefits } from "./quoteBody"
import type { QuoteState } from "./useQuote"

const discountReasons = ["Atraso", "Erro no pedido", "Cliente fiel"]
const reais = (units: number) => money(units / 100)
const pointsText = (n: number) => n.toLocaleString("pt-BR") + (n === 1 ? " ponto" : " pontos")

type Props = {
  state: QuoteState; asked: AskedBenefits; change: (asked: AskedBenefits) => void; disabled?: boolean
  /** Staff discounts: shown to whoever can give one or ask someone to approve it. */
  discount?: boolean
  /** Asked only when some offer depends on it. Deliveries choose it in Recebimento. */
  method?: { value: string; options: readonly (readonly [string, string])[]; change: (id: string) => void }
}

/** Who is buying, in one line, and what staff wrote down about their taste. Nothing here changes the order. */
function Shopper({ quote }: { quote: Quote }) {
  const { loyalty, preferences, warning } = quote
  const allergy = preferences.filter(p => p.kind === "allergy"), tastes = preferences.filter(p => p.kind !== "allergy")
  const facts = loyalty ? [loyalty.tier?.name, loyalty.programs.points && pointsText(loyalty.points.available), loyalty.programs.points && loyalty.points.debt > 0 && `deve ${pointsText(loyalty.points.debt)}`, loyalty.programs.cashback && reais(loyalty.cashback.available) + " de cashback",
    ...loyalty.cards.map(c => `${c.name} ${c.stamps}/${c.needed}`)].filter(Boolean) : []
  if (!facts.length && !preferences.length && !warning) return null
  return <div className="grid gap-1">
    {warning && <strong role="alert" className="text-danger">{warning}</strong>}
    {facts.length > 0 && <strong>{facts.join(" · ")}</strong>}
    {allergy.length > 0 && <p role="alert" className="m-0 font-semibold text-danger">Alergia informada: {allergy.map(p => p.text).join(", ")}. Confirme com o cliente e avise a cozinha.</p>}
    {tastes.length > 0 && <span className="text-muted">{tastes.map(p => `${preferenceKinds[p.kind]}: ${p.text}`).join(" · ")}</span>}
  </div>
}

function CouponField({ asked, change, close }: { asked: AskedBenefits; change: (asked: AskedBenefits) => void; close: () => void }) {
  const [code, setCode] = useState("")
  const add = () => { if (code.trim().length < 3) return; change({ ...asked, codes: [...asked.codes, code.trim()] }); close() }
  return <div className="grid gap-2">
    <Field label="Código do cupom" autoFocus value={code} input={{ maxLength: 40, autoCapitalize: "characters", autoComplete: "off", enterKeyHint: "done" }}
      onChange={e => setCode(e.target.value)} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); add() } }}
      action={<Button type="button" variant="contained" color="primary" disabled={code.trim().length < 3} onClick={add}>Aplicar</Button>} />
    <Button type="button" onClick={close}>Voltar</Button>
  </div>
}

function DiscountField({ asked, change, close }: { asked: AskedBenefits; change: (asked: AskedBenefits) => void; close: () => void }) {
  const [unit, setUnit] = useState<"percent" | "cents">("percent"), [value, setValue] = useState(""), [reason, setReason] = useState("")
  const amount = cents(value), valid = amount !== null && amount > 0 && (unit === "cents" || amount <= 10_000) && !!reason.trim()
  return <div className="grid gap-3">
    <ChoiceGroup label="Desconto em" value={unit} change={next => { setUnit(next); setValue("") }} options={[["percent", "Porcentagem"], ["cents", "Reais"]]} />
    <Field label={unit === "percent" ? "Desconto (%)" : "Desconto (R$)"} value={value} input={{ inputMode: "decimal", maxLength: 9 }} onChange={e => setValue(e.target.value)} />
    <FilterGroup label="Preencher desconto" className="grid grid-cols-4">
      {["5", "10", "15", "20"].map(n => <FilterButton key={n} type="button" className="min-w-0 px-1.5" pressed={amount === Number(n) * 100} onClick={() => setValue(n)}>{unit === "percent" ? n + "%" : "R$ " + n}</FilterButton>)}
    </FilterGroup>
    <ReasonField reasons={discountReasons} value={reason} change={setReason} />
    <div className="flex flex-wrap gap-2"><Button type="button" onClick={close}>Voltar</Button>
      <Button type="button" variant="contained" color="primary" disabled={!valid} onClick={() => { change({ ...asked, manual: { [unit]: amount!, reason: reason.trim() } }); close() }}>Dar desconto</Button></div>
  </div>
}

/** Every offer the server looked at, applied or not, and why. */
function Offers({ quote, asked, change, close }: { quote: Quote; asked: AskedBenefits; change: (asked: AskedBenefits) => void; close: () => void }) {
  return <Modal aria-labelledby="offers-title" onCancel={close}><div className="grid gap-4">
    <Typography variant="h2" id="offers-title">Promoções</Typography>
    {quote.choices.length > 0 && <div role="group" aria-label="Escolher promoção" className="grid gap-2">{quote.choices.map(o => <Button type="button" key={o.offerId} className="min-h-14 justify-start text-left" onClick={() => { change({ ...asked, choices: [...asked.choices, o.offerId] }); close() }}>
      <span><strong>{o.name}</strong><small className="block font-normal">{o.text}</small></span></Button>)}</div>}
    {quote.priced.applied.map(a => <div key={a.offerId + ":" + (a.couponId ?? "")} className={ledgerLine}><span>{a.name}</span><b className="text-ok">{a.itemCents + a.feeCents > 0 ? "− " + reais(a.itemCents + a.feeCents) : "Aplicada"}</b></div>)}
    {quote.priced.excluded.map((o, i) => <div key={o.offerId + ":" + i} className={ledgerLine}><span>{o.name}<small className="block text-muted">{o.reason}</small></span><span className="text-muted">Não aplicada</span></div>)}
    {!quote.choices.length && !quote.priced.applied.length && !quote.priced.excluded.length && <p>Nenhuma promoção no ar.</p>}
    <Button type="button" variant="contained" onClick={close}>Fechar</Button>
  </div></Modal>
}

/** Offers and balances of the order being keyed in. It asks for nothing: ordinary orders pass straight by. */
export default function OrderBenefits({ state, asked, change, disabled, discount, method }: Props) {
  const { quote, pending, error } = state
  const [open, setOpen] = useState<"coupon" | "rewards" | "discount" | "offers">()
  if (!quote) return error ? <div className="mt-3 grid gap-2 border-0 border-t-2 border-solid border-ok pt-3">
    <p role="alert" className="m-0 text-danger">{error}</p>
    {asked.codes.length > 0 && <Button type="button" onClick={() => change({ ...asked, codes: asked.codes.slice(0, -1) })}>Tirar cupom {asked.codes.at(-1)}</Button>}
  </div> : null
  const { priced, earned, loyalty } = quote, close = () => setOpen(undefined)
  const problems = priced.excluded.filter(o => o.chosen), cashbackLeft = (loyalty?.cashback.available ?? 0), points = asked.rewards.length > 0
  const off = priced.discountCents + priced.feeDiscountCents + priced.cashbackCents
  const without: Record<string, (offer: { offerId: number; code?: string; grantId?: number }) => void> = {
    coupon: o => change({ ...asked, codes: asked.codes.filter(c => c.toUpperCase().replace(/[\s-]+/g, "") !== o.code) }),
    reward: o => change({ ...asked, rewards: asked.rewards.filter(r => r.offerId !== o.offerId || r.grantId !== o.grantId) }),
    cashback: () => change({ ...asked, cashback: 0 }),
    promotion: o => change({ ...asked, choices: asked.choices.filter(id => id !== o.offerId) }),
  }
  const row = (key: string, name: string, cents: number, remove?: () => void) => <div key={key} className="flex min-h-12 items-center justify-between gap-2">
    <span className="min-w-0 [overflow-wrap:anywhere]">{name}</span>
    <span className="flex shrink-0 items-center gap-1"><b className="text-ok">{cents > 0 ? "− " + reais(cents) : "Aplicada"}</b>
      {remove && <Button type="button" variant="text" aria-label={"Remover " + name} disabled={disabled} onClick={remove}>Remover</Button>}</span></div>
  return <section aria-label="Benefícios" aria-busy={pending} className="mt-3 grid gap-2.5 border-0 border-t-2 border-solid border-ok pt-3">
    <Shopper quote={quote} />
    {method && quote.asksMethod && <ChoiceGroup label="Pagamento" value={method.value} disabled={disabled} change={method.change} options={[["", "A definir"], ...method.options]} maxButtons={7} />}
    {(off > 0 || priced.applied.length > 0) && <div>
      <div className={ledgerLine}><span>Itens sem desconto</span><span>{reais(priced.itemsCents)}</span></div>
      {priced.applied.map(a => row(a.kind + a.offerId + ":" + (a.couponId ?? a.grantId ?? ""), a.name + (a.code ? " · " + a.code : a.points ? " · " + pointsText(a.points) : ""), a.itemCents + a.feeCents,
        a.kind !== "promotion" || asked.choices.includes(a.offerId) ? () => without[a.kind](a) : undefined))}
      {priced.manualCents > 0 && row("manual", "Desconto da equipe · " + asked.manual?.reason, priced.manualCents, () => change({ ...asked, manual: undefined }))}
      {priced.cashbackCents > 0 && row("cashback", "Cashback", priced.cashbackCents, () => change({ ...asked, cashback: 0 }))}
      {priced.notes.map(note => <small key={note} className="block text-muted">{note}</small>)}
    </div>}
    {problems.map((o, i) => <div key={i} role="alert" className="flex min-h-12 items-center justify-between gap-2 text-danger"><span>{o.name}: {o.reason}</span>
      <Button type="button" variant="text" aria-label={"Tirar " + o.name} onClick={() => without[o.kind](o)}>Tirar</Button></div>)}
    {error && <p role="alert" className="m-0 text-danger">{error}</p>}
    {open === "coupon" ? <CouponField asked={asked} change={change} close={close} />
      : open === "discount" ? <DiscountField asked={asked} change={change} close={close} />
      : open === "rewards" ? <div className="grid gap-2" role="group" aria-label="Recompensas">
        {quote.rewards.map(r => <Button type="button" key={r.offerId + ":" + (r.grantId ?? "")} className="min-h-14 justify-between gap-3 text-left" disabled={disabled || r.missing > 0 || !!r.problem} onClick={() => { change({ ...asked, rewards: [...asked.rewards, { offerId: r.offerId, ...(r.grantId ? { grantId: r.grantId } : {}) }] }); close() }}>
          <span className="min-w-0"><strong>{r.name}</strong><small className="block font-normal">{r.problem ?? (r.missing > 0 ? `Faltam ${pointsText(r.missing)}` : r.text)}</small></span>
          <span className="shrink-0">{r.points ? pointsText(r.points) : "Grátis"}</span></Button>)}
        <Button type="button" onClick={close}>Voltar</Button>
      </div>
      : <div className="flex flex-wrap gap-2 [&>button]:min-h-12 [&>button]:flex-[1_1_130px]">
        <Button type="button" disabled={disabled || asked.codes.length >= 5} onClick={() => setOpen("coupon")}>Adicionar cupom</Button>
        {quote.rewards.length > 0 && <Button type="button" disabled={disabled} onClick={() => setOpen("rewards")}>{points ? "Outra recompensa" : quote.rewards.some(r => !r.points) ? `Recompensas (${quote.rewards.length})` : "Usar pontos"}</Button>}
        {cashbackLeft > 0 && !asked.cashback && <Button type="button" disabled={disabled} onClick={() => change({ ...asked, cashback: cashbackLeft })}>Usar cashback · {reais(cashbackLeft)}</Button>}
        {quote.coupons.map(c => <Button type="button" key={c.code} disabled={disabled} onClick={() => change({ ...asked, codes: [...asked.codes, c.code] })}>Cupom {c.name}</Button>)}
        {(quote.choices.length > 0 || priced.excluded.length > 0) && <Button type="button" disabled={disabled} onClick={() => setOpen("offers")}>Ver promoções</Button>}
        {discount && !asked.manual && <Button type="button" disabled={disabled} onClick={() => setOpen("discount")}>Dar desconto</Button>}
      </div>}
    {loyalty && (earned.points > 0 || earned.cashback > 0 || earned.stamps > 0) && <small className="text-ok">Ganha {[earned.points > 0 && pointsText(earned.points), earned.cashback > 0 && reais(earned.cashback) + " de cashback", earned.stamps > 0 && (earned.stamps === 1 ? "1 selo" : earned.stamps + " selos")].filter(Boolean).join(", ")} ao finalizar</small>}
    {open === "offers" && <Offers quote={quote} asked={asked} change={change} close={close} />}
  </section>
}

/** What came off a saved order, for its details and receipts. */
export function BenefitLines({ benefits }: { benefits?: import("./model").OrderBenefits }) {
  if (!benefits) return null
  return <>{benefits.items.filter(i => i.amount > 0).map((item, i) => <div key={i} className={ledgerLine}><span>{item.kind === "cashback" ? "Cashback" : item.name}</span><b className="text-ok">− {money(item.amount)}</b></div>)}</>
}
