import { useState } from "react"
import Button from "@mui/material/Button"
import { dateLabel } from "../finance"
import { DataTable, Line, Loaded, Money, Panel, percent, read, reais, typed } from "../financial/parts"
import { Notice } from "../Shell"
import { managementRow, summaryClass } from "../styles"
import { ChoiceGroup, Empty, FilterButton, FilterGroup } from "../ui"
import { useHistoryState } from "../navigation"
import { pairRules, simulateCombo, simulateUpsell, startingCombo, type Combo, type Opportunities as Report, type Opportunity, type Pair } from "./baskets"
import { useCommand, useCrm, useData } from "./context"
import { CountInput } from "./Inputs"
import { weekdayNames } from "./habits"

const count = (n: number) => n.toLocaleString("pt-BR"), times = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " vezes"
const rates = [["5", "5%"], ["10", "10%"], ["20", "20%"], ["30", "30%"]] as const
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

function Upsell({ o, rate, costs }: { o: Opportunity; rate: number; costs: boolean }) {
  const s = simulateUpsell({ missing: o.missing, rate, price: o.price, cost: o.cost })
  return <li className={managementRow + " grid! grid-cols-[minmax(0,1fr)] gap-2"}>
    <h3 className="m-0! text-[1.1rem]">{o.fromName} + {o.toName}</h3>
    <p className="m-0! text-inherit!">{percent(o.confidence, 0)} dos {count(o.withFrom)} pedidos com {o.fromName} levaram {o.toName}. Nos pedidos em geral, {percent(o.base, 0)}.</p>
    <div className="rounded-md bg-chip px-3"><Line label={`Pedidos sem nada de ${o.category}`} value={count(o.missing)} /><Line label="Simulação: a mais" value={`${count(s.units)} un. · ${reais(s.salesCents)}`} strong />{costs && <Line label="Contribuição simulada" value={s.contributionCents === null ? "Faltam custos" : reais(s.contributionCents)} />}</div>
  </li>
}
function Upsells({ r }: { r: Report }) {
  const [rate, setRate] = useState<string>("10"), share = Number(rate) / 100, total = r.opportunities.reduce((sum, o) => { const s = simulateUpsell({ missing: o.once, rate: share, price: o.price, cost: o.cost }); return { sales: sum.sales + s.salesCents, left: sum.left + (s.contributionCents ?? 0), missing: sum.missing || s.contributionCents === null } }, { sales: 0, left: 0, missing: false })
  if (!r.opportunities.length) return <Panel title="Vender junto"><Empty>Poucos dados. Uma sugestão precisa de {pairRules.orders} pedidos com o produto e {pairRules.together} com os dois.</Empty></Panel>
  return <Panel title="Vender junto"><div className="grid gap-4">
    <ChoiceGroup label="E se aceitassem" value={rate} change={setRate} options={rates} />
    <div className="rounded-md border border-solid border-rule px-3" role="status"><Line label={`Todas juntas, em ${pairRules.days} dias`} value={reais(total.sales)} strong />{r.costs && <Line label="Contribuição simulada" value={(total.missing ? "pelo menos " : "") + reais(total.left)} />}<small className="mb-2">Cada pedido conta uma vez só. Simulação com os preços normais de hoje, não uma previsão.</small></div>
    <ul aria-label="Vender junto" className="m-0 list-none p-0">{r.opportunities.map(o => <Upsell key={o.from + o.to} o={o} rate={share} costs={r.costs} />)}</ul>
  </div></Panel>
}

function ComboCard({ c, costs, days }: { c: Combo; costs: boolean; days: number }) {
  const [text, setText] = useState(typed(startingCombo(c.separate))), [extra, setExtra] = useState<number | undefined>(0), price = read(text), monthly = Math.round(c.together / days * 30), s = price === null || price < 0 ? null : simulateCombo({ separate: c.separate, cost: c.cost, price, joint: monthly, extra: extra ?? 0 })
  return <li className={managementRow + " grid! grid-cols-[minmax(0,1fr)] gap-3"}>
    <div><h3 className="m-0! text-[1.1rem]">{c.names.join(" + ")}</h3><small>{count(c.together)} pedidos juntos em {days} dias, cerca de {count(monthly)} por mês</small>{c.like && <small className="text-warning!">Parecido com {c.like}, que já está no cardápio</small>}</div>
    <div className="grid grid-cols-2 gap-3 max-[420px]:grid-cols-1"><Money label="Preço do combo" value={text} change={setText} /><CountInput label="Pedidos novos por mês" zero value={extra} change={setExtra} /></div>
    <div className="rounded-md bg-chip px-3"><Line label="Preço separado" value={reais(c.separate)} />{costs && <Line label="Custo estimado" value={c.cost === null ? "Faltam custos" : reais(c.cost)} />}
      {s && <><Line label="Desconto" value={`${reais(s.discount)} · ${percent(s.share)}`} tone={s.discount < 0 ? "text-warning" : ""} />{s.unit !== null && <Line label="Contribuição por combo" value={`${reais(Math.round(s.unit))}${s.margin === null ? "" : " · " + percent(s.margin)}`} strong tone={s.unit < 0 ? "text-danger" : ""} />}
        <Line label="Menos receita de quem já compra tudo" value={reais(Math.max(0, s.given)) + " por mês"} />{s.difference !== null ? <Line label="Diferença simulada na contribuição" value={reais(Math.round(s.difference)) + " por mês"} strong tone={s.difference < 0 ? "text-danger" : "text-ok"} /> : <Line label="Diferença simulada na receita" value={reais(s.revenue) + " por mês"} strong />}
        {s.needed !== null && s.given > 0 && <Line label="Pedidos novos para compensar o desconto" value={count(s.needed) + " por mês"} />}</>}</div>
  </li>
}

function PairTable({ rows }: { rows: (Pair & { fromName: string; toName: string })[] }) {
  return rows.length ? <DataTable label="Comprados juntos" columns={[{ title: "Quem compra" }, { title: "Leva também" }, { title: "Pedidos com o primeiro", end: true }, { title: "Com os dois", end: true }, { title: "Frequência", end: true }, { title: "Mais que o normal", end: true }, { title: "Sem o segundo", end: true }]}
    rows={rows.map(p => ({ key: p.from + p.to, cells: [p.fromName, p.toName, count(p.withFrom), count(p.both), percent(p.confidence, 0), times(p.lift), count(p.without)] }))} /> : <Empty>Nenhuma combinação com dados suficientes.</Empty>
}

/** Off until someone turns it on. It says nothing about anyone: only which products go together. */
function CashierSwitch() {
  const { access, lists } = useCrm(), { blocked, error, send } = useCommand(), { suggest, version } = lists.config
  return <Panel title="Sugestões no Novo pedido"><div className={managementRow}><span>{suggest ? "Ligadas: até três produtos aparecem embaixo dos itens do pedido." : "Desligadas."}</span>
    {access["promotions.override"] && <Button disabled={blocked} onClick={() => void send("suggestions", { version, on: !suggest }, undefined, suggest ? "Sugestões desligadas." : "Sugestões ligadas.")}>{suggest ? "Desligar sugestões" : "Ligar sugestões"}</Button>}</div>{error && <p role="alert" className="text-danger!">{error}</p>}</Panel>
}

const views = { sell: "Vender junto", combos: "Combos", extras: "Adicionais", days: "Dias da semana" } as const
type View = keyof typeof views
export default function Opportunities() {
  const { focus, menu } = useCrm(), { data, failed, problem } = useData<Report>("opportunities"), asked = Object.keys(views).find((v): v is View => v === focus.view)
  const [view, setView] = useHistoryState<View>("oportunidades", asked ?? "sell", (v): v is View => typeof v === "string" && Object.hasOwn(views, v))
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
    <FilterGroup label="Oportunidades">{(Object.keys(views) as View[]).map(v => <FilterButton key={v} pressed={view === v} onClick={() => setView(v)}>{views[v]}</FilterButton>)}</FilterGroup>
    <Loaded what="oportunidades" data={data} failed={failed} problem={problem}>{r => <>
      <p className="m-0 text-muted">{count(r.orders)} pedidos pagos de {dateLabel(r.from)} a {dateLabel(r.to)}</p>
      {view === "sell" ? <><Upsells r={r} /><Panel title="Comprados juntos"><PairTable rows={r.pairs} />
          <details><summary className={summaryClass}>Como é calculado</summary><ul className="m-0 grid gap-1 pb-2 pl-5"><li>Frequência: de cada 100 pedidos com o primeiro produto, quantos levam o segundo.</li><li>Mais que o normal: quantas vezes essa frequência é maior que a do segundo produto em todos os pedidos. Um produto que sai com tudo fica perto de 1 e não aparece.</li><li>Precisa de {pairRules.orders} pedidos com o primeiro, {pairRules.together} com os dois, frequência de {percent(pairRules.share, 0)} e uma diferença que o acaso não explique.</li><li>Produtos da mesma categoria não são comparados. Em Vender junto, o segundo custa no máximo {pairRules.dearest} vezes o primeiro.</li><li>O que veio dentro de um combo ou de graça não conta como escolha.</li></ul></details></Panel><CashierSwitch /></>
        : view === "combos" ? <Panel title="Ideias de combo" action={menu && <Button onClick={menu}>Abrir o Cardápio</Button>}>{r.combos.length ? <><Notice severity="info">Simulação. Nenhum combo é criado.</Notice><ul aria-label="Ideias de combo" className="m-0 list-none p-0">{r.combos.map(c => <ComboCard key={c.products.join()} c={c} costs={r.costs} days={pairRules.days} />)}</ul></> : <Empty>Nenhuma combinação nova com pedidos suficientes.</Empty>}</Panel>
        : view === "extras" ? <><Panel title="Adicionais que mais saem">{r.extras.length ? <DataTable label="Adicionais que mais saem" columns={[{ title: "Adicional" }, { title: "Produto" }, { title: "Itens com ele", end: true }, { title: "Frequência", end: true }, { title: "Preço", end: true }, ...(r.costs ? [{ title: "Contribuição", end: true }] : [])]} rows={r.extras.map(e => ({ key: e.product + e.extra, cells: [e.extra, e.name, `${count(e.taken)} de ${count(e.lines)}`, percent(e.taken / e.lines, 0), reais(e.price), ...(r.costs ? [e.contribution === null ? "Faltam custos" : reais(e.contribution)] : [])] }))} /> : <Empty>Nenhum adicional pago com dados suficientes.</Empty>}</Panel>
          <Panel title="Categorias">{r.categories.length ? <DataTable label="Adicionais por categoria" columns={[{ title: "Categoria" }, { title: "Itens vendidos", end: true }, { title: "Com adicional ou opção a mais", end: true }]} rows={r.categories.map(c => ({ key: c.category, cells: [<>{c.category}{c.low && <small className="font-semibold text-warning!">Bem abaixo das outras</small>}</>, count(c.lines), percent(c.taken / c.lines, 0)] }))} /> : <Empty>Poucos dados.</Empty>}</Panel></>
        : <Panel title="Pedidos por dia aberto">{r.weekdays.length ? <DataTable label="Pedidos por dia da semana" columns={[{ title: "Dia" }, { title: "Dias abertos", end: true }, { title: "Pedidos por dia", end: true }]} rows={r.weekdays.map(d => ({ key: d.weekday, cells: [<>{capital(weekdayNames[d.weekday - 1])}{d.quiet && <small className="font-semibold text-warning!">Mais fraco que a média</small>}</>, d.days, d.perDay.toLocaleString("pt-BR", { maximumFractionDigits: 1 })] }))} /> : <Empty>Precisa de quatro dias abertos de cada dia da semana.</Empty>}</Panel>}
    </>}</Loaded>
  </div>
}
