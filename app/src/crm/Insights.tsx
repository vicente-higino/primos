import { useState, type PointerEvent } from "react"
import { useHistoryState } from "../navigation"
import Checkbox from "@mui/material/Checkbox"
import { dateLabel } from "../finance"
import { DataTable, Loaded, Panel, percent, periodOf, previousOf, reais, shortDate, type Period } from "../financial/parts"
import { addDays } from "../payments"
import { checkLabel, summaryClass } from "../styles"
import { ChoiceGroup, Empty } from "../ui"
import { query, useCrm, useData } from "./context"
import { Figure, figures, PeriodPicker, plural } from "./customerParts"
import type { Cohort, Insights as Report, Totals } from "./reports"
import { Attention, Moments } from "./Moments"
import Rfm from "./Rfm"
import SecondPurchase from "./SecondPurchase"
import CustomerValue from "./CustomerValue"

const few = "Poucos dados"
const count = (n: number) => n.toLocaleString("pt-BR")
const share = (v: number | null) => v === null ? few : percent(v)
const amount = (v: number | null) => v === null ? few : reais(v)

function Metrics({ t, before, period }: { t: Totals; before: Totals | null; period: Period }) {
  const { open, lists } = useCrm(), ending = period.to === lists.today, came = (kind: "new" | "back") => () => open("people", { came: kind, from: period.from, to: period.to })
  const figure = <K extends keyof Totals>(label: string, key: K, show: (value: Totals[K]) => string, go?: () => void) =>
    <Figure open={go} label={label} value={show(t[key])} detail={before && before[key] !== null && "Antes " + show(before[key])} />
  return <div className="grid gap-4"><div className={figures}>
    <Figure label="Clientes cadastrados" value={count(t.identified)} />
    {figure("Novos", "newCustomers", count, came("new"))}{figure("Voltaram", "returning", count, came("back"))}{figure("Recuperados", "recovered", count, period.choice === "thirty" ? () => open("people", { group: "recovered" }) : undefined)}
    <Figure label="Ativos no fim do período" value={count(t.active)} /><Figure label="Inativos no fim do período" value={count(t.inactive)} open={ending ? () => open("people", { group: "inactive" }) : undefined} />
    {figure("Pedidos", "orders", count)}{figure("Vendas a clientes", "netCents", reais)}{figure("Ticket médio", "ticketCents", amount)}
    {figure("Pedidos por cliente", "frequency", v => v === null ? few : v.toLocaleString("pt-BR", { maximumFractionDigits: 1 }))}
    {figure("Intervalo médio, em dias", "daysBetween", v => v === null ? few : count(v))}{figure("Intervalo mais comum, em dias", "medianDays", v => v === null ? few : count(v))}{figure("Gasto por cliente em 30 dias", "monthlyCents", amount)}{figure("Retenção", "retention", share)}{figure("Compraram mais de uma vez", "repeatRate", share)}
    {figure("Novos que já voltaram", "backAgain", count)}{figure("Vendas dos 10% que mais gastam", "topShare", share)}{figure("Participaram da fidelidade", "participation", share)}
  </div>
  <DataTable label="Vendas por tipo de cliente" columns={[{ title: "Vendas" }, { title: "Valor", end: true }]} rows={[
    { key: "new", cells: ["Novos clientes", reais(t.newCents)] }, { key: "back", cells: ["Clientes que voltaram", reais(t.returningCents)] },
    { key: "none", cells: [`Sem cliente identificado · ${plural(t.anonymousOrders, "pedido", "pedidos")}`, reais(t.anonymousCents)] }]} /></div>
}

// Checked for colour blindness and contrast on white.
const series = [{ key: "newCustomers", label: "Novos", color: "#1476d1" }, { key: "returning", label: "Voltaram", color: "#bb351d" }] as const
/** A bar standing on `base`, with only its top corners rounded. */
function bar(left: number, base: number, width: number, height: number) {
  const r = Math.min(4, width / 2, height)
  return `M${left} ${base}v${-(height - r)}q0 ${-r} ${r} ${-r}h${width - 2 * r}q${r} 0 ${r} ${r}v${height - r}z`
}
/** Buyers of each day, week or month, side by side. The table under it has the same numbers. */
function Buyers({ rows }: { rows: Report["series"] }) {
  const [at, setAt] = useState<number>()
  if (rows.length < 2) return <Empty>{few}.</Empty>
  const width = 960, height = 220, bottom = 24, top = 18, base = height - bottom
  const high = Math.max(1, ...rows.flatMap(r => [r.newCustomers, r.returning])), slot = width / rows.length, thick = Math.min(24, Math.max(2, slot / 2 - 4)), step = Math.ceil(rows.length / 8)
  const chosen = at === undefined ? undefined : rows[at]
  const move = (e: PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    setAt(Math.max(0, Math.min(rows.length - 1, Math.floor((e.clientX - box.left) / box.width * rows.length))))
  }
  return <figure className="m-0">
    <figcaption className="flex flex-wrap gap-x-5 gap-y-1">
      {series.map(s => <span key={s.key}><span aria-hidden className="mr-2 inline-block h-3 w-3 rounded-sm" style={{ background: s.color }} />{s.label}</span>)}
      <span role="status" className="min-h-6">{chosen && <b>{dateLabel(chosen.day)} · {chosen.newCustomers} novos · {chosen.returning} voltaram · {reais(chosen.netCents)}</b>}</span>
    </figcaption>
    <svg viewBox={`0 0 ${width} ${height}`} className="block h-auto w-full touch-pan-y" role="img" aria-label={`Clientes novos e que voltaram, de ${dateLabel(rows[0].day)} a ${dateLabel(rows.at(-1)!.day)}`} onPointerMove={move} onPointerDown={move} onPointerLeave={() => setAt(undefined)}>
      {at !== undefined && <rect x={at * slot} y={top} width={slot} height={base - top} fill="var(--color-chip)" />}
      <line x1="0" x2={width} y1={top} y2={top} stroke="var(--color-rule)" /><text x="0" y={top - 5} fontSize="13" fill="var(--color-muted)">{high}</text>
      {rows.map((r, i) => {
        const middle = i * slot + slot / 2
        return <g key={r.day}>
          {series.map((s, k) => r[s.key] > 0 && <path key={s.key} fill={s.color} d={bar(k ? middle + 1 : middle - 1 - thick, base, thick, Math.max(2, (base - top) * r[s.key] / high))} />)}
          {i % step === 0 && <text x={middle} y={height - 6} textAnchor="middle" fontSize="13" fill="var(--color-muted)">{shortDate(r.day)}</text>}
        </g>
      })}
      <line x1="0" x2={width} y1={base} y2={base} stroke="var(--color-muted)" />
    </svg>
    <details><summary className={summaryClass}>Ver em tabela</summary><DataTable label="Clientes por período" columns={[{ title: "Início" }, { title: "Novos", end: true }, { title: "Voltaram", end: true }, { title: "Vendas", end: true }]} rows={rows.map(r => ({ key: r.day, cells: [dateLabel(r.day), r.newCustomers, r.returning, reais(r.netCents)] }))} /></details>
  </figure>
}

const cohortTable = "[&_td]:whitespace-nowrap [&_th]:whitespace-nowrap border-collapse tabular-nums [&_td]:border-0 [&_td]:border-t [&_td]:border-solid [&_td]:border-rule [&_td]:px-3 [&_td]:py-2.5 [&_th]:px-3 [&_th]:py-2 [&_th]:text-left [&_th]:text-[.9rem]"
function Cohorts({ rows }: { rows: Cohort[] }) {
  if (!rows.length) return <Empty>{few}.</Empty>
  const steps = Array.from({ length: Math.max(0, ...rows.map(r => r.months.length)) }, (_, i) => i)
  const cell = (value: number | null | undefined, i: number) => value === undefined ? <td key={i} /> : value === null ? <td key={i} className="text-muted">em andamento</td>
    : <td key={i} style={{ background: `rgb(20 118 209 / ${Math.min(.4, value * .6)})` }}>{percent(value, 0)}</td>
  return <div role="region" aria-label="Retorno por mês da primeira compra" tabIndex={0} className="max-w-full overflow-x-auto"><table className={cohortTable}>
    <thead><tr><th scope="col">Primeira compra</th><th scope="col">Clientes</th>{steps.map(i => <th key={i} scope="col">{i + 1}º mês</th>)}</tr></thead>
    <tbody>{rows.map(r => <tr key={r.month}><th scope="row">{r.month.split("-").reverse().join("/")}</th><td>{r.customers}</td>{steps.map(i => cell(r.months[i], i))}</tr>)}</tbody>
  </table></div>
}

/** Month against month. Longer or chosen stretches against as many days just before them. */
function earlier(period: Period) {
  if (period.choice === "month" || period.choice === "last") return previousOf(period)
  const days = Math.round((Date.parse(period.to) - Date.parse(period.from)) / 86_400_000) + 1
  return { from: addDays(period.from, -days), to: addDays(period.from, -1) }
}
function PeriodReport() {
  const { lists } = useCrm(), [period, setPeriod] = useState<Period>(() => periodOf("thirty", lists.today)), [compare, setCompare] = useState(true), before = earlier(period)
  const { data, failed, problem, current } = useData<Report>("insights?" + query({ from: period.from, to: period.to, ...(compare ? { compareFrom: before.from, compareTo: before.to } : {}) }))
  return <div className="grid gap-4">
    <Panel><PeriodPicker value={period} change={setPeriod} />
      <label className={checkLabel + " mt-3"}><Checkbox color="success" checked={compare} onChange={e => setCompare(e.target.checked)} />Comparar com {dateLabel(before.from)} a {dateLabel(before.to)}</label></Panel>
    <Loaded what="relatório" data={data} failed={failed} problem={problem}>{r => <div className={`grid gap-4 ${current ? "" : "opacity-60"}`} aria-busy={!current}>
      <Panel title={`Clientes · ${dateLabel(r.from)} a ${dateLabel(r.to)}`}><Metrics t={r.current} before={r.previous} period={{ ...period, from: r.from, to: r.to }} /></Panel>
      <Attention />
      <Panel title="Novos e que voltaram"><Buyers key={r.from + r.to} rows={r.series} /></Panel>
      <Panel title="Retorno por mês da primeira compra"><Cohorts rows={r.cohorts} /></Panel>
      <div className="grid items-start gap-4 min-[761px]:grid-cols-2">
        <Panel title="Como os novos conheceram">{r.origins.length ? <DataTable label="Origens" columns={[{ title: "Origem" }, { title: "Clientes", end: true }]} rows={r.origins.map(o => ({ key: o.name, cells: [o.name, o.count] }))} /> : <Empty>Nenhum cliente novo.</Empty>}</Panel>
        <Panel title="Vendas por segmento">{r.segments.length ? <DataTable label="Vendas por segmento" columns={[{ title: "Segmento" }, { title: "Clientes", end: true }, { title: "Vendas", end: true }]} rows={r.segments.map(s => ({ key: s.id, cells: [s.name, s.customers, reais(s.netCents)] }))} /> : <Empty>Nenhum segmento.</Empty>}</Panel>
      </div>
      <Panel title="Fidelidade e valor"><div className={figures}>
        <Figure label="Inscritos" value={count(r.loyalty.enrolled)} />
        <Figure label="Pontos dados" value={count(r.loyalty.points)} detail={"Usados " + count(r.loyalty.pointsUsed)} />
        <Figure label="Recompensas usadas" value={count(r.loyalty.rewards)} />
        <Figure label="Cashback dado" value={reais(r.loyalty.cashbackEarned)} detail={`Usado ${reais(r.loyalty.cashbackUsed)} · em aberto ${reais(r.loyalty.cashbackOpen)}`} />
        <Figure label="Gasto médio no primeiro ano" value={r.yearValue ? reais(r.yearValue.cents) : few} detail={r.yearValue && plural(r.yearValue.customers, "cliente", "clientes")} />
      </div></Panel>
    </div>}</Loaded>
  </div>
}

const views = { period: "Período", second: "Segunda compra", groups: "Momentos", rfm: "Grupos de clientes (RFM)", value: "Valor" } as const
type View = keyof typeof views
export default function Insights() {
  const { focus } = useCrm(), asked = Object.keys(views).find((v): v is View => v === focus.view)
  const [view, setView] = useHistoryState<View>("indicadores", asked ?? "period", (v): v is View => typeof v === "string" && Object.hasOwn(views, v))
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
    <ChoiceGroup label="Ver" value={view} change={setView} options={Object.entries(views) as [View, string][]} />
    {view === "rfm" ? <Rfm /> : view === "second" ? <SecondPurchase /> : view === "groups" ? <Moments /> : view === "value" ? <CustomerValue /> : <PeriodReport />}
  </div>
}
