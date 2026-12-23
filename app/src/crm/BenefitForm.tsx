import Button from "@mui/material/Button"
import { formRow } from "../styles"
import { ChoiceGroup, SelectField } from "../ui"
import { useCrm } from "./context"
import { CountInput, MoneyInput, PercentInput, Picks } from "./Inputs"
import { optionsOf } from "./names"
import { ItemPicker } from "./Rules"
import { everyItem, wholeOrder, type Benefit, type BenefitKind } from "./offers"

export const benefitNames: Record<BenefitKind, string> = {
  percent: "Desconto em porcentagem", amount: "Desconto em reais", price: "Preço especial", buyGet: "Leve mais, pague menos", bundle: "Combo com preço fechado", steps: "Desconto que cresce", option: "Adicional ou tamanho sem custo",
  delivery: "Desconto na entrega", points: "Mais pontos", cashback: "Mais cashback", coupon: "Cupom para outro dia",
}
const fresh: Record<BenefitKind, Benefit> = {
  percent: { kind: "percent", percent: 0, of: everyItem }, amount: { kind: "amount", cents: 0, of: everyItem }, price: { kind: "price", cents: 0, of: everyItem }, buyGet: { kind: "buyGet", buy: everyItem, units: 1, get: everyItem, gets: 1, percent: 10_000 },
  bundle: { kind: "bundle", cents: 0, parts: [{ of: everyItem, units: 1 }, { of: everyItem, units: 1 }] }, steps: { kind: "steps", of: everyItem, by: "cents", steps: [{ from: 0, percent: 0 }, { from: 0, percent: 0 }] }, option: { kind: "option", options: [], of: everyItem, units: 1, percent: 10_000 },
  delivery: { kind: "delivery", mode: "free", value: 0 }, points: { kind: "points", factor: 200, bonus: 0 }, cashback: { kind: "cashback", percent: 0, cents: 0 }, coupon: { kind: "coupon", offerId: 0, days: 30 },
}

/** What is still missing before the benefit means anything. */
export function benefitIssue(b: Benefit): string {
  const name = benefitNames[b.kind]
  if (b.kind === "percent" && !b.percent) return "Informe a porcentagem do desconto."
  if ((b.kind === "amount" || b.kind === "price") && !b.cents) return `Informe o valor em “${name}”.`
  if (b.kind === "buyGet" && (!b.units || !b.gets || !b.percent)) return `Complete “${name}”.`
  if (b.kind === "bundle") return !b.cents ? "Informe o preço do combo." : b.parts.some(p => !p.units || wholeOrder(p.of)) ? "Escolha os itens de cada parte do combo." : ""
  if (b.kind === "steps" && b.steps.some(s => !s.from || !s.percent)) return "Complete todas as faixas do desconto."
  if (b.kind === "option" && (!b.options.length || !b.units)) return "Escolha o adicional ou tamanho."
  if (b.kind === "delivery" && b.mode !== "free" && b.mode !== "fixed" && !b.value) return "Informe o desconto na entrega."
  if (b.kind === "points" && b.factor === 100 && !b.bonus) return "Informe quantos pontos a mais."
  if (b.kind === "cashback" && !b.percent && !b.cents) return "Informe o cashback a mais."
  if (b.kind === "coupon" && !b.offerId) return "Escolha a promoção do cupom."
  return ""
}

function Fields({ value: b, change }: { value: Benefit; change: (value: Benefit) => void }) {
  const { lists } = useCrm()
  switch (b.kind) {
    case "percent": return <><PercentInput label="Desconto" required value={b.percent} change={v => change({ ...b, percent: v ?? 0 })} /><ItemPicker label="Em quais itens" all="Pedido inteiro" value={b.of} change={of => change({ ...b, of })} />
      {!wholeOrder(b.of) && <CountInput label="A partir de quantas unidades" least={1} most={1000} value={b.minUnits} change={minUnits => change({ ...b, minUnits })} />}</>
    case "amount": return <><MoneyInput label="Desconto" required value={b.cents} change={v => change({ ...b, cents: v ?? 0 })} /><ItemPicker label="Em quais itens" all="Pedido inteiro" value={b.of} change={of => change({ ...b, of })} />
      <ChoiceGroup label="Desconto" value={b.each ? "each" : "once"} options={[["once", "Uma vez no pedido"], ["each", "Em cada unidade"]]} change={next => change({ ...b, each: next === "each" || undefined })} /></>
    case "price": return <><MoneyInput label="Preço de cada unidade" required value={b.cents} change={v => change({ ...b, cents: v ?? 0 })} /><ItemPicker label="Em quais itens" value={b.of} change={of => change({ ...b, of })} /></>
    case "buyGet": return <><CountInput label="Na compra de quantas unidades" required least={1} most={1000} value={b.units} change={v => change({ ...b, units: v ?? 0 })} /><ItemPicker label="Itens da compra" all="Qualquer item" value={b.buy} change={buy => change({ ...b, buy })} />
      <CountInput label="Quantas unidades recebem o desconto" required least={1} most={1000} value={b.gets} change={v => change({ ...b, gets: v ?? 0 })} /><ItemPicker label="Itens com desconto" all="Qualquer item" value={b.get} change={get => change({ ...b, get })} />
      <div className={formRow}><PercentInput label="Desconto nessas unidades" required value={b.percent} change={v => change({ ...b, percent: v ?? 0 })} /><CountInput label="Vezes por pedido" least={1} most={1000} value={b.sets} change={sets => change({ ...b, sets })} /></div></>
    case "bundle": return <><MoneyInput label="Preço do combo" required value={b.cents} change={v => change({ ...b, cents: v ?? 0 })} />
      {b.parts.map((p, i) => { const set = (part: Partial<typeof p>) => change({ ...b, parts: b.parts.map((x, j) => j === i ? { ...x, ...part } : x) })
        return <div key={i + ":" + b.parts.length} className="grid min-w-0 gap-3 border-0 border-t border-solid border-rule pt-3"><div className="flex items-center justify-between gap-2"><b>Parte {i + 1}</b>{b.parts.length > 2 && <Button type="button" onClick={() => change({ ...b, parts: b.parts.filter((_, j) => j !== i) })}>Retirar parte</Button>}</div>
          <CountInput label="Unidades" required least={1} most={100} value={p.units} change={v => set({ units: v ?? 0 })} /><ItemPicker label="Itens" all="Qualquer item" value={p.of} change={of => set({ of })} /></div> })}
      <div className="flex flex-wrap items-end gap-3">{b.parts.length < 8 && <Button type="button" onClick={() => change({ ...b, parts: [...b.parts, { of: everyItem, units: 1 }] })}>Adicionar parte</Button>}</div>
      <CountInput label="Combos por pedido" least={1} most={1000} value={b.sets} change={sets => change({ ...b, sets })} /></>
    case "steps": return <><ChoiceGroup label="Conta por" value={b.by} options={[["cents", "Valor dos itens"], ["units", "Quantidade"]]} change={by => change({ ...b, by, steps: b.steps.map(s => ({ ...s, from: 0 })) })} />
      {b.steps.map((s, i) => { const set = (part: Partial<typeof s>) => change({ ...b, steps: b.steps.map((x, j) => j === i ? { ...x, ...part } : x) })
        return <div key={b.by + i + ":" + b.steps.length} className="grid grid-cols-[1fr_1fr_auto] items-end gap-2 max-[660px]:grid-cols-2">{b.by === "cents" ? <MoneyInput label="A partir de" required value={s.from} change={v => set({ from: v ?? 0 })} /> : <CountInput label="A partir de" required least={1} value={s.from} change={v => set({ from: v ?? 0 })} />}
          <PercentInput label="Desconto" required value={s.percent} change={v => set({ percent: v ?? 0 })} />{b.steps.length > 1 && <Button type="button" className="min-h-14" aria-label={"Retirar faixa " + (i + 1)} onClick={() => change({ ...b, steps: b.steps.filter((_, j) => j !== i) })}>Retirar</Button>}</div> })}
      {b.steps.length < 10 && <Button type="button" className="justify-self-start" onClick={() => change({ ...b, steps: [...b.steps, { from: 0, percent: 0 }] })}>Adicionar faixa</Button>}<ItemPicker label="Em quais itens" all="Pedido inteiro" value={b.of} change={of => change({ ...b, of })} /></>
    case "option": return <><ItemPicker label="Em quais itens" value={b.of} change={of => change({ ...b, of })} /><Picks label="Adicionais, sabores ou tamanhos" options={optionsOf(lists, b.of)} value={b.options} change={options => change({ ...b, options })} />
      <div className={formRow}><CountInput label="Quantos por pedido" required least={1} most={1000} value={b.units} change={v => change({ ...b, units: v ?? 0 })} /><PercentInput label="Desconto no adicional" required value={b.percent} change={v => change({ ...b, percent: v ?? 0 })} /></div></>
    case "delivery": return <><ChoiceGroup label="Entrega" value={b.mode} options={[["free", "Grátis"], ["fixed", "Taxa fixa"], ["amount", "Desconto em R$"], ["percent", "Desconto em %"]]} change={mode => change({ ...b, mode, value: 0 })} />
      {b.mode === "percent" ? <PercentInput key="percent" label="Desconto na taxa" required value={b.value} change={v => change({ ...b, value: v ?? 0 })} /> : b.mode !== "free" && <MoneyInput key={b.mode} label={b.mode === "fixed" ? "Taxa cobrada" : "Desconto na taxa"} required zero={b.mode === "fixed"} value={b.value} change={v => change({ ...b, value: v ?? 0 })} />}</>
    case "points": return <><ChoiceGroup label="Multiplicar os pontos" compact value={String(b.factor)} options={[["100", "Não"], ["150", "1,5×"], ["200", "2×"], ["300", "3×"]]} change={factor => change({ ...b, factor: Number(factor) })} /><CountInput label="Pontos a mais no pedido" value={b.bonus} change={v => change({ ...b, bonus: v ?? 0 })} /></>
    case "cashback": return <div className={formRow}><PercentInput label="Cashback a mais" value={b.percent} change={v => change({ ...b, percent: v ?? 0 })} /><MoneyInput label="Valor fixo a mais" value={b.cents} change={v => change({ ...b, cents: v ?? 0 })} /></div>
    case "coupon": { const usable = lists.offers.filter(o => o.kind === "promotion" && o.trigger === "code" && o.version > 0)
      return <><SelectField label="Promoção do cupom" required value={b.offerId ? String(b.offerId) : ""} hint={usable.length ? undefined : "Publique antes uma promoção que use cupom."} onChange={e => change({ ...b, offerId: Number(e.target.value) })}><option value="">Escolha</option>{usable.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}</SelectField>
        <CountInput label="Vale por quantos dias" required least={1} most={365} value={b.days} change={v => change({ ...b, days: v ?? 0 })} /></> }
  }
}

export default function BenefitList({ value, change }: { value: Benefit[]; change: (value: Benefit[]) => void }) {
  return <div className="grid min-w-0 gap-4">
    {value.map((b, i) => <fieldset key={i + b.kind + value.length} className="m-0 grid min-w-0 gap-3 rounded-md border border-solid border-rule p-3"><legend className="px-1 font-semibold">{benefitNames[b.kind]}</legend>
      <Fields value={b} change={next => change(value.map((x, j) => j === i ? next : x))} />
      {value.length > 1 && <Button type="button" color="error" className="justify-self-end" onClick={() => change(value.filter((_, j) => j !== i))}>Retirar benefício</Button>}
    </fieldset>)}
    {value.length < 8 && <SelectField label={value.length ? "Adicionar outro benefício" : "O que o cliente recebe"} value="" onChange={event => { const kind = event.target.value as BenefitKind; if (kind) change([...value, fresh[kind]]) }}>
      <option value="">Escolha</option>{(Object.keys(benefitNames) as BenefitKind[]).map(kind => <option key={kind} value={kind}>{benefitNames[kind]}</option>)}</SelectField>}
  </div>
}
