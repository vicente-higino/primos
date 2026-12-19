import { useEffect, useState } from "react"
import Typography from "@mui/material/Typography"
import { getTimes } from "./api"
import { Notice } from "./Shell"
import { stationNames } from "./ticketLabels"
import { burstSeconds, dinnerFrom, minimumSample, outlierMinutes, type TimeFigure, type TimesFilter, type TimesReport } from "./times"
import { ChoiceGroup } from "./ui"
import { managementPanel } from "./styles"

// Stacked rows read the same on a phone, a tablet and the cashier screen.
const figureRow = "grid gap-1 border-0 border-solid border-rule py-3 first:pt-0 [&+&]:border-t [&_small]:!mt-0"

const periodChoices = [["7", "7 dias"], ["28", "28 dias"], ["90", "90 dias"]] as const
const partChoices = [["all", "Dia todo"], ["lunch", "Almoço"], ["dinner", "Jantar"]] as const
const weekChoices = [["all", "Todos"], ["weekdays", "Seg–sex"], ["weekends", "Sáb–dom"]] as const

const number = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 })
const percent = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 0 })
const minutes = (value: number) => number.format(value < 10 ? value : Math.round(value)) + " min"
const plural = (count: number, one: string, many: string) => count + " " + (count === 1 ? one : many)
const orders = (count: number) => plural(count, "pedido", "pedidos")

/** Above this share of Pronto taps made in bursts, a station's times are flagged as doubtful. */
const doubtfulBursts = 0.3

function Sample({ count, dropped = 0 }: { count: number; dropped?: number }) {
  return <span className={count < minimumSample ? "text-warning" : "text-muted"}>
    {orders(count)}{count < minimumSample ? " · poucos dados" : ""}
    {dropped > 0 && <span className="text-muted"> · {dropped} acima de {outlierMinutes / 60} h fora da conta</span>}
  </span>
}

/** One measured figure: actual median and 90th percentile against the planned median. */
function Row({ name, figure, plannedLabel, lateLabel }: { name: string; figure: TimeFigure; plannedLabel: string; lateLabel: string }) {
  const slower = figure.planned !== null && figure.median > figure.planned
  return <div className={figureRow}>
    <b>{name}</b>
    <span><b className={slower ? "text-danger" : "text-ok"}>{minutes(figure.median)}</b> medido
      {figure.planned !== null && <> · {minutes(figure.planned)} {plannedLabel}</>}</span>
    <small>9 em 10 até {minutes(figure.p90)} · {percent.format(figure.late)} {lateLabel}</small>
    <small><Sample count={figure.count} dropped={figure.dropped} /></small>
  </div>
}

export default function TimesPanel({ online }: { online: boolean }) {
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
  const change = (next: Partial<TimesFilter>) => setFilter(old => ({ ...old, ...next }))
  return <div className="grid gap-5">
    <section className={managementPanel}>
      <Typography variant="h2">Tempos medidos</Typography>
      <p>Compara o tempo planejado com o registrado pela equipe. Nada é alterado automaticamente. Pedidos cancelados ou editados depois de iniciar o preparo ficam de fora.</p>
      <div className="grid grid-cols-3 gap-4 max-[1100px]:grid-cols-1">
        <ChoiceGroup label="Período" options={periodChoices} value={String(filter.days) as "7" | "28" | "90"}
          change={value => change({ days: Number(value) as TimesFilter["days"] })} />
        <ChoiceGroup label="Horário" hint={`Almoço até ${dinnerFrom}h, jantar a partir das ${dinnerFrom}h.`} options={partChoices} value={filter.part} change={part => change({ part })} />
        <ChoiceGroup label="Dias" options={weekChoices} value={filter.week} change={week => change({ week })} />
      </div>
    </section>
    {failed && <Notice severity="error">Falha ao carregar os tempos. Tente novamente.</Notice>}
    {!current && !failed && online && <p role="status">Calculando tempos…</p>}
    {report && <div className={`grid grid-cols-2 gap-5 max-[760px]:grid-cols-1 ${current ? "" : "opacity-60"}`}>
      <section className={managementPanel}>
        <Typography variant="h2">Pedidos</Typography>
        {report.orders ? <Row name="Da criação a pronto" figure={report.orders} plannedLabel="prometido" lateLabel="atrasados" />
          : <p>Nenhum pedido pronto no período.</p>}
        <small>Desde {report.first.split("-").reverse().join("/")}, horário de Brasília.
          {excluded && ` Fora da conta: ${excluded}.`}</small>
      </section>
      <section className={managementPanel}>
        <Typography variant="h2">Estações</Typography>
        {report.stations.length === 0 && <p>Nenhuma tarefa concluída no período.</p>}
        {report.stations.map(row => <div className={figureRow} key={row.station}>
          <b>{stationNames[row.station]}</b>
          <span>Espera {minutes(row.wait)} · Preparo {minutes(row.work)}</span>
          <small>9 em 10 até {minutes(row.p90)} · {percent.format(row.late)} após o prazo</small>
          <small><Sample count={row.count} dropped={row.dropped} /></small>
          {row.bursts > 0 && <small className={row.bursts >= doubtfulBursts ? "font-semibold !text-warning" : ""}>
            {percent.format(row.bursts)} marcados em lote{row.bursts >= doubtfulBursts ? " · tempos pouco confiáveis" : ""}</small>}
        </div>)}
        <small>Espera vai da chegada da tarefa até Iniciar preparo; preparo, até Marcar como pronto. "Em lote" conta prontos marcados a menos de {burstSeconds} segundos um do outro: sinal de que a equipe marcou depois, não na hora.</small>
      </section>
      <section className={managementPanel}>
        <Typography variant="h2">Produtos</Typography>
        {report.products.length === 0 && <p>Nenhum pedido com um só produto no período.</p>}
        {report.products.map(row => <Row key={row.id} name={row.name} figure={row} plannedLabel="no Preparo" lateLabel="atrasados" />)}
        <small>Só pedidos com um único produto, da criação a pronto. O Preparo é o tempo prometido quando o pedido foi feito.</small>
      </section>
      <section className={managementPanel}>
        <Typography variant="h2">Áreas de entrega</Typography>
        {report.areas.length === 0 && <p>Nenhuma entrega concluída no período.</p>}
        {report.areas.map(row => <Row key={row.id} name={row.name} figure={row} plannedLabel="de Trajeto" lateLabel="após a previsão" />)}
        <small>De Em rota até Entregue, conforme registrado pela equipe.</small>
      </section>
    </div>}
  </div>
}
