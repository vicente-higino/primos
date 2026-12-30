import { useState } from "react"
import Button from "@mui/material/Button"
import { download } from "../api"
import { dateLabel, validPeriod } from "../finance"
import { DataTable, Dialog, Line, Loaded, Panel, percent, periodOf, previousOf, reais, type Period, type PeriodName } from "../financial/parts"
import { formRow, metrics, rowActions } from "../styles"
import { Notice } from "../Shell"
import { ChoiceGroup, Empty, Field } from "../ui"
import { query, useCrm, useData } from "./context"
import type { OfferResult, Results as Report } from "./reports"

type By = "offer" | "campaign" | "coupon"
const periods = [["today", "Hoje"], ["week", "7 dias"], ["month", "Este mês"], ["last", "Mês passado"], ["quarter", "Trimestre"], ["custom", "Escolher"]] as const
const views = [["offer", "Por oferta"], ["campaign", "Por campanha"], ["coupon", "Por cupom"]] as const
const cost = (value: number | null) => value === null ? "Sem permissão" : reais(value)
const change = (now: number, before: number | undefined) => before ? ` · ${now >= before ? "+" : "−"}${percent(Math.abs(now - before) / before, 0)}` : ""
const isDay = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)

/** What customers did next, once each deadline was over for them. */
function AfterUse({ row: { after: a, repeat } }: { row: OfferResult }) {
  return <>{a.audience !== null && <Line label="No público da campanha hoje" value={a.audience} />}
    {a.windows.filter(w => w.days < 30).map(w => <Line key={w.days} label={`Voltaram em ${w.days} dias`} value={w.customers >= 5 ? `${w.returned} de ${w.customers} · ${percent(w.returned / w.customers, 0)}` : "Poucos dados"} />)}
    {repeat && <><Line label="Tempo médio até a próxima compra" value={a.nextDays === null ? "Poucos dados" : Math.round(a.nextDays) <= 1 ? "1 dia" : Math.round(a.nextDays) + " dias"} /><Line label="Voltaram em 30 dias sem outro benefício" value={`${a.plain} de ${repeat.returned}`} /></>}
    <Line label="Só compram com benefício, em 3 compras ou mais" value={a.onlyWithDiscount} /></>
}

function Details({ row: r, close }: { row: OfferResult; close: () => void }) {
  return <Dialog title={r.name} close={close}><div>
    <Line label="Pedidos" value={r.orders} /><Line label="Clientes identificados" value={r.customers} /><Line label="Primeira compra" value={r.newCustomers} /><Line label="Já compravam" value={r.customers - r.newCustomers} />
    <Line label="Itens sem desconto" value={reais(r.grossCents)} /><Line label="Descontos" value={reais(r.discountCents)} />{r.deliveryCents > 0 && <Line label="Descontos na entrega" value={reais(r.deliveryCents)} />}<Line label="Vendas associadas" value={reais(r.netCents)} strong /><Line label="Ticket médio" value={reais(r.ticketCents)} />
    <Line label="Ingredientes e embalagens" value={cost(r.ingredientsCents)} /><Line label="Taxas de pagamento" value={cost(r.feesCents)} /><Line label="Entregadores" value={cost(r.couriersCents)} /><Line label="Contribuição" value={r.contributionCents === null ? "Sem permissão" : `${reais(r.contributionCents)}${r.margin === null ? "" : " · " + percent(r.margin)}`} strong />
    {!!r.freeCostCents && <Line label="Ingredientes do que saiu de graça" value={reais(r.freeCostCents)} />}{r.missingCosts > 0 && <Line label="Pedidos sem custo completo" value={r.missingCosts} tone="text-warning" />}
    <Line label="Pontos usados" value={r.pointsUsed.toLocaleString("pt-BR")} /><Line label="Pontos dados" value={r.pointsGiven.toLocaleString("pt-BR")} /><Line label="Cashback usado" value={reais(r.cashbackUsed)} /><Line label="Cashback dado" value={reais(r.cashbackGiven)} />
    <Line label="Voltaram em 30 dias" value={r.repeat ? `${r.repeat.returned} de ${r.repeat.customers} · ${percent(r.repeat.returned / r.repeat.customers, 0)}` : "Poucos dados"} /><AfterUse row={r} />{r.budgetCents !== null && <Line label="Orçamento usado neste período" value={`${reais(r.discountCents + r.deliveryCents)} de ${reais(r.budgetCents)}`} />}
  </div></Dialog>
}

export default function Results() {
  const { lists, focus } = useCrm(), [by, setBy] = useState<By>(focus.by === "campaign" || focus.by === "coupon" ? focus.by : "offer")
  const [period, setPeriod] = useState<Period>(() => isDay(focus.from) && isDay(focus.to) && focus.to >= focus.from ? { choice: "custom", from: focus.from, to: focus.to } : periodOf("month", lists.today)), [chosen, setChosen] = useState<OfferResult>(), [fileIssue, setFileIssue] = useState("")
  const valid = validPeriod(period.from, period.to, lists.today), before = previousOf(period)
  const { data, failed, problem } = useData<Report>(valid ? "results?" + query({ from: period.from, to: period.to, by, compareFrom: before.from, compareTo: before.to }) : null)
  const save = (format: "csv" | "xlsx") => download("/api/crm/export/results?" + query({ from: period.from, to: period.to, by, format }), "resultados." + format).then(() => setFileIssue(""), () => setFileIssue("Não foi possível baixar o arquivo."))
  return <div className="grid min-w-0 gap-4">
    <Panel title="Resultados"><div className="grid gap-3"><ChoiceGroup label="Período" value={period.choice} options={periods} change={choice => setPeriod(choice === "custom" ? { ...period, choice } : periodOf(choice as PeriodName, lists.today))} />
      {period.choice === "custom" && <div className={formRow}><Field label="De" type="date" value={period.from} input={{ max: lists.today }} onChange={e => e.target.value && setPeriod({ ...period, from: e.target.value })} /><Field label="Até" type="date" value={period.to} input={{ max: lists.today }} onChange={e => e.target.value && setPeriod({ ...period, to: e.target.value })} /></div>}
      {!valid && <p role="alert" className="m-0! text-danger!">Escolha até 366 dias, sem datas futuras.</p>}<ChoiceGroup label="Ver" value={by} options={views} change={setBy} /></div></Panel>
    <Loaded what="resultados" data={data} failed={failed} problem={problem}>{r => <>
      <Panel title={`${dateLabel(r.from)} a ${dateLabel(r.to)}`}>
        <div className={metrics}><span>Pedidos com benefício<strong>{r.total.orders}{change(r.total.orders, r.previous?.orders)}</strong></span><span>Vendas associadas<strong>{reais(r.total.netCents)}{change(r.total.netCents, r.previous?.netCents)}</strong></span><span>Descontos<strong>{reais(r.total.discountCents + r.total.deliveryCents)}{change(r.total.discountCents + r.total.deliveryCents, r.previous?.discountCents)}</strong></span><span>Cashback usado<strong>{reais(r.total.cashbackUsed)}</strong></span><span>Contribuição<strong>{r.total.contributionCents === null ? "Sem permissão" : reais(r.total.contributionCents)}</strong></span></div>
        {r.total.contributionCents !== null && r.total.missingCosts > 0 && <Notice severity="warning">{r.total.missingCosts === 1 ? "1 pedido sem custo completo" : r.total.missingCosts + " pedidos sem custo completo"}. A contribuição real é menor.</Notice>}
        {r.previous && <small>Variação sobre {dateLabel(before.from)} a {dateLabel(before.to)}.</small>}
        <div className="mt-4"><Line label="Ticket médio com benefício" value={r.others.benefitTicketCents === null ? "Poucos dados" : reais(r.others.benefitTicketCents)} /><Line label={`Ticket médio de ${r.others.orders} pedidos parecidos sem benefício`} value={r.others.ticketCents === null ? "Poucos dados" : reais(r.others.ticketCents)} />{r.others.margin !== null && <Line label="Margem dos pedidos parecidos" value={percent(r.others.margin)} />}</div>
        <small>Vendas associadas usaram a oferta. Parte delas aconteceria sem o desconto.</small></Panel>
      <Panel title={views.find(([key]) => key === by)![1]} action={r.rows.length > 0 && <div className={rowActions}><Button onClick={() => void save("csv")}>Baixar CSV</Button><Button onClick={() => void save("xlsx")}>Baixar Excel</Button></div>}>
        {fileIssue && <p role="alert" className="text-danger!">{fileIssue}</p>}
        {r.rows.length ? <DataTable label="Resultados das ofertas" open={key => setChosen(r.rows.find(x => x.key === key))} columns={[{ title: "Oferta" }, { title: "Pedidos", end: true }, { title: "Clientes", end: true }, { title: "Descontos", end: true }, { title: "Vendas associadas", end: true }, { title: "Contribuição", end: true }, { title: "Margem", end: true }]}
          rows={r.rows.map(x => ({ key: x.key, cells: [x.name, x.orders, x.customers, reais(x.discountCents + x.deliveryCents + x.cashbackUsed), reais(x.netCents), x.contributionCents === null ? "—" : <>{x.missingCosts > 0 && "até "}{reais(x.contributionCents)}</>, percent(x.margin)] }))} /> : <Empty>Nenhum pedido pago com benefício neste período.</Empty>}</Panel>
      <Panel title="Saldo em aberto com clientes"><Line label="Cashback disponível" value={reais(r.promise.cashbackCents)} />{r.promise.pendingCents > 0 && <Line label="Cashback a liberar" value={reais(r.promise.pendingCents)} />}<Line label="Pontos" value={r.promise.points.toLocaleString("pt-BR")} /></Panel>
    </>}</Loaded>
    {chosen && <Details row={chosen} close={() => setChosen(undefined)} />}
  </div>
}
