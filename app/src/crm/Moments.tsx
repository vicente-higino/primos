import Button from "@mui/material/Button"
import { Loaded, Panel } from "../financial/parts"
import { managementRow, rowActions } from "../styles"
import { Empty } from "../ui"
import { useCrm, useData } from "./context"
import { plural } from "./customerParts"
import type { GroupKey, LifeCount } from "./groups"

const urgent: GroupKey[] = ["late", "far", "falling", "less", "waiting", "expiring"]
function Rows({ rows, segments }: { rows: LifeCount[]; segments?: boolean }) {
  const { access, open } = useCrm()
  return <ul className="m-0 list-none p-0">{rows.map(g => <li key={g.key} className={managementRow}>
    <div className="min-w-0 flex-[1_1_280px]"><b>{g.label}</b><small>{g.why}</small></div>
    <b>{plural(g.customers, "cliente", "clientes")}</b>
    <div className={rowActions}>{g.customers > 0 && <Button aria-label={"Ver clientes: " + g.label} onClick={() => open("people", { group: g.key })}>Ver clientes</Button>}
      {segments && (access["customers.edit"] || access["campaigns.manage"]) && <Button aria-label={"Criar segmento: " + g.label} onClick={() => open("segments", { group: g.key })}>Criar segmento</Button>}</div>
  </li>)}</ul>
}
/** Today's customers who may need something, whatever the period chosen above. */
export function Attention() {
  const { data, failed, problem } = useData<LifeCount[]>("groups")
  return <Panel title="Precisam de atenção hoje"><Loaded what="clientes" data={data} failed={failed} problem={problem}>{all => { const rows = all.filter(g => urgent.includes(g.key) && g.customers > 0); return rows.length ? <Rows rows={rows} /> : <Empty>Ninguém precisa de atenção.</Empty> }}</Loaded></Panel>
}
/** Every moment, with its rule. A customer may be in more than one. */
export function Moments() {
  const { data, failed, problem } = useData<LifeCount[]>("groups")
  return <Panel title="Momentos dos clientes"><Loaded what="momentos" data={data} failed={failed} problem={problem}>{rows => <><p>Um cliente pode estar em mais de um.</p><Rows rows={rows} segments /></>}</Loaded></Panel>
}
