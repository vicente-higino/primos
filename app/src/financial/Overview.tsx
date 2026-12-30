import Button from "@mui/material/Button"
import { dateLabel } from "../finance"
import { useLive } from "../live"
import type { Access } from "../permissions"
import { managementPanel, managementRow } from "../styles"
import { useReport } from "../useReport"
import { useData, useFinance, type Focus, type Section } from "./context"
import { monthName } from "./model"
import { alertTargets } from "./Office"
import { BalanceChart, Gaps, Line, Loaded, Panel, percent, reais } from "./parts"
import type { Alert, Overview as View } from "./reports"
import { ProfitSummary } from "./Profit"
import { TargetLine } from "./Results"

const tones = { danger: "border-danger text-danger", warning: "border-warning text-warning", info: "border-info text-info" } as const
function Alerts({ list, go }: { list: Alert[]; go: (link: Alert["link"]) => void }) {
  return <ul className="m-0 grid list-none gap-2 p-0" aria-label="O que precisa de atenção">{list.map(a => <li key={a.key}><Button className={`w-full justify-between gap-4 border-0! border-s-4! bg-white text-left ${tones[a.tone]}`} style={{ borderInlineStartStyle: "solid" }} onClick={() => go(a.link)}><span className="min-w-0">{a.text}</span>{a.cents !== undefined && <b className="whitespace-nowrap">{reais(a.cents)}</b>}</Button></li>)}</ul>
}

/** The owner's day: what needs an answer first, then money, then the month. */
export default function Overview() {
  const { open, leave, access, refresh } = useFinance(), { data, failed, problem } = useData<View>("overview"), go = (link: Alert["link"]) => { const target = alertTargets[link]; if (typeof target === "string") leave(target); else open(target.section, target.focus) }
  return <Loaded what="resumo" data={data} failed={failed} problem={problem}>{v => <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
    {v.alerts.length > 0 && <Alerts list={v.alerts} go={go} />}
    <div className="grid gap-4 min-[761px]:grid-cols-2">
      <Panel title="Dinheiro">{v.funds !== null ? <><strong className={`block text-3xl ${v.funds < 0 ? "text-danger" : ""}`}>{reais(v.funds)}</strong><small>Disponível hoje{v.missingAccounts > 0 && ` · ${v.missingAccounts} sem saldo inicial`}</small></> : v.missingAccounts > 0 && <><p className="mt-0!">Nenhuma conta com saldo inicial.</p><Button onClick={() => open("accounts")}>Informar saldos</Button></>}
        <div className="mt-3"><Line label="A pagar vencido" value={reais(v.payable.overdue.cents)} tone={v.payable.overdue.count ? "text-danger" : ""} /><Line label="A pagar em 7 dias" value={reais(v.payable.week.cents)} /><Line label="A receber em 7 dias" value={reais(v.receivable.week.cents)} />{v.credit && (v.credit.total > 0 || v.credit.overdue > 0) && <Line label="Fiado em aberto" value={reais(v.credit.total)} />}{v.flow?.lowest && <Line label={`Menor saldo em 30 dias · ${dateLabel(v.flow.lowest.day)}`} value={reais(v.flow.lowest.balance)} tone={v.flow.lowest.balance < 0 ? "text-danger" : ""} />}</div></Panel>
      <Panel title="Vendas"><strong className="block text-3xl">{reais(v.salesMonth)}</strong><small className="first-letter:uppercase">{monthName(v.month)}, líquido de devoluções</small><div className="mt-3">{v.salesToday !== null && <Line label="Hoje" value={reais(v.salesToday)} />}{v.totals && <><Line label="CMV" value={v.totals.cmv ? `${reais(v.totals.cmv)} · ${percent(v.cmvPercent)}` : "Sem dados"} /><Line label="Margem de contribuição" value={reais(v.totals.contribution)} /><Line label="Despesas fixas e pessoal" value={reais(v.totals.fixed)} /><Line label="Resultado até agora" value={reais(v.totals.result)} strong tone={v.totals.result < 0 ? "text-danger" : ""} /></>}</div>{!v.totals && !!v.cmvPercent && <Line label="CMV" value={percent(v.cmvPercent)} />}</Panel>
    </div>
    <ProfitSummary access={access} refresh={refresh} open={open} />
    {v.gaps && <Gaps gaps={{ ...v.gaps, openPeriod: false }} />}
    {v.flow && v.flow.days.length > 1 && <Panel title="Próximos 30 dias" action={<Button onClick={() => open("flow")}>Ver fluxo de caixa</Button>}><BalanceChart days={v.flow.days} today={v.today} /></Panel>}
    {v.goals.length > 0 && <Panel title="Metas do mês" action={<Button onClick={() => open("budget")}>Ver metas</Button>}>{v.goals.slice(0, 5).map(g => <TargetLine key={g.kind + g.ref} row={g} />)}</Panel>}
  </div>}</Loaded>
}

/** Three figures and the urgent warnings in Gestão → Hoje. The rest stays in Financeiro. */
export function FinanceSummary({ access, refresh, open }: { access: Access; refresh: number; open: (section: Section, focus?: Focus) => void }) {
  const { online, orders } = useLive(), { data } = useReport<View>("/api/financial/overview", online && access["finance.view"], refresh, orders)
  if (!data) return null
  const urgent = data.alerts.filter(a => a.tone !== "info").slice(0, 3)
  return <section aria-label="Financeiro hoje" className={managementPanel + " mb-5"}><div className={managementRow}><h2 className="m-0 text-[1.5rem] font-bold">Financeiro</h2><Button onClick={() => open("overview")}>Abrir Financeiro</Button></div>
    <div className={managementRow}>{data.funds !== null && <span>Disponível <b>{reais(data.funds)}</b></span>}<span>A pagar em 7 dias <b>{reais(data.payable.week.cents)}</b></span><span>A receber em 7 dias <b>{reais(data.receivable.week.cents)}</b></span></div>
    {urgent.length > 0 && <Alerts list={urgent} go={link => { const target = alertTargets[link]; if (typeof target !== "string") open(target.section, target.focus); else open("overview") }} />}</section>
}
