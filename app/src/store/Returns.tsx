import { useState } from "react"
import Button from "@mui/material/Button"
import { Dialog, Line, Panel, reais } from "../financial/parts"
import { rowActions } from "../styles"
import type { PixReturn } from "./admin"
import type { useStoreCall } from "./useStoreCall"

const stamp = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }), at = (t: string) => stamp.format(new Date(t))

/** Pix that arrived and pays for nothing, and refunds that did not go through. Nothing goes back without this decision. */
export default function Returns({ rows, call, refresh }: { rows: PixReturn[]; call: ReturnType<typeof useStoreCall>; refresh: () => void }) {
  const [asking, setAsking] = useState<{ row: PixReturn; send: boolean }>(), row = asking?.row, close = () => { setAsking(undefined); refresh() }
  return <Panel title="Pagamentos para devolver">{rows.map(r => <section key={r.kind + r.id} aria-label={"Pagamento do pedido " + r.number} className="grid gap-2 border-0 border-t border-solid border-rule py-3">
    <div className="flex flex-wrap items-baseline justify-between gap-3"><b>{r.number} · {r.customer}</b><strong className="text-[1.15rem]">{reais(r.cents)}</strong></div>
    <p>{r.reason} · {at(r.at)}</p>{r.reference && <p className="text-muted [overflow-wrap:anywhere]">Operação {r.reference}</p>}
    <div className="flex flex-wrap items-center gap-3">{r.send && <Button variant="contained" color="primary" disabled={call.blocked} onClick={() => setAsking({ row: r, send: true })}>Devolver {reais(r.cents)}</Button>}<Button className="ml-auto" disabled={call.blocked} onClick={() => setAsking({ row: r, send: false })}>Já resolvi fora do Primos</Button></div></section>)}
    {asking && row && <Dialog title={asking.send ? "Devolver este pagamento?" : "Marcar como resolvido?"} busy={call.busy} close={close}><div className="grid gap-4"><Line label="Pedido" value={row.number + " · " + row.customer} /><Line label="Valor" value={reais(row.cents)} />
      <p>{asking.send ? "O Mercado Pago devolve o valor para a conta ou o cartão de quem pagou." : "Nenhum valor será enviado pelo Primos."}</p>{call.error && <p role="alert" className="text-danger">{call.error}</p>}
      <div className={rowActions}><Button disabled={call.busy} onClick={close}>Voltar</Button><Button variant="contained" color="primary" disabled={call.blocked} onClick={() => void call.send("pix-return", { kind: row.kind, id: row.id, send: asking.send }, close)}>{asking.send ? "Devolver " + reais(row.cents) : "Marcar como resolvido"}</Button></div></div></Dialog>}</Panel>
}
