import { useState } from "react"
import Button from "@mui/material/Button"
import { dateLabel } from "../finance"
import { quantityText } from "../forecast"
import { Notice } from "../Shell"
import { roundedUnit, type Unit } from "../stock"
import { summaryClass } from "../styles"
import { Empty, FilterButton, FilterGroup } from "../ui"
import { query, useData, useFinance } from "./context"
import { DataTable, Line, Loaded, percent, previousOf, reais, shortDate, type Period } from "./parts"
import type { PriceChange, PriceReport } from "./profitability"
import type { LossReport } from "./reports"

const share = (value: number | null) => value === null ? "Primeira compra" : (value > 0 ? "+" : "") + percent(value)
const impact = (cents: number) => (cents > 0 ? "+" : "") + reais(cents)

function Ingredient({ row, start, window }: { row: PriceChange; start: boolean; window: PriceReport["window"] }) {
  const { open, access } = useFinance(), [all, setAll] = useState(false), up = (row.change ?? 0) > 0, price = (cents: number) => roundedUnit(cents / 100, row.unit), products = all ? row.products : row.products.slice(0, 5), sees = access["finance.results"]
  return <li className="border-0 border-t border-solid border-rule"><details open={start}><summary className="flex min-h-14 cursor-pointer flex-wrap items-center justify-between gap-x-6 gap-y-1 px-1 py-3 before:mr-1 before:content-['+'] [details[open]>&]:before:content-['−']">
    <b className="min-w-0 flex-[1_1_180px]">{row.name}</b><span className="text-muted">{row.previous && `${price(row.previous.price)} → `}{price(row.latest.price)}</span><b className={row.change === null || Math.abs(row.change) < .0005 ? "font-normal text-muted" : up ? "text-danger" : "text-ok"}>{share(row.change)}</b>{row.monthly !== 0 && <b>{impact(row.monthly)}/mês</b>}</summary>
    <div className="grid gap-x-8 pb-4 pl-4 min-[761px]:grid-cols-2"><div>
      {row.previous && <Line label={`${row.made ? "Lote anterior" : "Preço anterior"} · ${dateLabel(row.previous.on)}${row.previous.supplier && ` · ${row.previous.supplier}`}`} value={price(row.previous.price)} />}
      <Line label={`${row.made ? "Último lote" : "Último preço"} · ${dateLabel(row.latest.on)}${row.latest.supplier && ` · ${row.latest.supplier}`}`} value={price(row.latest.price)} />
      <Line label="Custo médio do estoque hoje" value={row.average === null ? "Sem custo" : price(row.average)} />
      {row.history.length > 2 && <small className="block text-muted">{[...row.history].reverse().map(p => `${shortDate(p.on)} ${price(p.price)}`).join(" → ")}</small>}</div>
      <div>{row.made ? <p className="mt-3!">Feito aqui. O aumento já aparece nos ingredientes que ele usa.</p> : <><Line label="Produtos afetados" value={row.products.length} />
        {products.map(p => <div key={p.id} className="border-0 border-t border-solid border-rule">{sees ? <Button variant="text" className="min-h-12 w-full justify-between gap-3 px-1 text-left" onClick={() => open("margins", { product: p.id })}><Affected p={p} moved={row.change !== null} /></Button> : <span className="flex min-h-12 items-center justify-between gap-3 px-1"><Affected p={p} moved={row.change !== null} /></span>}</div>)}
        {row.products.length > 5 && !all && <Button className="mt-1" onClick={() => setAll(true)}>Mostrar todos ({row.products.length})</Button>}
        {row.change !== null && <Line label={`Impacto estimado por mês · vendas de ${shortDate(window.from)} a ${shortDate(window.to)}`} value={impact(row.monthly)} strong />}</>}</div></div></details></li>
}
const Affected = ({ p, moved }: { p: PriceChange["products"][number]; moved: boolean }) => <><span className="min-w-0">{p.name}</span>{moved && <span className="shrink-0 text-right font-normal"><span className="block">{p.perUnit === null ? "só em opções" : impact(p.perUnit) + " por unidade"}</span>{p.monthly !== 0 && <span className="block text-[.9rem] text-muted">{impact(p.monthly)}/mês</span>}</span>}</>

/** What suppliers charged against the last price before the period, and what that does to the products. */
export function PurchasePrices({ period }: { period: Period }) {
  const { focus } = useFinance(), { data, failed, problem, current } = useData<PriceReport>("purchase-prices?" + query({ from: period.from, to: period.to })), [view, setView] = useState<"up" | "down" | "all" | "made">(focus.ingredient ? "all" : "up")
  return <Loaded what="preços" data={data} failed={failed} problem={problem}>{r => { const lists = { up: r.ingredients.filter(i => i.relevant && i.change! > 0), down: r.ingredients.filter(i => i.relevant && i.change! < 0), all: r.ingredients.filter(i => !i.made), made: r.ingredients.filter(i => i.made) }, rows = lists[view], names = { up: "Aumentos", down: "Quedas", all: "Todas as compras", made: "Feitos aqui" } as const
    return <div className={current ? "" : "opacity-60"}><FilterGroup label="Preços de compra" className="mb-3">{(Object.keys(names) as (keyof typeof names)[]).filter(k => k !== "made" || lists.made.length).map(k => <FilterButton key={k} pressed={view === k} count={lists[k].length} onClick={() => setView(k)}>{names[k]}</FilterButton>)}</FilterGroup>
      {r.monthly !== 0 && <Line label="Impacto estimado de todas as mudanças, por mês" value={impact(r.monthly)} strong tone={r.monthly > 0 ? "text-danger" : "text-ok"} />}
      {rows.length ? <ul className="m-0 list-none p-0">{rows.map(row => <Ingredient key={row.id} row={row} window={r.window} start={focus.ingredient === String(row.id)} />)}</ul> : <Empty>{view === "up" ? `Nenhum aumento de ${r.threshold}% ou mais nas compras do período.` : view === "down" ? `Nenhuma queda de ${r.threshold}% ou mais nas compras do período.` : "Nenhuma compra recebida no período."}</Empty>}
      <details className="mt-3"><summary className={summaryClass}>Como é calculado</summary><ul className="m-0 grid gap-1 pb-2 pl-5"><li>Preço anterior: a última compra antes do período ou, sem ela, a primeira dentro dele. Uma primeira compra não é aumento.</li><li>O preço inclui frete e desconto do pedido de compra. Compras devolvidas por inteiro ficam de fora.</li><li>O custo médio do estoque mistura várias compras, então muda mais devagar que o preço.</li><li>Impacto: a diferença de preço vezes o que os pedidos aceitos de {dateLabel(r.window.from)} a {dateLabel(r.window.to)} usaram. Supõe as mesmas vendas e receitas.</li><li>Massas e molhos feitos aqui são abertos nos ingredientes comprados, para nada contar duas vezes.</li><li>O limite de {r.threshold}% muda em Configurações.</li></ul></details></div> }}</Loaded>
}

/** What was recorded as lost, and apart from it what counts and corrections did not explain. */
export function Losses({ period }: { period: Period }) {
  const { leave } = useFinance(), [all, setAll] = useState(false), before = previousOf(period), { data, failed, problem, current } = useData<LossReport>("losses?" + query({ from: period.from, to: period.to, compareFrom: before.from, compareTo: before.to })), then = (now: number, old: number) => now === old ? "Igual" : `${now > old ? "+" : ""}${reais(now - old)}`
  return <Loaded what="perdas" data={data} failed={failed} problem={problem}>{r => <div className={current ? "" : "opacity-60"}>
    <div className="grid gap-x-8 min-[761px]:grid-cols-2"><div><Line label={`Perdas registradas (${r.total.count})`} value={reais(r.total.cents)} strong tone={r.total.cents > 0 ? "text-danger" : ""} /><Line label={`Período anterior · ${shortDate(r.before.from)} a ${shortDate(r.before.to)}`} value={reais(r.total.previous)} />{r.consumed > 0 && <Line label="Em relação ao que os pedidos consumiram" value={percent(r.total.cents / r.consumed)} />}</div>
      <div><Line label="Faltou em contagens e ajustes" value={reais(r.missing)} /><Line label="Sobrou em contagens e ajustes" value={reais(r.found)} /></div></div>
    {r.uncosted > 0 && <Notice severity="warning">{r.uncosted} {r.uncosted === 1 ? "perda de ingrediente" : "perdas de ingredientes"} sem custo cadastrado. O total real é maior.</Notice>}
    {r.total.count > 0 || r.total.previous > 0 ? <>
      <h3>Por ingrediente</h3><DataTable label="Perdas por ingrediente" columns={[{ title: "Ingrediente" }, { title: "Quantidade", end: true }, { title: "Valor", end: true }, { title: "Antes", end: true }, { title: "Diferença", end: true }]} rows={(all ? r.ingredients : r.ingredients.filter(i => i.count).slice(0, 8)).map(i => ({ key: i.key, cells: [i.name, quantityText(i.quantity, i.unit as Unit), <b key="v">{reais(i.cents)}</b>, reais(i.previous), then(i.cents, i.previous)] }))} />
      {!all && r.ingredients.length > Math.min(8, r.ingredients.filter(i => i.count).length) && <Button className="mt-2" onClick={() => setAll(true)}>Mostrar todos, com os do período anterior ({r.ingredients.length})</Button>}
      <div className="grid gap-x-8 min-[761px]:grid-cols-2"><div><h3>Por motivo</h3>{r.reasons.filter(s => s.count).map(s => <Line key={s.key} label={`${s.name} (${s.count})`} value={reais(s.cents)} />)}</div><div><h3>Por estação que registrou</h3>{r.screens.filter(s => s.count).map(s => <Line key={s.key} label={`${s.name} (${s.count})`} value={reais(s.cents)} />)}</div></div>
      {r.largest.length > 0 && <><h3>Maiores perdas</h3>{r.largest.slice(0, 5).map(l => <Line key={l.id} label={`${shortDate(l.on)} · ${l.name}, ${quantityText(l.quantity, l.unit as Unit)}${l.reason && ` · ${l.reason}`}`} value={reais(l.cents)} />)}</>}</> : <Empty>Nenhuma perda registrada.</Empty>}
    {r.differences.length > 0 && <details><summary className={summaryClass}>Contagens e ajustes ({r.differences.length})</summary><DataTable label="Contagens e ajustes" columns={[{ title: "Ingrediente" }, { title: "Quantidade", end: true }, { title: "Valor", end: true }, { title: "Situação" }]} rows={r.differences.map(i => ({ key: i.key, cells: [i.name, quantityText(Math.abs(i.quantity), i.unit as Unit), reais(Math.abs(i.cents)), i.quantity > 0 ? "Faltou" : i.quantity < 0 ? "Sobrou" : "Compensado"] }))} /></details>}
    <Button className="mt-3" onClick={() => leave("stock")}>Abrir Estoque</Button>
    <details><summary className={summaryClass}>Como é calculado</summary><ul className="m-0 grid gap-1 pb-2 pl-5"><li>Pelo custo médio do ingrediente na hora do registro, como no CMV.</li><li>Contagens e ajustes ficam separados: ninguém disse que foram perda.</li><li>Consumo de pedidos e uso em preparos não entram.</li><li>A perda é do ingrediente. O Primos não registra em qual produto ela aconteceu.</li><li>A estação é a que a tela da cozinha mostra hoje.</li></ul></details></div>}</Loaded>
}
