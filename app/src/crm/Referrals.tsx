import { useState } from "react"
import Button from "@mui/material/Button"
import { Loaded, Panel, ReasonForm } from "../financial/parts"
import { managementRow, rowActions } from "../styles"
import { Empty, FilterButton, FilterGroup } from "../ui"
import { useCommand, useCrm, useData } from "./context"
import { when } from "./customerParts"

const states = { waiting: "Aguardando compra", review: "A conferir", rewarded: "Premiada", refused: "Recusada", reversed: "Desfeita" } as const
type State = keyof typeof states
type Row = { id: number; referrerId: number; referrer: string; referredId: number; referred: string; state: State; detail: string; at: string; decidedBy: string | null }

export default function Referrals() {
  const { access, open } = useCrm(), { data, failed, problem } = useData<{ rows: Row[]; totals: Partial<Record<State, number>> }>("referrals"), { busy, blocked, error, send } = useCommand()
  const [state, setState] = useState<State>(), [deciding, setDeciding] = useState<{ id: number; approve: boolean }>()
  return <Panel title="Indicações"><Loaded what="indicações" data={data} failed={failed} problem={problem}>{({ rows, totals }) => {
    const shown = rows.filter(r => !state || r.state === state)
    return <>
      <FilterGroup label="Situação" className="mb-3"><FilterButton pressed={!state} onClick={() => setState(undefined)}>Todas</FilterButton>{(Object.keys(states) as State[]).filter(s => totals[s]).map(s => <FilterButton key={s} pressed={state === s} count={totals[s]} onClick={() => setState(s)}>{states[s]}</FilterButton>)}</FilterGroup>
      {shown.length ? <ul aria-label="Indicações" className="m-0 list-none p-0">{shown.map(r => <li key={r.id} className={managementRow}>
        <div className="min-w-0 flex-[1_1_260px]"><b>{r.referrer}</b> indicou <b>{r.referred}</b><small>{states[r.state]} · {when(r.at)}{r.decidedBy && r.decidedBy !== "sistema" && " · " + r.decidedBy}</small>{r.detail && <span className="block">{r.detail}</span>}</div>
        <div className={rowActions}><Button onClick={() => open("people", { customer: r.referrerId })}>Ver quem indicou</Button><Button onClick={() => open("people", { customer: r.referredId })}>Ver quem chegou</Button>
          {r.state === "review" && access["crm.review"] && deciding?.id !== r.id && <><Button color="success" onClick={() => setDeciding({ id: r.id, approve: true })}>Aprovar</Button><Button color="error" onClick={() => setDeciding({ id: r.id, approve: false })}>Recusar</Button></>}</div>
        {deciding?.id === r.id && <div className="w-full"><ReasonForm key={String(deciding.approve)} reasons={deciding.approve ? ["Compra conferida", "Cliente confirmou"] : ["Mesma pessoa", "Já era cliente", "Sem compra"]} action={deciding.approve ? "Aprovar indicação" : "Recusar indicação"} danger={!deciding.approve} busy={busy} blocked={blocked} error={error} back={() => setDeciding(undefined)} send={reason => void send("decideReferral", { ...deciding, reason }, () => setDeciding(undefined), deciding.approve ? "Indicação aprovada." : "Indicação recusada.")} /></div>}
      </li>)}</ul> : <Empty>Nenhuma indicação.</Empty>}
    </>
  }}</Loaded></Panel>
}
