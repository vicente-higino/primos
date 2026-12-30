import { useState } from "react"
import { dateLabel } from "../finance"
import { DataTable, Loaded, Panel, percent, periodOf, type Period } from "../financial/parts"
import { Notice } from "../Shell"
import { Empty } from "../ui"
import { query, useCrm, useData } from "./context"
import { Figure, figures, PeriodPicker, plural } from "./customerParts"
import { mainWindow, secondRules, type ReturnRow, type SecondReport } from "./second"

const rate = (value: number | null) => value === null ? "Poucos dados" : percent(value)
function Returns({ title, name, rows }: { title: string; name: string; rows: ReturnRow[] }) {
  return <Panel title={title}>{rows.length ? <DataTable label={title} columns={[{ title: name }, { title: "Clientes", end: true }, { title: `Voltaram em ${mainWindow} dias`, end: true }]}
    rows={rows.map(r => ({ key: r.key, cells: [<>{r.name}{r.above && <small className="font-semibold text-ok!">Voltam mais que os outros</small>}</>, r.customers, `${r.returned} · ${rate(r.rate)}`] }))} /> : <Empty>Poucos dados: precisa de {secondRules.customers} clientes com {mainWindow} dias completos.</Empty>}</Panel>
}
/** From the first purchase to the second. */
export default function SecondPurchase() {
  const { lists } = useCrm(), [period, setPeriod] = useState<Period>(() => periodOf("quarter", lists.today)), { data, failed, problem, current } = useData<SecondReport>("second?" + query({ from: period.from, to: period.to }))
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
    <Panel><PeriodPicker value={period} change={setPeriod} /></Panel>
    <Loaded what="primeiras compras" data={data} failed={failed} problem={problem}>{r => <div className={`grid grid-cols-[minmax(0,1fr)] gap-4 ${current ? "" : "opacity-60"}`} aria-busy={!current}>
      <Panel title={`Primeira compra de ${dateLabel(r.from)} a ${dateLabel(r.to)}`}>
        <div className={figures}><Figure label="Primeira compra registrada" value={r.customers.toLocaleString("pt-BR")} /><Figure label="Já voltaram" value={r.again.toLocaleString("pt-BR")} /><Figure label="Ainda não voltaram" value={(r.customers - r.again).toLocaleString("pt-BR")} /><Figure label="Tempo comum até voltar" value={r.typicalDays === null ? "Poucos dados" : plural(Math.round(r.typicalDays), "dia", "dias")} /></div>
        {r.customers > 0 && <div className="mt-4"><DataTable label="Voltaram em até" columns={[{ title: "Voltaram em até" }, { title: "Clientes", end: true }, { title: "De quantos", end: true }, { title: "Conversão", end: true }, { title: "Prazo ainda correndo", end: true }]}
          rows={r.windows.map(w => ({ key: w.days, cells: [w.days + " dias", w.returned, w.customers, rate(w.rate), w.open || "—"] }))} /></div>}
        {r.unsure > 0 && <Notice severity="info">{plural(r.unsure, "cliente pode", "clientes podem")} já ter comprado antes de o Primos registrar os pedidos.</Notice>}
      </Panel>
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 min-[900px]:grid-cols-2">
        <Returns title="Produto da primeira compra" name="Produto" rows={r.products} />
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4"><Returns title="Canal da primeira compra" name="Canal" rows={r.sources} />
          <Panel title="Mais escolhidos na primeira compra">{r.chosen.length ? <DataTable label="Mais escolhidos" columns={[{ title: "Produto" }, { title: "Clientes", end: true }]} rows={r.chosen.map(c => ({ key: c.key, cells: [c.name, c.customers] }))} /> : <Empty>Nenhuma primeira compra.</Empty>}</Panel></div>
      </div>
      <small>Voltar é comprar em outro dia. O produto ou o canal acompanha o retorno, sem provar que é a causa.</small>
    </div>}</Loaded>
  </div>
}
