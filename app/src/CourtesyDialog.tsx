import { useRef, useState } from "react"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { ApiError, requestId, sendOnce } from "./api"
import { amountDue, cents } from "./cash"
import type { RestaurantOrder } from "./domain"
import { useLive } from "./live"
import { ledgerLine, modalHeading } from "./styles"
import { money } from "./ticketLabels"
import ReasonField from "./ReasonField"
import { CloseButton, Field, FilterButton, FilterGroup, Modal } from "./ui"

const giftReasons = ["Atraso", "Erro no pedido", "Cliente fiel", "Aniversário"]
const undoReasons = ["Dada por engano", "Cliente vai pagar"]
const typed = (units: number) => (units / 100).toFixed(2).replace(".", ",")

/** Gives away part or all of an order's balance, or takes that back. Never recorded as a payment. */
export default function CourtesyDialog({ order, allowed, close }: { order: RestaurantOrder; allowed: boolean; close: (message?: string) => void }) {
  const { online } = useLive()
  const undo = !!order.courtesy
  const due = Math.round(amountDue(order) * 100)
  // A door collection charges the whole total, so only the whole order can be given.
  const whole = !!order.delivery && order.delivery.collection !== "prepaid"
  const [amount, setAmount] = useState(typed(due))
  const [reason, setReason] = useState("")
  const [approver, setApprover] = useState("")
  const [pin, setPin] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const attempt = useRef<{ id: string; body: string }>(undefined)
  const units = cents(amount)
  const invalid = !undo && (units === null || units <= 0 || units > due)
  const shown = undo ? Math.round(order.courtesy! * 100) : units ?? 0
  async function save() {
    setBusy(true)
    setError("")
    const command = { orderId: order.id, revision: order.revision ?? 0, reason: reason.trim(),
      ...(undo ? { action: "revoke" } : { action: "grant", amountCents: units, expectedDueCents: due }) }
    const body = JSON.stringify(command)
    // The same gift sent again after a lost answer keeps its id.
    if (attempt.current?.body !== body) attempt.current = { id: requestId(), body }
    try {
      await sendOnce("/api/courtesies", attempt.current.id, { ...command, approval: allowed ? undefined : { login: approver.trim().toLowerCase(), pin } })
      close((undo ? "Cortesia desfeita · #" : "Cortesia registrada · #") + order.number + " · " + money(shown / 100))
    } catch (reason) {
      setPin("")
      setError(reason instanceof ApiError ? reason.message : "Sem resposta do servidor. Confirme de novo: a cortesia não será duplicada.")
    } finally { setBusy(false) }
  }
  return <Modal aria-labelledby="courtesy-title" onCancel={e => busy ? e.preventDefault() : close()}>
    <form className="grid gap-4" onSubmit={e => { e.preventDefault(); void save() }}>
      <div className={modalHeading}>
        <Typography variant="h2" id="courtesy-title">{undo ? "Desfazer cortesia" : "Cortesia"} · #{order.number}</Typography>
        <CloseButton disabled={busy} onClick={() => close()} />
      </div>
      <div>
        <div className={ledgerLine}><span>Total do pedido</span><b>{money(order.total)}</b></div>
        {undo ? <div className={ledgerLine}><span>Volta a ser cobrado</span><b>{money(order.courtesy!)}</b></div>
          : <div className={ledgerLine}><span>Saldo a receber</span><b>{money(due / 100)}</b></div>}
      </div>
      {!undo && <Field label="Valor da cortesia (R$)" value={amount} readOnly={whole} onChange={e => setAmount(e.target.value)} input={{ inputMode: "decimal", maxLength: 15 }} error={invalid}
        hint={invalid ? "Informe até " + money(due / 100) + "." : whole ? "Para dar só uma parte, mude o recebimento para o caixa." : units !== due && "Fica a receber " + money((due - (units ?? 0)) / 100)} />}
      {!undo && !whole && due > 1 && <FilterGroup label="Preencher cortesia" className="grid grid-cols-2">
        {([["Tudo", due], ["Metade", Math.ceil(due / 2)]] as const).map(([name, part]) =>
          <FilterButton key={name} type="button" pressed={units === part} onClick={() => setAmount(typed(part))}>{name}</FilterButton>)}
      </FilterGroup>}
      <ReasonField reasons={undo ? undoReasons : giftReasons} value={reason} change={setReason} />
      {!allowed && <fieldset className="m-0 grid min-w-0 gap-3 border-0 border-t border-solid border-rule p-0 pt-3">
        <legend className="float-left mb-1 w-full font-bold">Aprovação no balcão</legend>
        <Field label="Usuário de quem aprova" autoComplete="off" value={approver} input={{ autoCapitalize: "none", spellCheck: false, maxLength: 32 }} onChange={e => setApprover(e.target.value)} />
        <Field label="PIN" type="password" autoComplete="off" value={pin} input={{ inputMode: "numeric", pattern: "[0-9]*", maxLength: 8 }}
          onChange={e => setPin(e.target.value.replace(/\D/g, "").slice(0, 8))} />
      </fieldset>}
      {error && <p role="alert" className="text-danger">{error}</p>}
      <Button type="submit" variant="contained" color="primary" disabled={busy || !online || invalid || !reason.trim() || (!allowed && (!approver.trim() || pin.length < 4))}>
        {busy ? "Registrando…" : (undo ? "Desfazer cortesia" : "Dar cortesia") + " · " + money(shown / 100)}</Button>
    </form>
  </Modal>
}
