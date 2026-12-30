import { useMemo, useState } from "react"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { changeOf, grossContribution, ingredientCost, knownMargin, lowMargin, margin, netSales, perUnit, productCsv, productView, scopedFigures, scopedProducts, sources, orderTypes, sumProducts, verdict,
  type ProductAmounts, type ProductReport, type ProductSales, type ProductScope, type ProductView } from "./analysis"
import type { OrderSource, RestaurantOrder } from "./domain"
import { dateLabel } from "./finance"
import { matchesAll, searchTerms } from "./search"
import SearchField from "./SearchField"
import { Notice } from "./Shell"
import { managementPanel, managementRow, summaryClass } from "./styles"
import { money, sourceLabels, typeLabels } from "./ticketLabels"
import { ChoiceGroup, Loading } from "./ui"
import { useReport } from "./useReport"

const reais = (cents: number) => money(cents / 100)
const percent = (value: number) => value.toLocaleString("pt-BR", { style: "percent", maximumFractionDigits: 1 })
const points = (value: number) => (value > 0 ? "+" : "−") + Math.abs(value * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " p.p."
const orders = (count: number) => count === 1 ? "1 pedido" : count + " pedidos"
const firstRows = 10

const viewLabels: Record<ProductView, string> = { sold: "Mais vendidos", best: "Maior contribuição", margin: "Maior margem", low: "Menor margem", falling: "Margem em queda", loss: "Prejuízo", gaps: "Sem custo completo", dearer: "Maior aumento de custo" }
const emptyViews: Record<ProductView, string> = {
  sold: "Nenhum produto vendido.", best: "Nenhum produto com custo completo e contribuição positiva.", margin: "Nenhum produto com custo completo.", low: "Nenhum produto com custo completo.",
  falling: "Nenhuma margem caiu em relação ao período anterior.", loss: "Nenhum produto com prejuízo.", gaps: "Todos os custos vieram do estoque na data do consumo.", dearer: "Nenhum custo subiu em relação ao período anterior.",
}

function Status({ row }: { row: ProductSales }) {
  const state = verdict(row)
  const flags: [string, string][] = []
  if (state === "loss") flags.push(["Prejuízo", "text-danger"])
  if (state === "low") flags.push([`Margem abaixo de ${percent(lowMargin)}`, "text-warning"])
  if (row.missingUnits) flags.push([`Custo incompleto em ${row.missingUnits} un.`, "text-warning"])
  if (row.estimatedUnits) flags.push([`Custo estimado pelo preço atual em ${row.estimatedUnits} un.`, "text-muted"])
  if (row.approximateUnits) flags.push([`Preço rateado em ${row.approximateUnits} un.`, "text-muted"])
  if (row.canceled) flags.push([`${row.canceled} un. canceladas`, "text-muted"])
  return flags.length ? <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-[.9rem] font-semibold">
    {flags.map(([text, tone]) => <li key={text} className={tone}>{text}</li>)}</ul> : null
}

function Figure({ label, value, tone = "", note }: { label: string; value: string; tone?: string; note?: string }) {
  return <div><dt className="text-[.9rem] text-muted">{label}</dt><dd className={`m-0 font-semibold tabular-nums ${tone}`}>{value}{note && <small className="block font-normal text-muted">{note}</small>}</dd></div>
}

function ProductRow({ row, before, bar, open }: { row: ProductSales; before?: ProductAmounts; bar: number; open?: () => void }) {
  const share = margin(row), result = grossContribution(row), partial = row.missingUnits > 0, unit = perUnit(row), change = changeOf(row, before)
  return <li className="grid gap-2 border-0 border-solid border-rule py-4 [&+&]:border-t">
    <h3 className="m-0">{open ? <Button variant="text" className="min-h-12 justify-start px-0 text-left text-[1.05rem] underline underline-offset-4" onClick={open}>{row.name}</Button> : row.name}</h3>
    <Status row={row} />
    <div aria-hidden="true" className="h-2.5"><div className={`h-full rounded-r-[4px] ${result < 0 ? "bg-danger" : "bg-info"}`} style={{ width: Math.max(bar * 100, bar ? .5 : 0) + "%" }} /></div>
    <dl className="m-0 grid grid-cols-2 gap-x-4 gap-y-2 min-[480px]:grid-cols-3 min-[900px]:grid-cols-5">
      <Figure label="Quantidade" value={row.units.toLocaleString("pt-BR")} note={before && change?.units ? `eram ${before.units.toLocaleString("pt-BR")}` : undefined} />
      <Figure label="Vendas líquidas" value={reais(netSales(row))} />
      <Figure label={partial ? "Custo parcial" : row.estimated ? "Custo (parte estimada)" : "Custo"} value={reais(ingredientCost(row))} />
      <Figure label={partial ? "Contribuição até" : "Contribuição bruta"} value={reais(result)} tone={result < 0 ? "text-danger" : ""} />
      <Figure label="Margem bruta" value={share === null ? "Indisponível" : percent(share)} note={change?.margin != null && Math.abs(change.margin) >= .001 ? points(change.margin) : undefined} />
    </dl>
    <details><summary className={summaryClass}>Todos os valores</summary><dl className="m-0 grid grid-cols-2 gap-x-4 gap-y-2 pb-2 min-[480px]:grid-cols-3 min-[900px]:grid-cols-5">
      <Figure label="Vendas brutas" value={reais(row.gross)} />
      <Figure label="Descontos" value={reais(row.discounts)} />
      <Figure label="Devoluções" value={reais(row.reversals)} />
      <Figure label="Custo registrado" value={reais(row.recorded)} />
      <Figure label="Custo estimado" value={reais(row.estimated)} />
      <Figure label="Embalagens, no custo" value={reais(row.packaging)} />
      <Figure label="Preço médio" value={unit ? reais(unit.price) : "—"} />
      <Figure label="Custo médio" value={unit?.cost == null ? "—" : reais(unit.cost)} note={change?.cost != null && Math.abs(change.cost) >= .001 ? (change.cost > 0 ? "+" : "−") + percent(Math.abs(change.cost)) : undefined} />
      <Figure label="Contribuição por unidade" value={unit?.contribution == null ? "—" : reais(unit.contribution)} />
      <Figure label="Contribuição antes" value={!before || before.missingUnits ? "—" : reais(grossContribution(before))} />
    </dl></details>
  </li>
}

type Props = { report: ProductReport; open?: (id: string) => void; initial?: ProductView }
function Products({ report, open, initial = "sold" }: Props) {
  const [view, setView] = useState<ProductView>(initial), [all, setAll] = useState(false), [scope, setScope] = useState<ProductScope>({}), [query, setQuery] = useState("")
  const { from, to, previous } = report, change = (part: ProductScope) => { setScope({ ...scope, ...part }); setAll(false) }
  const { products, before, lists } = useMemo(() => {
    const terms = searchTerms(query), named = (rows: ProductSales[]) => terms.length ? rows.filter(row => matchesAll([row.name], terms)) : rows
    const products = named(scopedProducts(report, scope)), before = new Map(previous ? scopedProducts(previous, scope).map(row => [row.id, row]) : [])
    return { products, before, lists: Object.fromEntries((Object.keys(viewLabels) as ProductView[]).map(key => [key, productView(products, key, before)])) as Record<ProductView, ProductSales[]> }
  }, [report, previous, scope, query])
  const figures = scopedFigures(report, scope), { unpriced, online, partial, looseCost } = figures, total = sumProducts(products), known = knownMargin(products), was = knownMargin([...before.values()].filter(row => !query.trim() || products.some(p => p.id === row.id))).margin, moved = was !== null && known.margin !== null ? known.margin - was : null
  // Fees and orders belong to whole orders, so a category or a product has none.
  const whole = !scope.category && !query.trim(), rows = lists[view], categories = [...new Set(report.products.map(row => row.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR"))
  const used = { source: sources.filter(s => report.groups.some(g => g.source === s)), type: orderTypes.filter(t => report.groups.some(g => g.type === t)) }
  // Each bar shows the figure its list is ordered by.
  const size = (row: ProductSales) => view === "best" || view === "loss" ? Math.abs(grossContribution(row)) : view === "gaps" ? row.missingUnits || row.estimatedUnits : view === "margin" || view === "low" ? Math.max(0, margin(row) ?? 0)
    : view === "falling" ? Math.abs(changeOf(row, before.get(row.id))?.margin ?? 0) : view === "dearer" ? changeOf(row, before.get(row.id))?.cost ?? 0 : row.units
  const largest = Math.max(1e-9, ...rows.map(size))
  const excluded = whole ? [
    unpriced.orders > 0 && `Sem preço por produto · ${orders(unpriced.orders)}, ${reais(unpriced.total)}`,
    online.orders > 0 && `Pagos no iFood · ${orders(online.orders)}, ${reais(online.total)}`,
    figures.free.orders > 0 && `Cortesias completas · ${orders(figures.free.orders)}, ${reais(figures.free.total)}`,
    partial > 0 && `Com pagamento incompleto · ${orders(partial)}`,
  ].filter(text => text !== false) : []
  const chosen = [scope.source && sourceLabels[scope.source], scope.type && typeLabels[scope.type], scope.category, query.trim() && `"${query.trim()}"`].filter(Boolean)
  const about = [`Período: ${dateLabel(from)} a ${dateLabel(to)}, pela data do último pagamento`, previous ? `Comparado com ${dateLabel(previous.from)} a ${dateLabel(previous.to)}` : "", chosen.length ? "Filtros: " + chosen.join(", ") : "", `Lista: ${viewLabels[view]}`,
    "Contribuição bruta: vendas líquidas menos ingredientes e embalagens. Não é lucro líquido.", "Custo estimado usa o custo de hoje. Sem custo completo, a margem fica em branco."].filter(Boolean)
  return <>
    <div className="my-4 flex flex-wrap items-center justify-between gap-2">
      <b>{dateLabel(from)} a {dateLabel(to)} · Brasília</b>
      {rows.length > 0 && <Button component="a" className="min-h-12" download={`primos-produtos-${from}-${to}.csv`}
        href={"data:text/csv;charset=utf-8," + encodeURIComponent(productCsv(rows, before, about))}>Baixar CSV</Button>}
    </div>
    {report.products.length > 0 && <details className="mb-3" open={chosen.length > 0 || undefined}><summary className={summaryClass}>Filtros{chosen.length > 0 && " · " + chosen.join(", ")}</summary><div className="grid gap-3 pb-3">
      {used.source.length > 1 && <ChoiceGroup label="Canal" compact value={scope.source ?? ""} change={value => change({ source: (value || undefined) as OrderSource | undefined })} options={[["", "Todos"], ...used.source.map(s => [s, sourceLabels[s]] as const)]} />}
      {used.type.length > 1 && <ChoiceGroup label="Tipo de pedido" value={scope.type ?? ""} change={value => change({ type: (value || undefined) as RestaurantOrder["orderType"] | undefined })} options={[["", "Todos"], ...used.type.map(t => [t, typeLabels[t]] as const)]} />}
      <div className="grid items-end gap-3 sm:grid-cols-2">{categories.length > 1 && <ChoiceGroup label="Categoria" maxButtons={6} value={scope.category ?? ""} change={value => change({ category: value || undefined })} options={[["", "Todas"], ...categories.map(c => [c, c] as const)]} />}
        <SearchField label="Buscar produto" value={query} update={value => { setQuery(value); setAll(false) }} /></div></div></details>}
    {excluded.length > 0 && <Notice severity="info">Fora desta análise{excluded.map(text => <div key={text}>{text}</div>)}</Notice>}
    {!report.products.length ? <p role="status">Sem produtos vendidos neste período.</p> : <>
      {(total.missingUnits > 0 || total.estimatedUnits > 0) && <Notice severity="warning">Custos a conferir
        {total.missingUnits > 0 && <div>Sem custo completo · {total.missingUnits} un.</div>}
        {total.estimatedUnits > 0 && <div>Estimado pelo preço atual dos ingredientes, não pelo da venda · {total.estimatedUnits} un., {reais(total.estimated)}</div>}
      </Notice>}
      <section className={managementPanel}>
        <Typography variant="h2">Contribuição bruta{total.missingUnits > 0 && " (até)"}</Typography>
        <strong className={`block text-3xl ${grossContribution(total) < 0 ? "text-danger" : ""}`}>{reais(grossContribution(total))}</strong>
        <small className="mb-3">{known.margin === null ? "Margem bruta indisponível por falta de custos." : `Margem bruta · ${percent(known.margin)}${total.missingUnits ? `, só dos produtos com custo completo (${percent(known.share)} das vendas)` : ""}`}{moved !== null && Math.abs(moved) >= .001 && ` · ${points(moved)} sobre ${dateLabel(previous!.from).slice(0, 5)} a ${dateLabel(previous!.to).slice(0, 5)}`}</small>
        {([["Vendas brutas", total.gross], ["Descontos", total.discounts], ["Devoluções", total.reversals], ["Vendas líquidas", netSales(total)],
          ["Ingredientes e embalagens, custo na data do consumo", total.recorded], ["Ingredientes e embalagens, estimado pelo preço atual", total.estimated], ...(total.packaging ? [["Embalagens, já dentro do custo", total.packaging]] as const : [])] as const)
          .map(([label, value]) => <div key={label} className={managementRow}><span>{label}</span><b>{reais(value)}</b></div>)}
        {whole && looseCost > 0 && <div className={managementRow}><span>Ingredientes de itens retirados, fora dos produtos</span><b>{reais(looseCost)}</b></div>}
        {whole && figures.processing && figures.processing.total > 0 && <div className={managementRow}><span>Taxas de pagamento, fora da contribuição</span><b>{reais(figures.processing.total)}</b></div>}
        {total.commission > 0 && <div className={managementRow}><span>Comissão do iFood, fora da contribuição</span><b>{reais(total.commission)}</b></div>}
        {total.unchargedUnits > 0 && <small className="!text-warning">{total.unchargedUnits} unidades do iFood sem comissão cadastrada</small>}
        {whole && figures.processing && figures.processing.unknown > 0 && <small className="!text-warning">{figures.processing.unknown} recebimentos sem taxa cadastrada</small>}
        <small>Não é lucro líquido: só desconta ingredientes e embalagens.{whole && ` ${orders(figures.orders)} pela data do pagamento, sem taxas de entrega.`}</small>
        <details><summary className={summaryClass}>Como é calculado</summary><ul className="m-0 grid gap-1 pb-2 pl-5"><li>Contribuição bruta = vendas líquidas − ingredientes − embalagens.</li><li>Fora da conta: taxas de pagamento, comissões, entregadores, equipe, aluguel e impostos.</li><li>O custo é o da data do consumo. Sem ele, vale o custo de hoje, marcado como estimado.</li><li>Devoluções entram na venda de origem. O custo de pedidos cancelados depois do preparo pesa no produto.</li><li>Faltando o custo de um ingrediente, a margem não aparece.</li></ul></details>
      </section>
      <section className={managementPanel + " mt-4"} aria-label="Produtos">
        <ChoiceGroup label="Produtos" value={view} change={next => { setView(next); setAll(false) }}
          options={(Object.keys(viewLabels) as ProductView[]).map(key => [key, viewLabels[key], { detail: String(lists[key].length) }] as const)} />
        {!rows.length && <p role="status">{!products.length ? "Nenhum produto com estes filtros." : emptyViews[view]}</p>}
        <ol className="m-0 list-none p-0">{(all ? rows : rows.slice(0, firstRows)).map(row => <ProductRow key={row.id} row={row} before={before.get(row.id)} bar={size(row) / largest} open={open && (() => open(row.id))} />)}</ol>
        {rows.length > firstRows && !all && <Button fullWidth onClick={() => setAll(true)}>Mostrar todos ({rows.length})</Button>}
        {report.unsold.length > 0 && whole && !scope.source && !scope.type && <details><summary className={summaryClass}>Sem vendas no período ({report.unsold.length})</summary><p className="mt-0!">{report.unsold.map(item => item.name).join(", ")}</p></details>}
      </section>
    </>}
  </>
}

/** Products of a period against the one before. `path` is the route this person may read; `open` shows one product in detail. */
export default function ProductPanel({ from, to, before, online, refresh, path = "/api/manager/products", open, initial }: { from: string; to: string; before: { from: string; to: string }; online: boolean; refresh: number; path?: string } & Omit<Props, "report">) {
  const { data, current, failed, problem } = useReport<ProductReport>(path + "?" + new URLSearchParams({ from, to, compareFrom: before.from, compareTo: before.to }), online, refresh)
  if (failed) return <Notice severity="error">{problem || "Falha ao consultar."} Toque em Atualizar para tentar novamente.</Notice>
  return <>
    {!current && <Loading row={!!data}>Calculando produtos…</Loading>}
    {data && <div className={current ? "" : "opacity-60"} aria-busy={!current}><Products report={data} open={open} initial={initial} /></div>}
  </>
}
