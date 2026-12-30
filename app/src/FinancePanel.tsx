import { useState } from "react"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { afterFees, collected, contribution, costs, dateLabel, financeCsv, financialDate, net, sumDays, validPeriod, type FinanceReport, type PaymentReport, type PaymentSlice } from "./finance"
import { categories } from "./payments"
import { useLive } from "./live"
import { previousOf } from "./financial/parts"
import PeakPanel from "./PeakPanel"
import ProductPanel from "./ProductPanel"
import { Notice } from "./Shell"
import { managementPanel, managementRow } from "./styles"
import { money, sourceLabels } from "./ticketLabels"
import { ChoiceGroup, Field, Loading } from "./ui"
import { useReport } from "./useReport"

const choices = [["today", "Hoje"], ["week", "7 dias"], ["month", "Este mês"], ["custom", "Escolher datas"]] as const
type Period = typeof choices[number][0]
const views = [["result", "Resultado"], ["products", "Produtos"], ["peaks", "Horários"]] as const
const reais = (cents: number) => money(cents / 100)

function Amount({ label, value }: { label: string; value: number }) {
  return <div className={managementRow}><span>{label}</span><b>{reais(value)}</b></div>
}

const dimensions = [["method", "Forma"], ["category", "Categoria"], ["terminal", "Maquininha"], ["account", "Conta"], ["source", "Canal"]] as const
type Dimension = typeof dimensions[number][0]
const sliceName = (slice: PaymentSlice, by: Dimension) => by === "method" ? slice.name : by === "category" ? categories[slice.category]
  : by === "source" ? slice.source ? sourceLabels[slice.source] : "" : slice[by] ?? (by === "terminal" ? "Sem maquininha" : "Sem conta")

/** The period's sales by where the money came through, then provider and Fiado balances, which are not sales. */
function Breakdown({ report }: { report: PaymentReport }) {
  const [by, setBy] = useState<Dimension>("method")
  const { slices, settled, receivable, debt } = report
  const rows = new Map<string, { receipts: number; gross: number; refunds: number; fees: number; unknown: number }>()
  for (const slice of slices) {
    // Terminals and accounts only say something about money that went through a provider.
    if (!slice.source || ((by === "terminal" || by === "account") && ["cash", "customerCredit"].includes(slice.category))) continue
    const name = sliceName(slice, by), row = rows.get(name) ?? { receipts: 0, gross: 0, refunds: 0, fees: 0, unknown: 0 }
    rows.set(name, { receipts: row.receipts + slice.receipts, gross: row.gross + slice.gross, refunds: row.refunds + slice.refunds,
      fees: row.fees + (slice.fees ?? 0), unknown: row.unknown + slice.unknownFees })
  }
  const fees = slices.every(s => s.fees !== null)
  return <section className={managementPanel + " mt-4"} aria-label="Recebimentos por origem">
    <ChoiceGroup label="Recebimentos por" value={by} change={setBy} options={dimensions} />
    <ul className="m-0 mt-3 list-none p-0">
      {[...rows].map(([name, row]) => <li key={name} className="grid gap-x-4 gap-y-1 border-0 border-t border-solid border-rule py-3 tabular-nums min-[761px]:grid-cols-5 max-[760px]:[&>span]:flex max-[760px]:[&>span]:justify-between">
        <b className="[overflow-wrap:anywhere]">{name}<small>{row.receipts} {row.receipts === 1 ? "recebimento" : "recebimentos"}</small></b>
        <span>Bruto<b className="block">{reais(row.gross)}</b></span>
        <span>Devoluções<b className="block">{reais(row.refunds)}</b></span>
        {fees && <span>Taxas<b className="block">{reais(row.fees)}</b>{row.unknown > 0 && <small className="!text-warning">{row.unknown} sem taxa</small>}</span>}
        <span>{fees ? "Líquido após taxas" : "Líquido"}<b className="block">{reais(row.gross - row.refunds - row.fees)}</b></span>
      </li>)}
      {!rows.size && <li>Nenhum recebimento desta origem.</li>}
    </ul>
    {(settled || receivable || debt) && <div className="mt-4">
      {settled && <Amount label="Repasses recebidos no período" value={settled.received} />}
      {settled && settled.received !== settled.expected && <Amount label="Diferença dos repasses do período" value={settled.received - settled.expected} />}
      {receivable && <Amount label={`A receber das operadoras hoje (${receivable.count})`} value={receivable.total} />}
      {!!receivable?.overdue && <div className="text-danger"><Amount label="Repasses atrasados" value={receivable.overdue} /></div>}
      {debt && debt.total !== 0 && <Amount label="Fiado em aberto hoje" value={debt.total} />}
      {!!debt?.overdue && <div className="text-danger"><Amount label="Fiado vencido" value={debt.overdue} /></div>}
    </div>}
  </section>
}

function Results({ report }: { report: FinanceReport }) {
  const { days, from, to, couriers } = report
  const all = sumDays(days)
  const result = contribution(all)
  const after = afterFees(all)
  const order = Object.keys(report.names ?? {})
  const methods = Object.entries(all.methods).sort(([a], [b]) => order.indexOf(a) - order.indexOf(b))
  const incomplete = all.withoutStock > 0 || all.uncosted > 0 || all.unrated > 0
  const margin = !incomplete && net(all) > 0 ? (result / net(all)).toLocaleString("pt-BR", { style: "percent", maximumFractionDigits: 1 }) : null
  return <>
    <div className="my-4 flex flex-wrap items-center justify-between gap-2">
      <b>{dateLabel(from)} a {dateLabel(to)} · Brasília</b>
      {days.length > 0 && <Button component="a" className="min-h-12" download={`primos-${from}-${to}.csv`}
        href={"data:text/csv;charset=utf-8," + encodeURIComponent(financeCsv(days, report.names))}>Baixar CSV</Button>}
    </div>
    {!days.length ? <p role="status">Sem movimentação financeira neste período.</p> : <>
      {incomplete && <Notice severity="warning">Custos incompletos. O resultado pode estar acima do real.
        {all.withoutStock > 0 && <div>Pedidos sem consumo no estoque (soma diária) · {all.withoutStock}</div>}
        {all.uncosted > 0 && <div>Movimentos com custo zero · {all.uncosted}</div>}
        {all.unrated > 0 && <div>Entregas sem valor de entregador · {all.unrated}</div>}
      </Notice>}
      <div className="grid gap-4 min-[761px]:grid-cols-2">
        <section className={managementPanel}>
          <Typography variant="h2">Receita líquida</Typography>
          <strong className="block text-3xl">{reais(net(all))}</strong>
          <Amount label={`Recebimentos (${all.receipts})`} value={all.gross} />
          <Amount label="Devoluções" value={all.refunds} />
          <h3 className="mt-3 font-bold">Líquido por forma de pagamento</h3>
          {methods.map(([id, amount]) => <Amount key={id} label={report.names?.[id] ?? id} value={amount} />)}
          <small>Por data de pagamento e de devolução. Recebimentos estornados ficam fora da conta.</small>
          {(all.credit !== 0 || all.repaid !== 0) && <>
            <h3 className="mt-3 font-bold">Recebido dos clientes · {reais(collected(all))}</h3>
            <Amount label="Vendido no fiado, ainda não recebido na venda" value={-all.credit} />
            <Amount label="Pagamentos de fiado, fora da receita" value={all.repaid} />
          </>}
          {all.courtesies > 0 && <Amount label="Cortesias, fora da receita" value={all.courtesies} />}
        </section>
        <section className={managementPanel}>
          <Typography variant="h2">Resultado parcial</Typography>
          <strong className={`block text-3xl ${result < 0 ? "text-danger" : ""}`}>{reais(result)}</strong>
          {incomplete && <small>Margem indisponível por falta de custos.</small>}
          {margin && <small>Margem parcial · {margin}</small>}
          <Amount label="Consumo menos retornos" value={all.ingredients} />
          <Amount label="Desperdício e perdas" value={all.waste} />
          <Amount label="Entregadores" value={all.couriers} />
          <Amount label="Total de custos registrados" value={costs(all)} />
          {after !== null && (all.fees !== 0 || all.unknownFees > 0) && <>
            <Amount label="Taxas de pagamento" value={all.fees!} />
            <Amount label="Resultado parcial após taxas" value={after} />
            {all.unknownFees > 0 && <small className="!text-warning">{all.unknownFees} recebimentos sem taxa cadastrada</small>}
          </>}
          <small>Receita líquida menos custos registrados na data de consumo, retorno, perda ou entrega.
            Estimativa de demonstração. Exclui insumos sem controle, salários, aluguel e impostos.</small>
        </section>
      </div>
      {report.payments && <Breakdown report={report.payments} />}
      {couriers.length > 0 && <section className={managementPanel + " mt-4"} aria-label="Pagamento por entregador">
        <Typography variant="h2">Pagamento por entregador</Typography>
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
  const { data, failed, current, problem } = useReport<FinanceReport>("/api/manager/finance?" + new URLSearchParams({ from, to }), online, refresh, orders)
  // The server refuses while this employee still has a drawer to count.
  return failed ? <Notice severity="error">{problem || "Falha ao consultar."} Toque em Atualizar painel para tentar novamente.</Notice>
    : data && current ? <Results report={data} />
    : <Loading>Consultando movimentações…</Loading>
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
      : view === "products" ? <ProductPanel from={from} to={to} before={previousOf({ from, to })} online={online} refresh={refresh} />
      : view === "peaks" ? <PeakPanel from={from} to={to} today={today} online={online} refresh={refresh} />
      : <ResultPanel from={from} to={to} refresh={refresh} />}
  </section>
}
