import { useEffect, useState } from "react"
import Typography from "@mui/material/Typography"
import { getTimes } from "./api"
import { Notice } from "./Shell"
import { stationNames } from "./ticketLabels"
import { minimumSample, type TimeFigure, type TimesFilter, type TimesReport } from "./times"
import { ChoiceGroup } from "./ui"
import { managementPanel, managementRow } from "./styles"

const periodChoices = [["7", "7 dias"], ["28", "4 semanas"], ["90", "90 dias"]] as const
const partChoices = [["all", "Dia todo"], ["lunch", "Almoço", { detail: "até 16h" }], ["dinner", "Jantar", { detail: "16h em diante" }]] as const
const weekChoices = [["all", "Todos"], ["weekdays", "Seg a sex"], ["weekends", "Sáb e dom"]] as const

const number = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 })
const percent = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 0 })
const minutes = (value: number) => number.format(value < 10 ? value : Math.round(value)) + " min"
const orders = (count: number) => count + (count === 1 ? " pedido" : " pedidos")

function Sample({ count }: { count: number }) {
  return <span className={count < minimumSample ? "text-warning" : "text-muted"}>
    {orders(count)}{count < minimumSample ? " · poucos dados" : ""}
  </span>
}

/** One measured figure: actual median and 90th percentile against the planned median. */
function Row({ name, figure, plannedLabel, lateLabel }: { name: string; figure: TimeFigure; plannedLabel: string; lateLabel: string }) {
  const slower = figure.planned !== null && figure.median > figure.planned
  return <div className={managementRow}>
    <div className="grid gap-1">
      <b>{name}</b>
      <small className="!mt-0"><Sample count={figure.count} /></small>
    </div>
    <div className="grid justify-items-end gap-1 text-right max-[760px]:w-full max-[760px]:justify-items-start max-[760px]:text-left">
      <span><b className={slower ? "text-danger" : "text-ok"}>{minutes(figure.median)}</b> medido
        {figure.planned !== null && <> · {minutes(figure.planned)} {plannedLabel}</>}</span>
      <small className="!mt-0">9 em 10 até {minutes(figure.p90)} · {percent.format(figure.late)} {lateLabel}</small>
    </div>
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
  const change = (next: Partial<TimesFilter>) => setFilter(old => ({ ...old, ...next }))
  return <div className="grid gap-5">
    <section className={managementPanel}>
      <Typography variant="h2">Tempos medidos</Typography>
      <p>Compara o tempo planejado com o registrado pela equipe. Nada é alterado automaticamente. Pedidos cancelados ou editados depois de iniciar o preparo ficam de fora.</p>
      <div className="grid grid-cols-3 gap-4 max-[900px]:grid-cols-1">
        <ChoiceGroup label="Período" options={periodChoices} value={String(filter.days) as "7" | "28" | "90"}
          change={value => change({ days: Number(value) as TimesFilter["days"] })} />
        <ChoiceGroup label="Horário" options={partChoices} value={filter.part} change={part => change({ part })} />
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
          {report.excluded.canceled + report.excluded.edited > 0 && ` Fora da conta: ${report.excluded.canceled} cancelados e ${report.excluded.edited} editados durante o preparo.`}</small>
      </section>
      <section className={managementPanel}>
        <Typography variant="h2">Estações</Typography>
        {report.stations.length === 0 && <p>Nenhuma tarefa concluída no período.</p>}
        {report.stations.map(row => <div className={managementRow} key={row.station}>
          <div className="grid gap-1"><b>{stationNames[row.station]}</b><small className="!mt-0"><Sample count={row.count} /></small></div>
          <div className="grid justify-items-end gap-1 text-right max-[760px]:w-full max-[760px]:justify-items-start max-[760px]:text-left">
            <span>Espera {minutes(row.wait)} · Preparo {minutes(row.work)}</span>
            <small className="!mt-0">9 em 10 até {minutes(row.p90)} · {percent.format(row.late)} após o prazo</small>
          </div>
        </div>)}
        <small>Espera vai da chegada da tarefa até Iniciar preparo; preparo, até Marcar como pronto.</small>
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
