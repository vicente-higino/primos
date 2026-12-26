import { useState } from "react"
import Button from "@mui/material/Button"
import { Loaded, Panel, ReasonForm } from "../financial/parts"
import SearchField from "../SearchField"
import { managementRow, rowActions } from "../styles"
import { ChoiceGroup, Empty } from "../ui"
import { query, useCommand, useCrm, useData } from "./context"
import { when } from "./customerParts"
import type { ReviewRow } from "./model"

export default function Reviews() {
  const { access, open } = useCrm(), [closed, setClosed] = useState(false), { data, failed, problem } = useData<ReviewRow[]>("reviews" + (closed ? "?closed=1" : "")), { busy, blocked, error, send } = useCommand(), [closing, setClosing] = useState<number>()
  return <Panel title="Casos a conferir">
    <ChoiceGroup label="Mostrar" className="mb-3" value={closed ? "closed" : "open"} change={v => { setClosed(v === "closed"); setClosing(undefined) }} options={[["open", "Abertos"], ["closed", "Conferidos"]]} />
    <Loaded what="casos" data={data} failed={failed} problem={problem}>{rows => rows.length ? <ul aria-label="Casos" className="m-0 list-none p-0">{rows.map(r => <li key={r.id} className={managementRow}>
      <div className="min-w-0 flex-[1_1_260px]"><b>{r.kind}{r.number && " · pedido #" + r.number}</b><span className="block">{r.detail}</span><small>{when(r.at)}{r.closedBy && ` · conferido por ${r.closedBy}: ${r.note}`}</small></div>
      <div className={rowActions}>
        {r.customerId !== null && access["customers.view"] && <Button onClick={() => open("people", { customer: r.customerId! })}>Ver {r.customer}</Button>}
        {!r.closedAt && (r.kind === "Indicação" ? <Button onClick={() => open("referrals")}>Decidir em Indicações</Button> : closing !== r.id && <Button onClick={() => setClosing(r.id)}>Marcar como conferido</Button>)}
      </div>
      {closing === r.id && <div className="w-full"><ReasonForm reasons={["Compras conferidas", "Cliente confirmou", "Nada errado"]} label="O que foi conferido" action="Concluir caso" danger={false} busy={busy} blocked={blocked} error={error} back={() => setClosing(undefined)} send={note => void send("closeReview", { id: r.id, note }, () => setClosing(undefined), "Caso conferido.")} /></div>}
    </li>)}</ul> : <Empty>{closed ? "Nenhum caso conferido." : "Nenhum caso aberto."}</Empty>}</Loaded>
  </Panel>
}

type EventRow = { id: number; actor: string; action: string; target: string; detail: string; at: string }
export function EventHistory() {
  const [search, setSearch] = useState(""), [cursors, setCursors] = useState<number[]>([]), before = cursors.at(-1)
  // Staff names and actions only: customers are named by number here, so the search may travel in the address.
  const { data, failed, problem } = useData<{ more: boolean; rows: EventRow[] }>("events?" + query({ search: search.trim(), before }))
  return <Panel title="Histórico de alterações">
    <SearchField label="Buscar ação ou pessoa da equipe" value={search} update={v => { setSearch(v); setCursors([]) }} />
    <Loaded what="histórico" data={data} failed={failed} problem={problem}>{page => <>
      {page.rows.length ? <ol aria-label="Alterações" className="m-0 mt-3 list-none p-0">{page.rows.map(e => <li key={e.id} className={managementRow}><div className="min-w-0"><b>{e.action}</b> · {e.target}{e.detail && <span className="block">{e.detail}</span>}<small>{when(e.at)} · {e.actor}</small></div></li>)}</ol> : <Empty>Nada registrado.</Empty>}
      <div className="mt-3 flex flex-wrap gap-3">{cursors.length > 0 && <Button onClick={() => setCursors(cursors.slice(0, -1))}>Mais recentes</Button>}{page.more && <Button onClick={() => setCursors([...cursors, page.rows.at(-1)!.id])}>Mais antigas</Button>}</div>
    </>}</Loaded>
  </Panel>
}
