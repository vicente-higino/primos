import { useState } from "react"
import { request } from "./api"
import type { Menu } from "./catalog"
import { cents, methods } from "./cash"
import { openDialog } from "./dialog"
import type { RestaurantOrder } from "./domain"
import { MenuPicker } from "./MenuPicker"
import { draftTotal, previewLine } from "./recipes"
import { money } from "./ticketLabels"
import { reviewOrder } from "./review"
import { TicketLine } from "./Ingredients"

const labels = { edit: "Editar pedido", cancel: "Cancelar pedido", refund: "Reembolsar" }
export type CorrectionAction = keyof typeof labels
export type Correct = (order: RestaurantOrder, action: CorrectionAction) => void

export function OrderCorrection({ action, order, menu, newId, shiftId, online, close, deliveryOnly }: {
  deliveryOnly: boolean
  action: CorrectionAction; order: RestaurantOrder; menu: Menu; newId: () => string; shiftId?: number
  online: boolean; close: (done?: boolean) => void
}) {
  const [initial] = useState(() => ({ ...reviewOrder(order, menu, newId, true), version: menu.version }))
  const [lines, setLines] = useState(initial.lines)
  const [review, setReview] = useState(action !== "edit")
  const [reason, setReason] = useState("")
  const [amount, setAmount] = useState("")
  const [confirmed, setConfirmed] = useState(false)
  const [error, setError] = useState("")
  const [saving, setSaving] = useState(false)
  const fee = order.delivery?.fee ?? 0
  const total = action === "cancel" ? 0 : action === "refund" ? order.total
    : Math.round((draftTotal(lines, initial.items) + fee) * 100) / 100
  const refund = action === "refund" ? (cents(amount) ?? 0) / 100
    : order.receipt ? Math.round((order.total - total) * 100) / 100 : 0
  const issue = !online ? "Aguarde a conexão." : action === "edit" && menu.version !== initial.version
    ? "O cardápio mudou. Feche e abra novamente."
    : refund < 0 ? "Estorne o pagamento no caixa antes de aumentar o total."
    : refund > 0 && deliveryOnly ? "Faça esta alteração no Caixa para registrar a devolução."
    : refund > 0 && !shiftId ? "Abra o caixa antes de reembolsar."
    : refund > (order.receipt?.remaining ?? 0) ? "Valor acima do saldo." : ""

  async function save() {
    if (saving) return
    setSaving(true)
    try {
      await request("/api/corrections", { method: "POST", body: JSON.stringify({
        orderId: order.id, revision: order.revision, deliveryVersion: order.delivery?.version ?? null,
        status: order.status, paymentId: order.receipt?.id ?? null, reason, action, shiftId, amount, confirmed,
        order: action !== "edit" ? undefined : { id: order.id, source: order.source, customer: order.customer,
          orderType: order.orderType, createdAt: order.createdAt, promisedAt: order.promisedAt, status: "new",
          menuVersion: initial.version, total, lines: lines.map(l => ({ ...l, stations: previewLine(l, initial.items).stations })) },
      }) })
      close(true)
    } catch (e) { setError(e instanceof Error ? e.message : "Falha ao registrar.") }
    finally { setSaving(false) }
  }
  const history = <><p>Original · #{order.number} · {order.customer} · {money(order.total)}</p>
    {order.delivery && <p>{order.delivery.address} · Taxa de entrega {money(fee)}</p>}
    <ul>{order.lines.map(l => <TicketLine demo={order.id.startsWith("demo-")} key={l.id} line={l} />)}</ul>
    {initial.warnings.map((w,i) => <p className="late" key={i}>{w}</p>)}</>
  return <dialog ref={openDialog} aria-labelledby={review ? "review-title" : "new-title"}
    className={review ? "review" : "order-workspace"} onCancel={e => saving ? e.preventDefault() : close()}>
    {!review ? <form className="new-order-modal" onKeyDown={e => {
      if (e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault()
    }} onSubmit={e => { e.preventDefault(); setReview(true); setConfirmed(false); setError("") }}>
      <MenuPicker title={"Editar pedido #" + order.number} submitLabel="Revisar correção" lines={lines} menuItems={initial.items}
        summary={"#" + order.number + " · " + order.customer + " · " + money(order.total)} summaryAction="Ver original" fee={order.delivery ? fee : null}
        notice={initial.warnings.length ? <p className="late">Confira itens e opções em Dados antes de salvar.</p> : null}
        newId={newId} update={setLines} total={total} issue="" saving={false} blocked={!online} close={() => close()}>
        {history}
      </MenuPicker>
    </form> : <div className="review-content">
      <h2 id="review-title" tabIndex={-1} autoFocus>{labels[action]} #{order.number}</h2>
      {action === "edit" ? <>
        <strong>{money(order.total)} → {money(total)} · preços atuais</strong>
        <ul>{lines.map(l => <TicketLine demo={false} key={l.id} line={{ ...l, ...previewLine(l, initial.items) }} />)}</ul>
        {initial.warnings.length > 0 && history}
        {order.status === "preparing" && <p role="alert">As estações afetadas vão conferir o preparo novamente.</p>}
        {order.status === "ready" && <p role="alert">O pedido voltará ao preparo. Confira as alterações com a cozinha antes de embalar novamente.</p>}
      </> : action === "cancel" ? <>
        <strong>{money(order.total)} → {money(0)}</strong>
        <p>O pedido sairá das filas de preparo e entrega. Avise a equipe.</p>
      </> : <label className="field-label">Valor a devolver · até {money(order.receipt?.remaining ?? 0)}
        <input inputMode="decimal" value={amount} onChange={e => { setAmount(e.target.value); setConfirmed(false) }} /></label>}
      <label className="field-label">Motivo<input maxLength={240} value={reason} onChange={e => setReason(e.target.value)} /></label>
      {issue && <p role="alert" className="late">{issue}</p>}
      {refund > 0 && order.receipt && !issue && <label className="check-action">
        <input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />
        Já devolvi {money(refund)} via {methods[order.receipt.method]}. Registrar no turno #{shiftId} sem movimentar o banco.
      </label>}
      {error && <p role="alert" className="late">{error}</p>}
      <div className="action-line">
        <button disabled={saving} onClick={() => action === "edit" ? setReview(false) : close()}>Voltar</button>
        <button className={action === "edit" ? "primary" : "caution"} onClick={save}
          disabled={saving || !reason.trim() || !!issue || (refund > 0 && !confirmed) || (action === "refund" && !refund)}>
          {saving ? "Registrando…" : action === "cancel" ? "Confirmar cancelamento" : action === "refund" ? "Registrar reembolso" : "Salvar correção"}
        </button>
      </div>
    </div>}
  </dialog>
}
