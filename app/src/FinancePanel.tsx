import { useState } from "react"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { contribution, costs, dateLabel, financeCsv, financialDate, net, sumDays, validPeriod, type FinanceReport } from "./finance"
import { useLive } from "./live"
import PeakPanel from "./PeakPanel"
import ProductPanel from "./ProductPanel"
import { Notice } from "./Shell"
import { managementPanel, managementRow } from "./styles"
import { money } from "./ticketLabels"
import { ChoiceGroup, Field } from "./ui"
import { useReport } from "./useReport"

const choices = [["today", "Hoje"], ["week", "7 dias"], ["month", "Este mês"], ["custom", "Escolher datas"]] as const
type Period = typeof choices[number][0]
const views = [["result", "Resultado"], ["products", "Produtos"], ["peaks", "Horários"]] as const
const reais = (cents: number) => money(cents / 100)

function Amount({ label, value }: { label: string; value: number }) {
  return <div className={managementRow}><span>{label}</span><b>{reais(value)}</b></div>
}

function Results({ report }: { report: FinanceReport }) {
  const { days, from, to, couriers } = report
  const all = sumDays(days)
  const result = contribution(all)
  const incomplete = all.withoutStock > 0 || all.uncosted > 0 || all.unrated > 0
  const margin = !incomplete && net(all) > 0 ? (result / net(all)).toLocaleString("pt-BR", { style: "percent", maximumFractionDigits: 1 }) : null
  return <>
    <div className="my-4 flex flex-wrap items-center justify-between gap-2">
      <b>{dateLabel(from)} a {dateLabel(to)} · Brasília</b>
      {days.length > 0 && <Button component="a" className="min-h-12" download={`primos-${from}-${to}.csv`}
        href={"data:text/csv;charset=utf-8," + encodeURIComponent(financeCsv(days))}>Baixar CSV</Button>}
    </div>
    {!days.length ? <p role="status">Sem movimentação financeira neste período.</p> : <>
      {incomplete && <Notice severity="warning">Custos incompletos. O resultado pode estar acima do real.
        {all.withoutStock > 0 && <div>Pedidos sem consumo no estoque (soma diária) · {all.withoutStock}</div>}
        {all.uncosted > 0 && <div>Movimentos com custo zero · {all.uncosted}</div>}
        {all.unrated > 0 && <div>Entregas sem valor de motoboy · {all.unrated}</div>}
      </Notice>}
      <div className="grid gap-4 min-[761px]:grid-cols-2">
        <section className={managementPanel}>
          <Typography variant="h2">Receita líquida</Typography>
          <strong className="block text-3xl">{reais(net(all))}</strong>
          <Amount label={`Recebimentos (${all.receipts})`} value={all.gross} />
          <Amount label="Devoluções" value={all.refunds} />
          <h3 className="mt-3 font-bold">Líquido por forma de pagamento</h3>
          <Amount label="Dinheiro" value={all.cash} />
          <Amount label="Pix" value={all.pix} />
          <Amount label="Cartão" value={all.card} />
          <small>Por data de pagamento e de devolução. Recebimentos estornados ficam fora da conta.</small>
        </section>
        <section className={managementPanel}>
          <Typography variant="h2">Resultado parcial</Typography>
          <strong className={`block text-3xl ${result < 0 ? "text-danger" : ""}`}>{reais(result)}</strong>
          {incomplete && <small>Margem indisponível por falta de custos.</small>}
          {margin && <small>Margem parcial · {margin}</small>}
          <Amount label="Consumo menos retornos" value={all.ingredients} />
          <Amount label="Desperdício e perdas" value={all.waste} />
          <Amount label="Motoboys" value={all.couriers} />
          <Amount label="Total de custos registrados" value={costs(all)} />
          <small>Receita líquida menos custos registrados na data de consumo, retorno, perda ou entrega.
            Estimativa de demonstração. Exclui insumos sem controle, salários, aluguel, taxas e impostos.</small>
        </section>
      </div>
      {couriers.length > 0 && <section className={managementPanel + " mt-4"} aria-label="Pagamento por motoboy">
        <Typography variant="h2">Pagamento por motoboy</Typography>
        {couriers.map(c => <div key={c.id} className={managementRow}>
          <span className="[overflow-wrap:anywhere]">{c.name} · {c.deliveries} {c.deliveries === 1 ? "entrega" : "entregas"}
            {c.unrated > 0 && <small className="block text-danger">{c.unrated} sem valor por entrega</small>}</span>
          <b>{reais(c.pay)}</b>
        </div>)}
      </section>}
      <section className={managementPanel + " mt-4"}>
        <Typography variant="h2">Dias com movimento</Typography>
        {days.map(d => <div key={d.day} className="grid gap-2 border-b border-rule py-3 tabular-nums min-[761px]:grid-cols-4 max-[760px]:[&>span]:flex max-[760px]:[&>span]:flex-wrap max-[760px]:[&>span]:justify-between">
          <b className="max-[760px]:col-span-full">{dateLabel(d.day)}</b>
          <span>Líquido<b className="block">{reais(net(d))}</b></span>
          <span>Custos<b className="block">{reais(costs(d))}</b></span>
          <span>Resultado parcial<b className="block">{reais(contribution(d))}</b></span>
        </div>)}
      </section>
    </>}
  </>
}

function ResultPanel({ from, to, refresh }: { from: string; to: string; refresh: number }) {
  const { online, orders } = useLive()
  // Each new receipt updates this one. The other two read far more rows and refresh on request.
  const { data, failed, current } = useReport<FinanceReport>("/api/manager/finance?" + new URLSearchParams({ from, to }), online, refresh, orders)
  return failed ? <Notice severity="error">Falha ao consultar. Toque em Atualizar painel para tentar novamente.</Notice>
    : data && current ? <Results report={data} />
    : <p role="status">Consultando movimentações…</p>
}

export default function FinancePanel({ refresh }: { refresh: number }) {
  const { clock, online } = useLive()
  const today = financialDate(clock)
  const [view, setView] = useState<typeof views[number][0]>("result")
  const [period, setPeriod] = useState<Period>("month")
  const [start, setStart] = useState(today)
  const [end, setEnd] = useState(today)
  const from = period === "custom" ? start : period === "month" ? today.slice(0, 8) + "01"
    : period === "week" ? new Date(Date.parse(today) - 6 * 86400000).toISOString().slice(0, 10) : today
  const to = period === "custom" ? end : today
  const valid = validPeriod(from, to, today)
  return <section aria-label="Relatório financeiro">
    <div className="grid gap-4 min-[1000px]:grid-cols-2">
      <ChoiceGroup label="Análise" value={view} change={setView} options={views} />
      <ChoiceGroup label="Período" value={period} change={setPeriod} options={choices} />
    </div>
    {period === "custom" && <div className="mt-3 grid gap-3 sm:grid-cols-2">
      <Field type="date" label="De" value={start} input={{ min: "2020-01-01", max: today }} onChange={e => setStart(e.target.value)} />
      <Field type="date" label="Até" value={end} input={{ min: start, max: today }} onChange={e => setEnd(e.target.value)} />
    </div>}
    {!valid ? <Notice severity="warning">Escolha até 366 dias em ordem, de 2020 até hoje.</Notice>
      : !online ? <Notice severity="warning">Reconecte ao servidor para consultar o período.</Notice>
      : view === "products" ? <ProductPanel from={from} to={to} online={online} refresh={refresh} />
      : view === "peaks" ? <PeakPanel from={from} to={to} today={today} online={online} refresh={refresh} />
      : <ResultPanel from={from} to={to} refresh={refresh} />}
  </section>
}
