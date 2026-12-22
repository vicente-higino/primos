import Button from "@mui/material/Button"
import type { DraftSummary } from "./drafts"
import { Notice } from "./Shell"
import { typeLabels } from "./ticketLabels"

/** An unfinished order with its two ways out. An order whose submission is unconfirmed cannot be discarded. */
export default function DraftNotice({ draft, resume, discard, disabled, unconfirmed }: {
  draft: Omit<DraftSummary, "id" | "updatedAt"> & { updatedAt?: string }
  resume: () => void; discard: () => void; disabled: boolean; unconfirmed?: boolean
}) {
  const { customer, items, orderType, updatedAt } = draft
  const details = [customer.trim(), items + (items === 1 ? " item" : " itens"), typeLabels[orderType],
    updatedAt && new Date(updatedAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })].filter(Boolean).join(" · ")
  return <Notice severity="warning" action={<div className="flex flex-wrap gap-6">
    <Button variant="contained" color="primary" disabled={disabled && !unconfirmed} aria-label={"Continuar pedido · " + details} onClick={resume}>Continuar pedido</Button>
    {!unconfirmed && <Button color="error" disabled={disabled} aria-label={"Descartar · " + details} onClick={() => {
      if (window.confirm("Descartar o pedido não finalizado?\n" + details)) discard()
    }}>Descartar</Button>}
  </div>}>
    <strong>{unconfirmed ? "Envio não confirmado" : "Pedido não finalizado"}</strong> · {details}
  </Notice>
}
