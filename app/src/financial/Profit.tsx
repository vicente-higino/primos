import { useState } from "react"
import Button from "@mui/material/Button"
import { afterCommission, channelRows, grossContribution, ingredientCost, netSales, type ProductReport, type ProductView } from "../analysis"
import { dateLabel } from "../finance"
import { useLive } from "../live"
import { useHistoryState } from "../navigation"
import type { Access } from "../permissions"
import ProductPanel from "../ProductPanel"
import { Notice } from "../Shell"
import { managementPanel, managementRow, summaryClass } from "../styles"
import { sourceLabels } from "../ticketLabels"
import { Empty, FilterButton, FilterGroup } from "../ui"
import { useReport } from "../useReport"
import { query, useData, useFinance, type Focus, type Section } from "./context"
import { DataTable, Line, Loaded, Panel, percent, PeriodPicker, periodOf, previousOf, reais, type Period } from "./parts"
import ProductDetail from "./ProductDetail"
import { classifyMenu, menuClasses, menuRules, type AttentionAlert, type AttentionItem, type AttentionReport, type MenuClass, type Unclassified } from "./profitability"
import { OrderMargins } from "./Results"

const points = (value: number) => (value > 0 ? "+" : "−") + Math.abs(value * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " p.p."
const tones = { danger: "border-danger", warning: "border-warning", info: "border-info" } as const
const text = { danger: "text-danger", warning: "text-warning", info: "text-info" } as const
const shown = 5

function Problem({ alert, open }: { alert: AttentionAlert; open: (item: AttentionItem) => void }) {
  const [all, setAll] = useState(false), items = all ? alert.items : alert.items.slice(0, shown)
  return <li className={`border-0 border-s-4 border-solid bg-white p-4 ${tones[alert.tone]}`}>
    <div className="flex flex-wrap items-baseline justify-between gap-x-5 gap-y-1"><h3 className="m-0! min-w-0 flex-[1_1_280px]">{alert.title}</h3>{alert.cents !== null && alert.cents > 0 && <span className="min-[600px]:text-right"><b className={`text-[1.15rem] ${text[alert.tone]}`}>{reais(alert.cents)}</b><small className="block text-muted">{alert.measure}</small></span>}</div>
    <p className="mt-1! mb-2! text-muted">{alert.why}</p>
    <ul className="m-0 list-none p-0">{items.map((item, i) => <li key={item.id + i} className="border-0 border-t border-solid border-rule"><Button variant="text" className="min-h-12 w-full justify-between gap-4 px-1 text-left" onClick={() => open(item)}><span className="min-w-0"><span className="block">{item.name}</span><span className="block text-[.9rem] font-normal text-muted">{item.detail}</span></span><span className="flex shrink-0 items-center gap-2">{item.cents !== null && item.cents >= 1 && <span>{reais(item.cents)}</span>}<span aria-hidden>›</span></span></Button></li>)}</ul>
    {alert.items.length > shown && !all && <Button className="mt-1" onClick={() => setAll(true)}>Mostrar todos ({alert.items.length})</Button>}
  </li>
}
function Attention({ openProduct }: { openProduct: (id: string) => void }) {
  const { open } = useFinance(), { data, failed, problem, current } = useData<AttentionReport>("attention")
  return <Loaded what="alertas" data={data} failed={failed} problem={problem}>{r => <section aria-label="Precisam de atenção" className={current ? "" : "opacity-60"}>
    <p className="mt-0! mb-3! text-muted">{dateLabel(r.from)} a {dateLabel(r.to)}, comparado com os 30 dias anteriores</p>
    {r.alerts.length ? <ul className="m-0 grid list-none grid-cols-[minmax(0,1fr)] gap-3 p-0">{r.alerts.map(a => <Problem key={a.kind} alert={a} open={item => item.kind === "product" ? openProduct(item.id) : a.kind === "stale" ? open("cmv") : open("cmv", { view: "prices", ingredient: item.id })} />)}</ul> : <Empty>Nada precisa de atenção.</Empty>}
    <details className="mt-3"><summary className={summaryClass}>Como os alertas são escolhidos</summary><ul className="m-0 grid gap-1 pb-2 pl-5"><li>Preço abaixo do custo: preço e receita comum de hoje, em cada canal com preço próprio.</li><li>Margem baixa: menos de 30% nas vendas do período.</li><li>Margem ou custo que mudou: pelo menos 10 unidades nos dois períodos, com queda de 5 pontos na margem ou custo acima do limite de Configurações.</li><li>Ingredientes: última compra contra a anterior ao período, pelo mesmo limite.</li><li>Embalagem: 10% ou mais do que entra em entregas e retiradas.</li><li>Custo antigo: mais de 90 dias sem compra nem correção.</li><li>Vende bem e deixa pouco: até 60% da contribuição média da categoria.</li><li>Os valores são estimativas. Um produto pode estar em mais de um alerta, então eles não se somam.</li></ul></details></section>}</Loaded>
}

const reasons: Record<Unclassified["reason"], string> = { cost: "Sem custo completo", new: "Vendido há menos de 28 dias", few: "Poucas vendas ou poucos produtos na categoria", off: "Fora do cardápio de hoje" }
function MenuGroups({ period, open }: { period: Period; open: (id: string) => void }) {
  const { data, failed, problem, current } = useData<ProductReport>("products?" + query({ from: period.from, to: period.to }))
  return <Loaded what="cardápio" data={data} failed={failed} problem={problem}>{r => { const { groups, left, short } = classifyMenu(r.products, r, r.first); return <div className={current ? "" : "opacity-60"}>
    {short && <Notice severity="info">Escolha um período de pelo menos {menuRules.days} dias.</Notice>}
    {!short && !groups.length && <Empty>Vendas insuficientes para comparar.</Empty>}
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 min-[900px]:grid-cols-2">{(Object.keys(menuClasses) as MenuClass[]).map(key => { const list = groups.filter(g => g.class === key).sort((a, b) => b.row.units - a.row.units); return groups.length > 0 && <Panel key={key} title={menuClasses[key].label}><p className="mt-0! mb-2!">Sugestão: {menuClasses[key].advice.toLowerCase()}</p>
      {list.map(g => <Button key={g.row.id} variant="text" className="min-h-12 w-full justify-between gap-4 rounded-none border-0 border-t border-solid border-rule px-1 text-left" onClick={() => open(g.row.id)}><span className="min-w-0"><span className="block">{g.row.name}</span><span className="block text-[.9rem] font-normal text-muted">{g.row.category}{g.row.estimatedUnits > 0 && " · custo em parte estimado"}</span></span><span className="shrink-0 text-right"><span className="block">{g.row.units.toLocaleString("pt-BR")} un.</span><span className="block text-[.9rem] font-normal">{reais(g.unit)} por un.</span></span></Button>)}
      {!list.length && <p className="mb-0!">Nenhum produto.</p>}</Panel> })}</div>
    {left.length > 0 && <details className="mt-3"><summary className={summaryClass}>Fora da comparação ({left.length})</summary>{(Object.keys(reasons) as Unclassified["reason"][]).map(reason => { const list = left.filter(l => l.reason === reason); return list.length > 0 && <p key={reason} className="mt-0! mb-2!"><b>{reasons[reason]}:</b> {list.map(l => l.row.name).join(", ")}</p> })}</details>}
    <details><summary className={summaryClass}>Como é calculado</summary><ul className="m-0 grid gap-1 pb-2 pl-5"><li>Cada produto é comparado só com os da mesma categoria.</li><li>Alta venda: pelo menos 70% da quantidade média por produto da categoria.</li><li>Alta contribuição: cada unidade deixa pelo menos a média da categoria, em reais e não em porcentagem.</li><li>A categoria precisa de 3 produtos e de 10 unidades por produto, em média.</li><li>São sugestões. Nada muda no cardápio sozinho.</li></ul></details></div> }}</Loaded>
}

/** The same products as in Produtos, by channel. Fees belong to orders, so they stand beside the contribution and never inside it. */
function Channels({ period }: { period: Period }) {
  const { access, open } = useFinance(), { data, failed, problem } = useData<ProductReport>("products?" + query({ from: period.from, to: period.to }))
  return <Loaded what="canais" data={data} failed={failed} problem={problem}>{r => { const rows = channelRows(r), kept = rows.some(row => row.amounts.commission > 0), uncharged = rows.reduce((sum, row) => sum + (row.figures.commission?.unknown ?? 0), 0); return rows.length > 0 && <Panel title="Produtos por canal" className="mt-4"><DataTable label="Produtos por canal" columns={[{ title: "Canal" }, { title: "Unidades", end: true }, { title: "Preço médio", end: true }, { title: "Descontos", end: true }, { title: "Vendas líquidas", end: true }, { title: "Custo", end: true }, { title: "Contribuição bruta", end: true }, { title: "Margem", end: true }, { title: "Taxas conhecidas", end: true }, ...(kept ? [{ title: "Após comissão", end: true }] : [])]}
    rows={rows.map(({ source, amounts: a, known, figures: f }) => ({ key: source, cells: [<span key="n" className="whitespace-nowrap">{sourceLabels[source]}</span>, a.units.toLocaleString("pt-BR"), a.units ? reais(netSales(a) / a.units) : "—", reais(a.discounts), reais(netSales(a)), <span key="i">{reais(ingredientCost(a))}{a.packaging > 0 && <small className="block text-muted">embalagens {reais(a.packaging)}</small>}</span>, <b key="c">{reais(grossContribution(a))}</b>, <span key="m">{percent(known.margin)}{a.missingUnits > 0 && <small className="block text-warning!">{a.missingUnits} un. sem custo</small>}</span>, <span key="f">{f.processing ? reais(f.processing.total) : "—"}{!!f.processing?.unknown && <small className="block text-warning!">{f.processing.unknown} sem taxa</small>}</span>, ...(!kept ? [] : a.unchargedUnits ? [<span key="k" className="text-warning">Comissão incompleta</span>] : [<span key="k"><b className={afterCommission(a) < 0 ? "text-danger" : ""}>{reais(afterCommission(a))}</b>{a.commission > 0 && <small className="block text-muted">comissão {reais(a.commission)}</small>}</span>])] }))} />
    {r.online.orders > 0 && <small className="mt-2">Fora da conta: {r.online.orders} pedidos pagos no iFood, {reais(r.online.total)}.</small>}{uncharged > 0 && <Notice severity="warning">{uncharged === 1 ? "1 pedido do iFood" : `${uncharged} pedidos do iFood`} sem comissão cadastrada. A margem real desse canal é menor.{access["finance.accounts"] && <div className="mt-2"><Button onClick={() => open("setup", { tab: "commission" })}>Informar comissão</Button></div>}</Notice>}</Panel> }}</Loaded>
}

const views = { attention: "Precisam de atenção", products: "Produtos", menu: "Cardápio", orders: "Canais e pedidos" } as const
type View = keyof typeof views
/** Rentabilidade: what to look at, each product, the menu as a whole, and orders by channel, area or hour. */
export default function Margins() {
  const { access, lists, focus, visit, refresh } = useFinance(), { online } = useLive(), sees = access["finance.costs"], offered = (Object.keys(views) as View[]).filter(v => sees || v === "orders")
  const asked = focus.product ? "products" : offered.find(v => v === focus.view), [chosen, setView] = useHistoryState<View>("rentabilidade" + visit, asked ?? offered[0], (value): value is View => offered.some(v => v === value)), view = offered.includes(chosen) ? chosen : offered[0]
  const [product, setProduct] = useHistoryState<string>("produto" + visit, focus.product ?? "", (value): value is string => typeof value === "string"), [period, setPeriod] = useState(periodOf("month", lists.today)), before = previousOf(period), show = (id: string) => { setProduct(id); window.scrollTo({ top: 0 }) }
  if (product && sees) return <div className="grid gap-4"><PeriodPicker value={period} change={setPeriod} /><ProductDetail id={product} period={period} before={before} back={() => setProduct("")} /></div>
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-4">{offered.length > 1 && <FilterGroup label="Rentabilidade">{offered.map(v => <FilterButton key={v} pressed={view === v} onClick={() => setView(v)}>{views[v]}</FilterButton>)}</FilterGroup>}
    {(view === "products" || view === "menu") && <PeriodPicker value={period} change={setPeriod} />}
    {view === "attention" ? <Attention openProduct={show} /> : view === "products" ? <section aria-label="Rentabilidade por produto"><ProductPanel from={period.from} to={period.to} before={before} online={online} refresh={refresh} path="/api/financial/products" open={show} initial={focus.list as ProductView | undefined} /></section>
      : view === "menu" ? <MenuGroups period={period} open={show} /> : <OrderMargins>{(by, range) => by === "source" && sees && <Channels period={range} />}</OrderMargins>}</div>
}

/** The last 30 days in Gestão → Hoje and in the Resumo of Financeiro, for whoever sees costs and results. */
export function ProfitSummary({ access, refresh, open }: { access: Access; refresh: number; open: (section: Section, focus?: Focus) => void }) {
  const { online } = useLive(), { data } = useReport<AttentionReport>("/api/financial/attention", online && access["finance.costs"] && access["finance.results"], refresh)
  if (!data || !data.totals.net) return null
  const { totals: t, counts: c, top } = data, count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
  const items: [string, () => void][] = [...(c.loss ? [[count(c.loss, "produto com preço abaixo do custo", "produtos com preço abaixo do custo"), () => open("margins", { view: "attention" })] as [string, () => void]] : []), ...(c.low ? [[count(c.low, "produto com margem baixa", "produtos com margem baixa"), () => open("margins", { view: "products", list: "low" })] as [string, () => void]] : []),
    ...(c.ingredients ? [[count(c.ingredients, "ingrediente com aumento relevante", "ingredientes com aumento relevante"), () => open("cmv", { view: "prices" })] as [string, () => void]] : []), ...(c.gaps ? [[count(c.gaps, "produto sem custo completo", "produtos sem custo completo"), () => open("margins", { view: "products", list: "gaps" })] as [string, () => void]] : [])]
  return <section aria-label="Rentabilidade em 30 dias" className={managementPanel + " mb-5"}><div className={managementRow}><h2 className="m-0 text-[1.5rem] font-bold">Rentabilidade em 30 dias</h2><Button onClick={() => open("margins", { view: "attention" })}>Ver o que precisa de atenção</Button></div>
    <div className={managementRow}><span>Contribuição bruta{t.missing > 0 && " (até)"} <b>{reais(t.contribution)}</b></span><span>Margem bruta <b>{t.margin === null ? "Indisponível" : percent(t.margin)}</b>{t.margin !== null && t.missing > 0 && <small>de {percent(t.share, 0)} das vendas, com custo completo</small>}</span>{t.change !== null && Math.abs(t.change) >= .001 && <span>Variação <b className={t.change < 0 ? "text-danger" : "text-ok"}>{points(t.change)}</b></span>}</div>
    {items.length > 0 && <div className="flex flex-wrap gap-2 py-3">{items.map(([label, go]) => <Button key={label} onClick={go}>{label}</Button>)}</div>}
    {top && <Line label={`Maior impacto estimado · ${top.name}`} value={reais(top.cents)} />}</section>
}
