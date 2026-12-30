import { useState } from "react"
import { DataTable, Loaded, More, Panel, percent, periodOf, reais, type Period } from "../financial/parts"
import { Notice } from "../Shell"
import { Empty, FilterButton, FilterGroup } from "../ui"
import { query, useCrm, useData } from "./context"
import { dayOrNone, PeriodPicker, plural } from "./customerParts"
import type { FrequencyBand, SpendingBand, ValueBand, ValueReport } from "./value"

/** What each customer left in the period, by how much and how often. Never a forecast. */
export default function CustomerValue() {
  const { access, lists, open } = useCrm(), [period, setPeriod] = useState<Period>(() => periodOf("year", lists.today)), [band, setBand] = useState<ValueBand>(), [offset, setOffset] = useState(0), money = access["finance.results"]
  const { data, failed, problem, current } = useData<ValueReport>("value?" + query({ from: period.from, to: period.to, band, offset }))
  const choose = (next?: ValueBand) => { setBand(next); setOffset(0) }
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
    <Panel><PeriodPicker value={period} change={next => { setPeriod(next); choose() }} /></Panel>
    <Loaded what="valores" data={data} failed={failed} problem={problem}>{r => {
      const { often, spentCents } = r.limits, frequency: Record<FrequencyBand, string> = { often: `${often} compras ou mais`, some: often > 3 ? `2 a ${often - 1} compras` : "2 compras", once: "1 compra" }, spending: Record<SpendingBand, string> = { high: reais(spentCents) + " ou mais", middle: `${reais(Math.ceil(spentCents / 2))} a ${reais(spentCents - 1)}`, low: "menos de " + reais(Math.ceil(spentCents / 2)) }
      const name = (b: ValueBand) => { const [f, s] = b.split("-") as [FrequencyBand, SpendingBand]; return `${frequency[f]} · ${spending[s]}` }, left = (cents: number | null) => cents === null ? "Custo incompleto" : reais(cents)
      if (!r.total.customers) return <Panel><Empty>Nenhuma compra de cliente identificado neste período.</Empty></Panel>
      return <div className={`grid grid-cols-[minmax(0,1fr)] gap-4 ${current ? "" : "opacity-60"}`} aria-busy={!current}>
        <Panel title="Quanto compram e quanto gastam"><DataTable label="Grupos por compras e gasto" columns={[{ title: "Grupo" }, { title: "Clientes", end: true }, { title: "Vendas", end: true }, { title: "Parte das vendas", end: true }, { title: "Ticket médio", end: true }, ...(money ? [{ title: "Contribuição", end: true }] : [])]}
          rows={r.bands.map(b => ({ key: b.band, cells: [name(b.band), b.customers, reais(b.netCents), percent(r.total.netCents ? b.netCents / r.total.netCents : null), reais(Math.round(b.netCents / b.orders)), ...(money ? [left(b.contributionCents)] : [])] }))} />
          {money && r.total.incomplete > 0 && <Notice severity="warning">{plural(r.total.incomplete, "pedido ficou", "pedidos ficaram")} fora da contribuição por falta de custo ou de taxa.</Notice>}</Panel>
        {r.rows && <Panel title="Clientes"><FilterGroup label="Mostrar grupo" className="mb-4"><FilterButton pressed={!band} onClick={() => choose()}>Todos</FilterButton>{r.bands.map(b => <FilterButton key={b.band} pressed={band === b.band} count={b.customers} onClick={() => choose(b.band)}>{name(b.band)}</FilterButton>)}</FilterGroup>
          <DataTable label="Clientes por valor" open={id => open("people", { customer: Number(id) })} columns={[{ title: "Cliente" }, { title: "Gastou", end: true }, { title: "Compras", end: true }, { title: "Ticket médio", end: true }, ...(money ? [{ title: "Contribuição", end: true }] : []), { title: "Descontos", end: true }, { title: "Intervalo", end: true }, { title: "R$ em 30 · 90 · 365 dias", end: true }, { title: "Cliente desde", end: true }]}
            rows={r.rows.map(c => ({ key: c.id, cells: [c.name, reais(c.netCents), c.orders, reais(Math.round(c.netCents / c.orders)), ...(money ? [left(c.contributionCents)] : []), reais(c.discountCents), c.daysBetween === null ? "—" : plural(c.daysBetween, "dia", "dias"), [c.last30, c.last90, c.last365].map(v => Math.round(v / 100).toLocaleString("pt-BR")).join(" · "), dayOrNone(c.firstOn)] }))} />
          <More offset={offset} more={r.more} step={50} change={setOffset} /></Panel>}
      </div>
    }}</Loaded>
  </div>
}
