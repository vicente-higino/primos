import { useState } from "react"
import Button from "@mui/material/Button"
import { Dialog, Loaded, Panel, Submit } from "../financial/parts"
import { useLive } from "../live"
import type { Access } from "../permissions"
import { Notice } from "../Shell"
import { managementRow } from "../styles"
import { Field } from "../ui"
import { useReport } from "../useReport"
import { timeText } from "./hours"
import { useStoreCall } from "./useStoreCall"

export type Table = { id: number; name: string; code: string; archived: boolean; visit: { pin: string; openedAt: string; expiresAt: string; orders: number; blocked: boolean; calls: { id: number; kind: "help" | "bill"; at: string }[] } | null }
/** Tables that can order by QR code. Hidden while there are none. */
export function TableBoard({ access, live }: { access: Access; live: unknown }) {
  const { online } = useLive(), [refresh, setRefresh] = useState(0), { data } = useReport<Table[]>("/api/online/tables", online, refresh, live), call = useStoreCall(), tables = data?.filter(t => !t.archived) ?? []
  if (!tables.length) return null
  const send = (body: object) => void call.send("tables", body, () => setRefresh(n => n + 1))
  return <Panel title="Mesas"><div className="grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-3">{tables.map(t => <section key={t.id} aria-label={"Mesa " + t.name} className="grid content-start gap-2 rounded-md border border-solid border-rule p-3">
    <div className="flex items-baseline justify-between gap-2"><b className="text-[1.1rem]">Mesa {t.name}</b>{t.visit && <span>Código <strong className="text-[1.3rem] tracking-widest">{t.visit.pin}</strong></span>}</div>
    {t.visit ? <><span className="text-muted">Desde {timeText(Date.parse(t.visit.openedAt))} · {t.visit.orders} {t.visit.orders === 1 ? "pedido" : "pedidos"}</span>{t.visit.blocked && <b className="text-danger">Código bloqueado. Abra a mesa de novo.</b>}
      {t.visit.calls.map(c => <Button key={c.id} color="error" disabled={call.blocked || !access["online.accept"]} onClick={() => send({ action: "answer", id: c.id })}>{c.kind === "bill" ? "Pediu a conta" : "Chamou"} às {timeText(Date.parse(c.at))} · atendido</Button>)}{access["online.accept"] && <Button disabled={call.blocked} onClick={() => send({ action: "close", id: t.id })}>Fechar mesa</Button>}</>
      : access["online.accept"] && <Button disabled={call.blocked} onClick={() => send({ action: "open", id: t.id })}>Abrir mesa</Button>}</section>)}</div>{call.error && <Notice severity="error">{call.error}</Notice>}</Panel>
}
export function TableSettings({ show }: { show: (t: Table) => void }) {
  const { online } = useLive(), [refresh, setRefresh] = useState(0), report = useReport<Table[]>("/api/online/tables", online, refresh), call = useStoreCall(), [editing, setEditing] = useState<{ id: number | null; name: string }>(), done = () => { setEditing(undefined); setRefresh(n => n + 1) }
  return <Panel title="Mesas" action={<Button onClick={() => setEditing({ id: null, name: "" })}>Nova mesa</Button>}><Loaded {...report} what="mesas">{data => <>{data.map(t => <div key={t.id} className={managementRow}><b>Mesa {t.name}{t.archived && " · arquivada"}</b><span className="flex flex-wrap gap-2">{!t.archived && <Button onClick={() => show(t)}>QR code</Button>}<Button onClick={() => setEditing({ id: t.id, name: t.name })}>Renomear</Button><Button color={t.archived ? "inherit" : "error"} disabled={call.blocked} onClick={() => void call.send("tables", { action: "archive", id: t.id, archived: !t.archived }, done)}>{t.archived ? "Reativar" : "Arquivar"}</Button></span></div>)}{!data.length && <p>Nenhuma mesa cadastrada.</p>}</>}</Loaded>
    {editing && <Dialog title={editing.id === null ? "Nova mesa" : "Renomear mesa"} busy={call.busy} close={() => setEditing(undefined)}><form className="grid gap-4" onSubmit={e => { e.preventDefault(); void call.send("tables", { action: "save", ...editing }, done) }}><Field label="Nome ou número" required value={editing.name} input={{ maxLength: 30 }} onChange={e => setEditing({ ...editing, name: e.target.value })} /><Submit error={call.error} busy={call.busy} disabled={call.blocked || !editing.name.trim()} back={() => setEditing(undefined)}>Salvar mesa</Submit></form></Dialog>}</Panel>
}
