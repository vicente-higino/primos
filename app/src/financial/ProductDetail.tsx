import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { afterCommission, changeOf, grossContribution, ingredientCost, margin, netSales, perUnit, sumProducts, unitCostOf, type ProductAmounts, type ProductDetail as Detail } from "../analysis"
import CostSheet from "../CostSheet"
import { dateLabel } from "../finance"
import { rateOn, type CommissionRate } from "./reports"
import { quantityText } from "../forecast"
import { useLive } from "../live"
import { Notice } from "../Shell"
import { roundedUnit, type CostItem, type Unit } from "../stock"
import { summaryClass } from "../styles"
import { sourceLabels } from "../ticketLabels"
import { query, useData, useFinance } from "./context"
import { DataTable, Line, Loaded, Panel, percent, reais, type Period } from "./parts"

const points = (value: number) => (value > 0 ? "+" : "−") + Math.abs(value * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " p.p."
const was = (now: number | null | undefined, before: number | null | undefined) => before == null || now == null || Math.round(before) === Math.round(now) ? null : <small className="text-right font-normal">era {reais(before)}</small>
const days = ({ from, to }: { from: string; to: string }) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1

function Totals({ now, old }: { now: ProductAmounts; old: ProductAmounts | null }) {
  const unit = perUnit(now), before = old && perUnit(old), partial = now.missingUnits > 0, share = margin(now), change = changeOf(now, old ?? undefined)
  return <div className="grid gap-x-8 min-[761px]:grid-cols-2"><div><h3>No período</h3>
    <Line label="Quantidade vendida" value={<span className="block text-right">{now.units.toLocaleString("pt-BR")}{old && old.units !== now.units && <small className="font-normal">eram {old.units.toLocaleString("pt-BR")}</small>}</span>} />
    <Line label="Vendas brutas" value={reais(now.gross)} />{now.discounts > 0 && <Line label="Descontos" value={reais(-now.discounts)} />}{now.reversals > 0 && <Line label="Devoluções" value={reais(-now.reversals)} />}
    <Line label="Vendas líquidas" value={reais(netSales(now))} /><Line label="Custo dos ingredientes" value={reais(ingredientCost(now) - now.packaging)} /><Line label="Embalagens" value={reais(now.packaging)} />
    <Line label={partial ? "Contribuição bruta (até)" : "Contribuição bruta"} value={reais(grossContribution(now))} strong tone={grossContribution(now) < 0 ? "text-danger" : ""} /></div>
    <div><h3>Por unidade</h3><Line label="Preço médio" value={unit ? <span className="block text-right">{reais(unit.price)}{was(unit.price, before?.price)}</span> : "—"} /><Line label="Custo médio" value={unit?.cost == null ? "Incompleto" : <span className="block text-right">{reais(unit.cost)}{was(unit.cost, before?.cost)}</span>} /><Line label="Contribuição média" value={unit?.contribution == null ? "—" : <span className="block text-right">{reais(unit.contribution)}{was(unit.contribution, before?.contribution)}</span>} />
      <Line label="Margem bruta" value={<span className="block text-right">{share === null ? "Indisponível" : percent(share)}{change?.margin != null && Math.abs(change.margin) >= .001 && <small className="font-normal">{points(change.margin)}</small>}</span>} strong /></div></div>
}

/** One product: what its sales left, what they took from the stock, then today's recipe and prices to try. Never mixed. */
export default function ProductDetail({ id, period, before, back }: { id: string; period: Period; before: { from: string; to: string }; back: () => void }) {
  const { edit, lists } = useFinance(), rates = useData<CommissionRate[]>("commission").data, commission = rates && rateOn(rates, lists.today)?.percent, { menu } = useLive(), { data, failed, problem, current } = useData<Detail>("product?" + query({ id, from: period.from, to: period.to, compareFrom: before.from, compareTo: before.to })), costs = useData<CostItem[]>("costs")
  const item = menu?.items.find(i => i.id === id)
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-4"><Button className="justify-self-start" onClick={back}>Voltar aos produtos</Button>
    <Loaded what="produto" data={data} failed={failed} problem={problem}>{d => { const old = d.previous, amounts = d.amounts, sold = amounts.units + amounts.canceled > 0, total = d.ingredients.reduce((sum, i) => sum + i.cost, 0), channels = [...new Set(d.cells.map(c => c.source))].map(source => ({ source, row: sumProducts(d.cells.filter(c => c.source === source)) })).sort((a, b) => netSales(b.row) - netSales(a.row)), changeText = (key: number, packaging: boolean, now: number | null) => { const past = old?.ingredients.find(i => i.id === key && i.packaging === packaging), cost = past && unitCostOf(past); return !cost || now === null ? null : now / cost - 1 }
      return <div className={"grid grid-cols-[minmax(0,1fr)] gap-4 " + (current ? "" : "opacity-60")}><Typography variant="h2">{d.name}</Typography>
        <Panel title="Vendas do período"><p className="mt-0! mb-2!">{dateLabel(d.from)} a {dateLabel(d.to)}{old && ` · comparado com ${dateLabel(old.from)} a ${dateLabel(old.to)}`}</p>
          {!sold ? <p role="status">Nenhuma venda paga no período.</p> : <>
            {amounts.missingUnits > 0 && <Notice severity="warning">{amounts.missingUnits} de {amounts.units} unidades sem custo completo. A margem não pode ser calculada.</Notice>}
            {amounts.estimatedUnits > 0 && <Notice severity="info">{amounts.estimatedUnits} unidades com parte do custo estimada pelo preço de hoje: {reais(amounts.estimated)}.</Notice>}
            <Totals now={amounts} old={old?.amounts.units ? old.amounts : null} />
            {d.ingredients.length > 0 && <><h3>Ingredientes que formaram o custo</h3><DataTable label="Ingredientes do período" columns={[{ title: "Ingrediente" }, { title: "Quantidade", end: true }, { title: "Custo unitário", end: true }, { title: "Custo total", end: true }, { title: "% do custo", end: true }, { title: "Mudança", end: true }]} rows={d.ingredients.map(i => { const each = unitCostOf(i), change = changeText(i.id, i.packaging, each); return { key: i.id + (i.packaging ? "p" : ""), cells: [i.name + (i.packaging ? " · embalagem" : "") + (i.estimated ? " · estimado" : ""), quantityText(i.quantity, i.unit as Unit), each === null ? "Sem custo" : roundedUnit(each / 100, i.unit as Unit), reais(i.cost), total > 0 ? percent(i.cost / total) : "—", change === null ? "—" : Math.abs(change) < .0005 ? "Igual" : <b key="c" className={change > 0 ? "text-danger" : "text-ok"}>{change > 0 ? "+" : ""}{percent(change)}</b>] } })} /></>}
            {(channels.length > 1 || amounts.commission > 0) && <><h3>Por canal</h3><DataTable label="Canais do produto" columns={[{ title: "Canal" }, { title: "Quantidade", end: true }, { title: "Preço médio", end: true }, { title: "Vendas líquidas", end: true }, { title: "Custo", end: true }, { title: "Contribuição", end: true }, { title: "Margem", end: true }, ...(amounts.commission > 0 ? [{ title: "Comissão do iFood", end: true }, { title: "Contribuição após comissão", end: true }] : [])]} rows={channels.map(({ source, row }) => ({ key: source, cells: [sourceLabels[source], row.units, row.units ? reais(netSales(row) / row.units) : "—", reais(netSales(row)), reais(ingredientCost(row)), reais(grossContribution(row)), percent(margin(row)), ...(amounts.commission > 0 ? row.unchargedUnits ? ["Incompleta", "—"] : [source === "iFood" ? reais(row.commission) : "—", reais(afterCommission(row))] : [])] }))} /></>}
            <details><summary className={summaryClass}>Como é calculado</summary><ul className="m-0 grid gap-1 pb-2 pl-5"><li>O estoque registra o consumo por pedido. Quando um pedido tem vários produtos com o mesmo ingrediente, o custo é dividido pela quantidade da receita de cada um.</li><li>As vendas usam os preços da época, do cardápio em que o pedido foi aceito.</li><li>Um preparo feito aqui, como massa ou molho, aparece como um ingrediente só, pelo custo do lote.</li><li>Pedidos sem consumo no estoque usam o custo de hoje, marcado como estimado.</li></ul></details></>}</Panel>
        {item && menu && <section aria-label="Receita e preço de hoje"><Typography variant="h2">Receita e preço de hoje</Typography><p className="mt-1! mb-3! text-muted">Não depende do período.</p>
          <Loaded what="custos de hoje" {...costs}>{stock => <CostSheet key={id + ":" + menu.version} item={item} items={menu.items} stock={stock} commission={commission} volume={amounts.units > 0 ? Math.round(amounts.units / days(d) * 30) : undefined} edit={edit && (() => edit(id))} />}</Loaded></section>}
      </div> }}</Loaded></div>
}
