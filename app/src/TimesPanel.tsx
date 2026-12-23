import { useEffect, useState } from "react"
import Typography from "@mui/material/Typography"
import { getTimes } from "./api"
import { Notice } from "./Shell"
import { useStations } from "./useStations"
import { warningMinutes } from "./ticketLabels"
import { change, doubtfulShare, minimumSample, outlierMinutes, minutes, orders, plural, ticketMinutes, timingIssues, timingQuality,
  type StationTimes, type TimeFigure, type TimesFilter, type TimesReport, type TimingIssue } from "./times"
import { ChoiceGroup, Loading } from "./ui"
import { managementPanel } from "./styles"

// Stacked rows read the same on a phone, a tablet and the cashier screen.
const figureRow = "grid gap-1 border-0 border-solid border-rule py-3 first:pt-0 [&+&]:border-t [&_small]:!mt-0"

const periodChoices = [["7", "7 dias"], ["28", "28 dias"], ["90", "90 dias"]] as const
const partChoices = [["all", "Dia todo"], ["lunch", "Almoço"], ["dinner", "Jantar"]] as const
const weekChoices = [["all", "Todos"], ["weekdays", "Seg–sex"], ["weekends", "Sáb–dom"]] as const

const percent = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 0 })
const difference = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1, signDisplay: "exceptZero" })

function Sample({ count, dropped = 0 }: { count: number; dropped?: number }) {
  return <span className={count < minimumSample ? "text-warning" : "text-muted"}>
    {orders(count)}{count < minimumSample ? " · poucos dados" : ""}
    {dropped > 0 && <span className="text-muted"> · {dropped} acima de {outlierMinutes / 60} h fora da conta</span>}
  </span>
}

/** One measured figure: actual median and 90th percentile against the planned median. */
function Row({ name, figure, plannedLabel, lateLabel }: { name: string; figure: TimeFigure; plannedLabel?: string; lateLabel?: string }) {
  const slower = figure.planned !== null && figure.median > figure.planned
  return <div className={figureRow}>
    <b>{name}</b>
    <span><b className={slower ? "text-danger" : "text-ok"}>{minutes(figure.median)}</b> medido
      {figure.planned !== null && <> · {minutes(figure.planned)} {plannedLabel}</>}</span>
    <small>9 em 10 até {minutes(figure.p90)}{lateLabel && ` · ${percent.format(figure.late)} ${lateLabel}`}</small>
    <small><Sample count={figure.count} dropped={figure.dropped} /></small>
  </div>
}

const qualities = {
  reliable: ["Medição confiável", "text-ok"], few: ["Poucos dados", "text-warning"], unreliable: ["Medição não confiável", "text-warning"],
} as const

const parts = [["queue", "Fila"], ["work", "Preparo"], ["total", "Total"]] as const

/** Queue, preparation and total now and in the period before. The change shows only when both can be trusted. */
function StationRow({ name, row, days }: { name: string; row: TimesReport["stations"][number]; days: number }) {
  const state = timingQuality(row)
  const [quality, tone] = qualities[state]
  const { before } = row
  const changes = parts.map(([part]) => change(row, before, part))
  const lines: [string, (string | null)[]][] = [
    ["Período", parts.map(([part]) => row[part] === null ? null : minutes(row[part]))],
    ...before ? [[days + " dias antes", parts.map(([part]) => before[part] === null ? null : minutes(before[part]))] as [string, (string | null)[]]] : [],
    ...changes.some(value => value !== null) ? [["Diferença", changes.map(value => value === null ? null : difference.format(value) + " min")] as [string, (string | null)[]]] : [],
  ]
  const left = [
    row.together > 0 && plural(row.together, "iniciado e pronto junto", "iniciados e prontos juntos"),
    row.unstarted > 0 && row.unstarted + " sem hora de início",
    row.dropped > 0 && `${row.dropped} acima de ${outlierMinutes / 60} h`,
  ].filter(Boolean).join(" · ")
  return <div className={figureRow} role="group" aria-label={name}>
    <div className="flex flex-wrap items-baseline justify-between gap-x-3"><b>{name}</b><span className={`font-semibold ${tone}`}>{quality}</span></div>
    <table className="w-full table-fixed border-collapse text-left [&_td]:py-1 [&_td]:align-top [&_th]:py-1 [&_th]:pr-2 [&_th]:align-top [&_th]:font-normal [&_th]:text-muted">
      <thead><tr><td />{parts.map(([part, label]) => <th key={part} scope="col">{label}</th>)}</tr></thead>
      <tbody>{lines.map(([label, values], line) => <tr key={label}>
        <th scope="row">{label}</th>
        {values.map((value, i) => <td key={parts[i][0]} className={value === null || state !== "reliable" && parts[i][0] !== "total" ? "text-muted" : line === 0 ? "font-bold" : ""}>{value ?? "Sem medição"}</td>)}
      </tr>)}</tbody>
    </table>
    {row.p90 !== null && <small>9 em 10 até {minutes(row.p90)} · {percent.format(row.late)} após o prazo · {percent.format(row.tight)} nos últimos {warningMinutes} min</small>}
    <small>Fila e preparo medidos em {row.usable} de {orders(row.finished)}{before && ` · antes ${before.usable} de ${before.finished}`}
      {row.parallel > 1 && ` · ${row.parallel} ao mesmo tempo`}</small>
    {left && <small>Fora da fila e do preparo: {left}</small>}
    {row.bursts > 0 && <small className={row.bursts >= doubtfulShare ? "font-semibold !text-warning" : ""}>{percent.format(row.bursts)} dos prontos marcados em lote</small>}
  </div>
}

/** What is wrong with a station's records and what would fix it. */
function reason(issue: TimingIssue, row: StationTimes) {
  const share = (count: number) => `${count} de ${orders(row.finished)}`
  switch (issue) {
    case "together": return `Iniciar preparo e Pronto tocados juntos em ${share(row.together)}. O tempo só é medido com Iniciar preparo no começo e Pronto no fim.`
    case "unstarted": return `Sem hora de início em ${share(row.unstarted)}.`
    case "dropped": return `${share(row.dropped)} acima de ${outlierMinutes / 60} h. Confira se Pronto é tocado quando o preparo termina.`
    case "bursts": return `${percent.format(row.bursts)} dos prontos marcados em lote. Confira se Pronto é tocado quando cada pedido termina.`
    case "few": { const missing = minimumSample - row.usable
      return missing === 1 ? "Falta 1 preparo medido." : `Faltam ${missing} preparos medidos.` }
  }
}

/** Whether each station's open work is added to new deadlines, and why not. */
function LoadRow({ name, row }: { name: string; row?: StationTimes }) {
  const share = row && ticketMinutes(row)
  return <li className={figureRow}>
    <div className="flex flex-wrap items-baseline justify-between gap-x-3"><b>{name}</b>
      <span className={`font-semibold ${share ? "text-ok" : "text-muted"}`}>{share ? "Ligado" : "Desligado"}</span></div>
    {share ? <small>{minutes(share)} por pedido na fila</small>
      : row ? timingIssues(row).map(issue => <small key={issue}>{reason(issue, row)}</small>)
      : <small>Nenhum pedido concluído.</small>}
  </li>
}

export default function TimesPanel({ online }: { online: boolean }) {
  const { stations, stationName } = useStations()
  const [filter, setFilter] = useState<TimesFilter>({ days: 28, part: "all", week: "all" })
  const [report, setReport] = useState<TimesReport>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!online) return
    const controller = new AbortController()
    getTimes(filter, controller.signal).then(result => {
      if (controller.signal.aborted) return
      setReport(result)
      setFailed(false)
    }).catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [filter, online])
  const current = report && report.filter.days === filter.days && report.filter.part === filter.part && report.filter.week === filter.week
  const excluded = report && [
    report.excluded.canceled && plural(report.excluded.canceled, "cancelado", "cancelados"),
    report.excluded.edited && plural(report.excluded.edited, "editado", "editados") + " durante o preparo",
  ].filter(Boolean).join(" e ")
  const choose = (next: Partial<TimesFilter>) => setFilter(old => ({ ...old, ...next }))
  return <div className="grid gap-5">
    <section className={managementPanel}>
      <Typography variant="h2">Tempos medidos</Typography>
      <div className="grid grid-cols-3 gap-4 max-[1100px]:grid-cols-1">
        <ChoiceGroup label="Período" options={periodChoices} value={String(filter.days) as "7" | "28" | "90"}
          change={value => choose({ days: Number(value) as TimesFilter["days"] })} />
        <ChoiceGroup label="Horário" options={partChoices} value={filter.part} change={part => choose({ part })} />
        <ChoiceGroup label="Dias" options={weekChoices} value={filter.week} change={week => choose({ week })} />
      </div>
    </section>
    {failed && <Notice severity="error">Falha ao carregar os tempos. Tente novamente.</Notice>}
    {!current && !failed && online && <Loading row={!!report}>Calculando tempos…</Loading>}
    {report && <div className={`grid grid-cols-2 gap-5 max-[760px]:grid-cols-1 ${current ? "" : "opacity-60"}`}>
      <section className={managementPanel}>
        <Typography variant="h2">Pedidos</Typography>
        {report.orders ? <Row name="Da criação a pronto" figure={report.orders} plannedLabel="prometido" lateLabel="atrasados" />
          : <p>Nenhum pedido pronto no período.</p>}
        {report.fulfilled && <Row name="Da criação à finalização" figure={report.fulfilled} />}
        <small>Desde {report.first.split("-").reverse().join("/")}{excluded && ` · fora da conta: ${excluded}`}</small>
      </section>
      <section className={managementPanel}>
        <Typography variant="h2">Estações</Typography>
        {report.stations.length === 0 && <p>Nenhuma tarefa concluída no período.</p>}
        {report.stations.map(row => <StationRow key={row.station} name={stationName(row.station)} row={row} days={report.filter.days} />)}
      </section>
      <section className={managementPanel}>
        <Typography variant="h2">Cozinha cheia no prazo · 28 dias</Typography>
        <ul className="m-0 mt-3 list-none p-0">{stations.map(id =>
          <LoadRow key={id} name={stationName(id)} row={report.load.find(row => row.station === id)} />)}</ul>
      </section>
      <section className={managementPanel}>
        <Typography variant="h2">Produtos</Typography>
        {report.products.length === 0 && <p>Nenhum pedido com um só produto no período.</p>}
        {report.products.map(row => <Row key={row.id} name={row.name} figure={row} plannedLabel="no Preparo" lateLabel="atrasados" />)}
      </section>
      <section className={managementPanel}>
        <Typography variant="h2">Áreas de entrega</Typography>
        {report.areas.length === 0 && <p>Nenhuma entrega concluída no período.</p>}
        {report.areas.map(row => <Row key={row.id} name={row.name} figure={row} plannedLabel="de Trajeto" lateLabel="após a previsão" />)}
      </section>
    </div>}
  </div>
}
