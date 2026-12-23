import { useState } from "react"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { grossContribution, ingredientCost, lowMargin, margin, netSales, productCsv, productView, sumProducts, verdict,
  type ProductReport, type ProductSales, type ProductView } from "./analysis"
import { dateLabel } from "./finance"
import { Notice } from "./Shell"
import { managementPanel, managementRow } from "./styles"
import { money } from "./ticketLabels"
import { ChoiceGroup, Loading } from "./ui"
import { useReport } from "./useReport"

const reais = (cents: number) => money(cents / 100)
const percent = (value: number) => value.toLocaleString("pt-BR", { style: "percent", maximumFractionDigits: 1 })
const orders = (count: number) => count === 1 ? "1 pedido" : count + " pedidos"
const firstRows = 10

const viewLabels: Record<ProductView, string> = { sold: "Mais vendidos", best: "Maior contribuição", low: "Margem baixa ou prejuízo", gaps: "Custo a conferir" }
const emptyViews: Record<ProductView, string> = {
  sold: "Nenhum produto vendido.", best: "Nenhum produto com custo completo e contribuição positiva.",
  low: "Nenhum produto com margem baixa ou prejuízo.", gaps: "Todos os custos vieram do estoque na data do consumo.",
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

function Figure({ label, value, tone = "" }: { label: string; value: string; tone?: string }) {
  return <div><dt className="text-[.9rem] text-muted">{label}</dt><dd className={`m-0 font-semibold tabular-nums ${tone}`}>{value}</dd></div>
}

function ProductRow({ row, bar }: { row: ProductSales; bar: number }) {
  const share = margin(row)
  const result = grossContribution(row)
  const partial = row.missingUnits > 0
  return <li className="grid gap-2 border-0 border-solid border-rule py-4 [&+&]:border-t">
    <h3 className="m-0">{row.name}</h3>
    <Status row={row} />
    <div aria-hidden="true" className="h-2.5"><div className={`h-full rounded-r-[4px] ${result < 0 ? "bg-danger" : "bg-info"}`} style={{ width: Math.max(bar * 100, bar ? .5 : 0) + "%" }} /></div>
    <dl className="m-0 grid grid-cols-2 gap-x-4 gap-y-2 min-[480px]:grid-cols-4">
      <Figure label="Quantidade" value={row.units.toLocaleString("pt-BR")} />
      <Figure label="Vendas brutas" value={reais(row.gross)} />
      <Figure label="Descontos" value={reais(row.discounts)} />
      <Figure label="Devoluções" value={reais(row.reversals)} />
      <Figure label="Vendas líquidas" value={reais(netSales(row))} />
      <Figure label={partial ? "Custo parcial" : row.estimated ? "Custo (parte estimada)" : "Custo"} value={reais(ingredientCost(row))} />
      <Figure label={partial ? "Contribuição até" : "Contribuição bruta"} value={reais(result)} tone={result < 0 ? "text-danger" : ""} />
      <Figure label="Margem bruta" value={share === null ? "Indisponível" : percent(share)} />
    </dl>
  </li>
}

function Products({ report }: { report: ProductReport }) {
  const [view, setView] = useState<ProductView>("sold")
  const [all, setAll] = useState(false)
  const { products, from, to, unpriced, online, partial, looseCost } = report
  const total = sumProducts(products)
  const share = margin(total)
  const lists = { sold: productView(products, "sold"), best: productView(products, "best"), low: productView(products, "low"), gaps: productView(products, "gaps") }
  const rows = lists[view]
  // Each bar shows the figure its list is ordered by.
  const size = (row: ProductSales) => view === "best" ? grossContribution(row) : view === "low" ? Math.abs(grossContribution(row)) : view === "gaps" ? row.missingUnits || row.estimatedUnits : row.units
  const largest = Math.max(1, ...rows.map(size))
  const excluded = [
    unpriced.orders > 0 && `Sem preço por produto · ${orders(unpriced.orders)}, ${reais(unpriced.total)}`,
    online.orders > 0 && `Pagos no iFood · ${orders(online.orders)}, ${reais(online.total)}`,
    report.free.orders > 0 && `Cortesias completas · ${orders(report.free.orders)}, ${reais(report.free.total)}`,
    partial > 0 && `Com pagamento incompleto · ${orders(partial)}`,
  ].filter(text => text !== false)
  return <>
    <div className="my-4 flex flex-wrap items-center justify-between gap-2">
      <b>{dateLabel(from)} a {dateLabel(to)} · Brasília</b>
      {products.length > 0 && <Button component="a" className="min-h-12" download={`primos-produtos-${from}-${to}.csv`}
        href={"data:text/csv;charset=utf-8," + encodeURIComponent(productCsv(products))}>Baixar CSV</Button>}
    </div>
    {excluded.length > 0 && <Notice severity="info">Fora desta análise{excluded.map(text => <div key={text}>{text}</div>)}</Notice>}
    {!products.length ? <p role="status">Sem produtos vendidos neste período.</p> : <>
      {(total.missingUnits > 0 || total.estimatedUnits > 0) && <Notice severity="warning">Custos a conferir
        {total.missingUnits > 0 && <div>Sem custo completo · {total.missingUnits} un.</div>}
        {total.estimatedUnits > 0 && <div>Estimado pelo preço atual dos ingredientes, não pelo da venda · {total.estimatedUnits} un., {reais(total.estimated)}</div>}
      </Notice>}
      <section className={managementPanel}>
        <Typography variant="h2">Contribuição bruta{total.missingUnits > 0 && " (até)"}</Typography>
        <strong className={`block text-3xl ${grossContribution(total) < 0 ? "text-danger" : ""}`}>{reais(grossContribution(total))}</strong>
        <small className="mb-3">{share === null ? "Margem bruta indisponível por falta de custos." : "Margem bruta · " + percent(share)}</small>
        {([["Vendas brutas", total.gross], ["Descontos", total.discounts], ["Devoluções", total.reversals], ["Vendas líquidas", netSales(total)],
          ["Ingredientes, custo na data do consumo", total.recorded], ["Ingredientes, estimado pelo preço atual", total.estimated]] as const)
          .map(([label, value]) => <div key={label} className={managementRow}><span>{label}</span><b>{reais(value)}</b></div>)}
        {looseCost > 0 && <div className={managementRow}><span>Ingredientes de itens retirados, fora dos produtos</span><b>{reais(looseCost)}</b></div>}
        {report.processing && report.processing.total > 0 && <div className={managementRow}><span>Taxas de pagamento, fora da contribuição</span><b>{reais(report.processing.total)}</b></div>}
        {report.processing && report.processing.unknown > 0 && <small className="!text-warning">{report.processing.unknown} recebimentos sem taxa cadastrada</small>}
        <small>Não é lucro líquido: só desconta ingredientes. {orders(report.orders)} pela data do pagamento, sem taxas de entrega. Devoluções entram na venda de origem.</small>
      </section>
      <section className={managementPanel + " mt-4"} aria-label="Produtos">
        <ChoiceGroup label="Produtos" value={view} change={next => { setView(next); setAll(false) }}
          options={(Object.keys(viewLabels) as ProductView[]).map(key => [key, viewLabels[key], { detail: String(lists[key].length) }] as const)} />
        {!rows.length && <p role="status">{emptyViews[view]}</p>}
        <ol className="m-0 list-none p-0">{(all ? rows : rows.slice(0, firstRows)).map(row => <ProductRow key={row.id} row={row} bar={size(row) / largest} />)}</ol>
        {rows.length > firstRows && !all && <Button fullWidth onClick={() => setAll(true)}>Mostrar todos ({rows.length})</Button>}
      </section>
    </>}
  </>
}

export default function ProductPanel({ from, to, online, refresh }: { from: string; to: string; online: boolean; refresh: number }) {
  const { data, current, failed, problem } = useReport<ProductReport>("/api/manager/products?" + new URLSearchParams({ from, to }), online, refresh)
  if (failed) return <Notice severity="error">{problem || "Falha ao consultar."} Toque em Atualizar painel para tentar novamente.</Notice>
  return <>
    {!current && <Loading row={!!data}>Calculando produtos…</Loading>}
    {data && <div className={current ? "" : "opacity-60"} aria-busy={!current}><Products report={data} /></div>}
  </>
}
