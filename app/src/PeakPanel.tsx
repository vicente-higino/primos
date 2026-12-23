import { useState, type ReactNode } from "react"
import Typography from "@mui/material/Typography"
import { activeHours, averageTicket, dayCount, orderTypes, ordersIn, previousPeriod, salesAt, slotSales, sources, weekdayCount,
  type PeakPeriod, type PeakReport } from "./analysis"
import { dateLabel, validPeriod } from "./finance"
import { Notice } from "./Shell"
import { managementPanel } from "./styles"
import { money, sourceLabels, typeLabels } from "./ticketLabels"
import { ChoiceGroup, Field, Loading } from "./ui"
import { useReport } from "./useReport"

const weekdays = ["Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado", "Domingo"]
const hourLabel = (hour: number) => String(hour).padStart(2, "0") + "h"
const reais = (cents: number | null) => cents === null ? "—" : money(cents / 100)
const count = (value: number) => value.toLocaleString("pt-BR", { maximumFractionDigits: 1 })
const change = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 0, signDisplay: "exceptZero" })
const difference = (now: number | null, before: number | null) => now === null || !before ? "—" : change.format(now / before - 1)
const periodLabel = (period: { from: string; to: string }) => period.from === period.to ? dateLabel(period.from) : `${dateLabel(period.from)} a ${dateLabel(period.to)}`

const table = "w-full border-collapse text-left tabular-nums [&_td]:py-1.5 [&_td]:pl-2 [&_th]:py-1.5 [&_th]:font-semibold [&_thead_th]:align-bottom [&_thead_th]:text-[.9rem] [&_thead_th]:text-muted"
const number = "w-px text-right whitespace-nowrap"

function Swatch({ before }: { before?: boolean }) {
  return <span aria-hidden="true" className={`mr-1.5 inline-block size-2.5 rounded-[2px] ${before ? "bg-[#7d877d]" : "bg-info"}`} />
}

type BarRow = { label: string; /** Read aloud instead of a shortened label. */ name?: string; value: number; before?: number; extra?: string }
/** Bars and their numbers in one table, so nothing is readable only as a drawing. The highest row is in bold. */
function BarTable({ caption, head, rows, format, extra, compared }: {
  caption: string; head: string; rows: BarRow[]; format: (value: number) => string; extra?: string; compared: boolean
}) {
  const largest = Math.max(0, ...rows.flatMap(row => [row.value, row.before ?? 0])) || 1
  const top = Math.max(...rows.map(row => row.value))
  const bar = (value: number, tone: string) => <div className={`rounded-r-[4px] ${tone}`} style={{ width: Math.max(0, value) / largest * 100 + "%" }} />
  return <table className={table}>
    <caption className="sr-only">{caption}</caption>
    <thead><tr><th scope="col" className="whitespace-nowrap">{head}</th><td aria-hidden="true" className="w-full" />
      <th scope="col" className={number + " pl-2"}>{compared && <Swatch />}Período</th>
      {compared && <th scope="col" className={number + " pl-2"}><Swatch before />Comparado</th>}
      {extra && <th scope="col" className={number + " pl-2"}>{extra}</th>}</tr></thead>
    <tbody>{rows.map(row => <tr key={row.label}>
      <th scope="row" aria-label={row.name} className="w-px whitespace-nowrap">{row.label}</th>
      <td aria-hidden="true"><div className="grid gap-0.5">{bar(row.value, "h-3 bg-info")}{compared && bar(row.before ?? 0, "h-1.5 bg-[#7d877d]")}</div></td>
      <td className={number + (top > 0 && row.value === top ? " font-bold" : "")}>{format(row.value)}</td>
      {compared && <td className={number}>{format(row.before ?? 0)}</td>}
      {extra && <td className={number}>{row.extra}</td>}
    </tr>)}</tbody>
  </table>
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return <section className={managementPanel} aria-label={title}><Typography variant="h2" className="mb-3!">{title}</Typography>{children}</section>
}

function WeekGrid({ period, hours }: { period: PeakPeriod; hours: number[] }) {
  const cells = hours.map(hour => weekdays.map((_, i) => ordersIn(period, { weekday: i + 1, hour }).orders))
  const largest = Math.max(1, ...cells.flat())
  return <table className="w-full table-fixed border-separate border-spacing-0.5 text-center tabular-nums">
    <caption className="sr-only">Pedidos criados por dia da semana e hora, total do período</caption>
    <thead><tr><th scope="col" className="w-11 text-left text-[.9rem] text-muted">Hora</th>
      {weekdays.map(day => <th key={day} scope="col" className="text-[.9rem] text-muted"><abbr title={day} aria-label={day} className="no-underline">{day.slice(0, 3)}</abbr></th>)}</tr></thead>
    <tbody>{hours.map((hour, row) => <tr key={hour}><th scope="row" className="text-left">{hourLabel(hour)}</th>
      {cells[row].map((value, i) => <td key={i} className="h-9 rounded-[3px]"
        style={{ background: value ? `color-mix(in srgb, var(--color-info) ${Math.round(8 + value / largest * 34)}%, white)` : "var(--color-chip)" }}>{value}</td>)}
    </tr>)}</tbody>
  </table>
}

function Peaks({ report: { current, previous }, today }: { report: PeakReport; today: string }) {
  const days = dayCount(current)
  const perDay = !!previous && dayCount(previous) !== days
  // Periods of different lengths compare by daily average; equal ones by total.
  const scale = (period: PeakPeriod) => perDay ? dayCount(period) : 1
  const unit = perDay ? " · média por dia" : ""
  const both = previous ? [current, previous] : [current]
  const created = (period: PeakPeriod, match = {}) => ordersIn(period, match).orders / scale(period)
  const sold = (period: PeakPeriod, hour: number) => slotSales(salesAt(period, hour)) / scale(period)
  const orderHours = activeHours(both.flatMap(period => period.orders.filter(slot => slot.orders).map(slot => slot.hour)))
  const saleHours = activeHours(both.flatMap(period => period.hours.map(slot => slot.hour)))
  const canceled = ordersIn(current).canceled
  const summary: [string, (period: PeakPeriod) => number | null, (value: number | null) => string][] = [
    ["Pedidos criados", period => created(period), value => count(value ?? 0)],
    ["Pedidos pagos", period => period.total.paid / scale(period), value => count(value ?? 0)],
    ["Vendas recebidas", period => slotSales(period.total) / scale(period), reais],
    ["Ticket médio", period => averageTicket(period.total), reais],
  ]
  const weekday = (period: PeakPeriod, day: number) => {
    const times = weekdayCount(period, day)
    return times ? ordersIn(period, { weekday: day }).orders / times : 0
  }
  return <>
    <p className="my-4"><b>{periodLabel(current)} · Brasília</b>{previous && <><br />Comparado com {periodLabel(previous)}</>}</p>
    {previous && current.to === today && <Notice severity="info">O dia de hoje ainda não terminou.</Notice>}
    {both.some(period => period.online.orders > 0) && <Notice severity="info">Pagos no iFood contam nos pedidos criados, não nas vendas
      {both.map((period, i) => period.online.orders > 0 && <div key={i}>{i ? "Comparado" : "Período"} · {period.online.orders} · {reais(period.online.total)}</div>)}</Notice>}
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 min-[1000px]:grid-cols-2">
      <Panel title={"Resumo" + unit}>
        <table className={table + " max-[480px]:text-[.88rem] max-[480px]:[&_thead_th]:text-[.8rem] [&_td]:whitespace-nowrap [&_thead_th]:whitespace-nowrap"}>
          <thead><tr><td /><th scope="col" className="text-right">Período</th>{previous && <><th scope="col" className="pl-2 text-right">Comparado</th><th scope="col" className="pl-2 text-right">Diferença</th></>}</tr></thead>
          <tbody>{summary.map(([label, value, format]) => <tr key={label} className="border-0 border-t border-solid border-rule">
            <th scope="row">{label}</th><td className="text-right font-bold">{format(value(current))}</td>
            {previous && <><td className="text-right">{format(value(previous))}</td><td className="text-right">{difference(value(current), value(previous))}</td></>}
          </tr>)}</tbody>
        </table>
        <small>Recebido {reais(current.total.received)}, menos {reais(current.total.refunds)} devolvidos destes recebimentos. Inclui taxas de entrega. Sem recebimentos estornados.</small>
        {canceled > 0 && <small>Cancelados fora dos pedidos criados · {canceled}</small>}
      </Panel>
      <Panel title="Pedidos por dia da semana · média">
        <BarTable caption="Média de pedidos criados em cada dia da semana" head="Dia" compared={!!previous} format={count} extra="Dias"
          rows={weekdays.flatMap((label, i) => weekdayCount(current, i + 1) || (previous && weekdayCount(previous, i + 1)) ? [{ label: label.slice(0, 3), name: label, value: weekday(current, i + 1),
            before: previous ? weekday(previous, i + 1) : undefined, extra: weekdayCount(current, i + 1) + (previous ? " / " + weekdayCount(previous, i + 1) : "") }] : [])} />
      </Panel>
      <Panel title={"Pedidos por hora de criação" + unit}>
        {orderHours.length ? <BarTable caption={"Pedidos criados por hora" + unit} head="Hora" compared={!!previous} format={count}
          rows={orderHours.map(hour => ({ label: hourLabel(hour), value: created(current, { hour }), before: previous ? created(previous, { hour }) : undefined }))} />
          : <p role="status">Nenhum pedido criado.</p>}
      </Panel>
      <Panel title={"Vendas por hora de pagamento" + unit}>
        {saleHours.length ? <BarTable caption={"Vendas recebidas por hora de pagamento" + unit} head="Hora" compared={!!previous} format={reais} extra={previous ? undefined : "Ticket"}
          rows={saleHours.map(hour => ({ label: hourLabel(hour), value: sold(current, hour), before: previous ? sold(previous, hour) : undefined, extra: reais(averageTicket(salesAt(current, hour))) }))} />
          : <p role="status">Nenhuma venda recebida.</p>}
      </Panel>
      {orderHours.length > 0 && days > 1 && <div className="min-[1000px]:col-span-2"><Panel title="Pedidos por dia e hora · total">
        <WeekGrid period={current} hours={activeHours(current.orders.filter(slot => slot.orders).map(slot => slot.hour))} />
      </Panel></div>}
    </div>
  </>
}

const compareChoices = [["none", "Não comparar"], ["previous", "Período anterior"], ["custom", "Escolher datas"]] as const

export default function PeakPanel({ from, to, today, online, refresh }: { from: string; to: string; today: string; online: boolean; refresh: number }) {
  const [source, setSource] = useState<"all" | typeof sources[number]>("all")
  const [type, setType] = useState<"all" | typeof orderTypes[number]>("all")
  const [compare, setCompare] = useState<typeof compareChoices[number][0]>("none")
  const [dates, setDates] = useState(() => previousPeriod(from, to))
  const other = compare === "none" ? null : compare === "custom" ? dates : previousPeriod(from, to)
  const valid = !other || validPeriod(other.from, other.to, today)
  const query = new URLSearchParams({ from, to, ...(source === "all" ? {} : { source }), ...(type === "all" ? {} : { type }),
    ...(other ? { compareFrom: other.from, compareTo: other.to } : {}) })
  const { data, current, failed } = useReport<PeakReport>("/api/manager/peaks?" + query, online && valid, refresh)
  return <>
    <div className="mt-4 grid items-start gap-4 min-[1000px]:grid-cols-2">
      <ChoiceGroup label="Canal" value={source} change={setSource} options={[["all", "Todos"], ...sources.map(value => [value, sourceLabels[value]] as const)]} />
      <ChoiceGroup label="Tipo de pedido" value={type} change={setType} options={[["all", "Todos"], ...orderTypes.map(value => [value, typeLabels[value]] as const)]} />
      <ChoiceGroup label="Comparação" value={compare} options={compareChoices} change={next => {
        if (next === "custom") setDates(previousPeriod(from, to))
        setCompare(next)
      }} />
      {compare === "custom" && <div className="grid gap-3 sm:grid-cols-2">
        <Field type="date" label="Comparar de" value={dates.from} input={{ min: "2020-01-01", max: today }} onChange={e => setDates(old => ({ ...old, from: e.target.value }))} />
        <Field type="date" label="Comparar até" value={dates.to} input={{ min: dates.from, max: today }} onChange={e => setDates(old => ({ ...old, to: e.target.value }))} />
      </div>}
    </div>
    {!valid ? <Notice severity="warning">Escolha até 366 dias em ordem para comparar, de 2020 até hoje.</Notice>
      : failed ? <Notice severity="error">Falha ao consultar. Toque em Atualizar painel para tentar novamente.</Notice> : <>
        {!current && <Loading row={!!data}>Calculando horários…</Loading>}
        {data && <div className={current ? "" : "opacity-60"} aria-busy={!current}><Peaks report={data} today={today} /></div>}
      </>}
  </>
}
