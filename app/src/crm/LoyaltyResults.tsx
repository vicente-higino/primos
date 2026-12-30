import { useState } from "react"
import { DataTable, Line, Loaded, Panel, percent, periodOf, reais, type Period } from "../financial/parts"
import { Notice } from "../Shell"
import { Empty } from "../ui"
import { query, useCrm, useData } from "./context"
import { Figure, figures, PeriodPicker, plural } from "./customerParts"
import type { Flow, LoyaltyResults as Report, Side } from "./reports"

const few = "Poucos dados", names = { points: "Pontos", cashback: "Cashback", stamps: "Selos" } as const
const show = (f: Flow, n: number) => f.currency === "cashback" ? reais(n) : n.toLocaleString("pt-BR")
const waited = (days: number | null) => days === null ? few : days < 1 ? "menos de 1 dia" : plural(Math.round(days), "dia", "dias")
/** What the programs gave and what came of it. */
export default function LoyaltyResults() {
  const { access, lists } = useCrm(), [period, setPeriod] = useState<Period>(() => periodOf("quarter", lists.today)), { data, failed, problem, current } = useData<Report>("loyalty?" + query({ from: period.from, to: period.to })), costs = access["finance.costs"] || access["finance.results"]
  const sides: [string, (s: Side) => string][] = [["Clientes que compraram", s => s.customers.toLocaleString("pt-BR")], ["Ticket médio", s => s.ticketCents === null ? few : reais(s.ticketCents)], ["Pedidos por cliente", s => s.frequency === null ? few : s.frequency.toLocaleString("pt-BR", { maximumFractionDigits: 1 })], ["Compraram mais de uma vez", s => s.repeatRate === null ? few : percent(s.repeatRate)], ["Intervalo mais comum", s => s.medianDays === null ? few : plural(s.medianDays, "dia", "dias")]]
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
    <Panel><PeriodPicker value={period} change={setPeriod} /></Panel>
    <Loaded what="resultados" data={data} failed={failed} problem={problem}>{r => !r.participants && !r.flows.length ? <Panel><Empty>Nenhum cliente na fidelidade neste período.</Empty></Panel> : <div className={`grid grid-cols-[minmax(0,1fr)] gap-4 ${current ? "" : "opacity-60"}`} aria-busy={!current}>
      <Panel title="Participação"><div className={figures}><Figure label="Participam" value={r.participants.toLocaleString("pt-BR")} /><Figure label="Usaram um benefício" value={r.using.toLocaleString("pt-BR")} />
        <Figure label="Voltaram 30 dias após a recompensa" value={r.after.rate === null ? few : percent(r.after.rate)} detail={`${r.after.returned} de ${r.after.customers}${r.closed ? "" : " com prazo completo"}`} /><Figure label="Da recompensa recebida ao uso" value={waited(r.rewards.days)} /></div></Panel>
      <Panel title="Benefícios dados e usados">{r.flows.length ? <DataTable label="Benefícios dados e usados" columns={[{ title: "Programa" }, { title: "Dados", end: true }, { title: "Usados", end: true }, { title: "Vencidos", end: true }, { title: "Em aberto hoje", end: true }, { title: "Até usar", end: true }]} rows={r.flows.map(f => ({ key: f.currency, cells: [names[f.currency], show(f, f.earned), show(f, f.redeemed), show(f, f.expired), show(f, f.open), f.currency === "stamps" ? "—" : waited(f.days)] }))} /> : <Empty>Nenhum ponto, cashback ou selo.</Empty>}
        <div className="mt-4"><Line label="Recompensas dadas" value={r.rewards.given} /><Line label="Recompensas usadas" value={r.rewards.used} /><Line label="Recompensas vencidas" value={r.rewards.expired} /><Line label="Recompensas em aberto hoje" value={r.rewards.open} /><Line label="Preço do que as recompensas deram" value={reais(r.rewards.cents)} strong />
          {costs && r.rewards.costCents !== null && <Line label="Ingredientes das recompensas" value={(r.rewards.missingCosts ? "pelo menos " : "") + reais(r.rewards.costCents)} />}</div>
        {costs && r.rewards.missingCosts > 0 && <Notice severity="warning">{plural(r.rewards.missingCosts, "pedido", "pedidos")} com recompensa sem custo completo.</Notice>}
        <small>O que está em aberto é uma promessa. Só vira desconto quando é usado.</small></Panel>
      <Panel title="Participantes e outros clientes"><DataTable label="Participantes e outros clientes" columns={[{ title: "No período" }, { title: "Já participavam", end: true }, { title: "Não participavam", end: true }]} rows={sides.map(([label, value]) => ({ key: label, cells: [label, value(r.inside), value(r.outside)] }))} />
        <small>Os dois grupos já podiam ser diferentes antes da fidelidade. A diferença não prova efeito do programa.</small></Panel>
    </div>}</Loaded>
  </div>
}
