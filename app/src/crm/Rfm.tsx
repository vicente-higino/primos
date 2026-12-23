import { useState } from "react"
import Button from "@mui/material/Button"
import { DataTable, Loaded, Panel, reais } from "../financial/parts"
import { Empty, FilterButton, FilterGroup } from "../ui"
import { useCrm, useData } from "./context"
import { plural } from "./customerParts"
import { rfmGroups, type RfmGroup, type RfmReport } from "./reports"

const shownRows = 100
export default function Rfm() {
  const { open } = useCrm(), { data, failed, problem } = useData<RfmReport>("rfm"), [group, setGroup] = useState<RfmGroup>()
  return <Panel title="Grupos de clientes"><Loaded what="grupos" data={data} failed={failed} problem={problem}>{r => {
    if (!r.enough) return <Empty>Poucos dados: {plural(r.customers, "cliente com compra", "clientes com compra")} de {r.limits.minimum} necessários.</Empty>
    const rows = r.rows.filter(x => !group || x.group === group)
    return <>
      <p>Últimos {r.limits.days} dias · recente até {r.limits.recent} dias · frequente a partir de {r.limits.often} compras · alto valor a partir de {reais(r.limits.spentCents)}</p>
      <DataTable label="Grupos" columns={[{ title: "Grupo" }, { title: "Clientes", end: true }, { title: "Vendas", end: true }]} rows={r.groups.map(g => ({ key: g.group, cells: [rfmGroups[g.group], g.customers, reais(g.netCents)] }))} />
      <FilterGroup label="Mostrar grupo" className="my-4">
        <FilterButton pressed={!group} onClick={() => setGroup(undefined)}>Todos</FilterButton>
        {r.groups.filter(g => g.customers).map(g => <FilterButton key={g.group} pressed={group === g.group} count={g.customers} onClick={() => setGroup(g.group)}>{rfmGroups[g.group]}</FilterButton>)}
      </FilterGroup>
      <ul aria-label="Clientes por grupo" className="m-0 list-none p-0">{rows.slice(0, shownRows).map(x => <li key={x.id} className="flex flex-wrap items-center justify-between gap-3 border-0 border-t border-solid border-rule py-2.5">
        <div className="min-w-0 flex-[1_1_260px]"><b>{x.name}</b> · {rfmGroups[x.group]}<small>{x.why}</small></div><b>{reais(x.monetary)}</b>
        <Button aria-label={"Abrir " + x.name} onClick={() => open("people", { customer: x.id })}>Abrir</Button></li>)}</ul>
      {rows.length > shownRows && <p>Mostrando os {shownRows} que mais gastaram.</p>}
    </>
  }}</Loaded></Panel>
}
