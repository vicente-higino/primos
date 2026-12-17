import { useState } from "react"
import { request } from "./api"
import type { Menu } from "./catalog"
import { cents, methods, type Method } from "./cash"
import type { DeliveryPlan } from "./areas"
import DeliveryFields from "./DeliveryFields"
import { detailsIssue, orderDetails } from "./orderDetails"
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

export function OrderCorrection({ action, order, menu, plan, newId, shiftId, online, close, deliveryOnly }: {
  plan: DeliveryPlan
  deliveryOnly: boolean
  action: CorrectionAction; order: RestaurantOrder; menu: Menu; newId: () => string; shiftId?: number
  online: boolean; close: (done?: boolean) => void
}) {
  const [initial] = useState(() => ({ ...reviewOrder(order, menu, newId, true), version: menu.version }))
  const [lines, setLines] = useState(initial.lines)
  const [details, setDetails] = useState(() => orderDetails(order))
  const [review, setReview] = useState(action !== "edit")
  const [reason, setReason] = useState("")
  const [amount, setAmount] = useState("")
  const [cashReceived, setCashReceived] = useState("")
  const [confirmed, setConfirmed] = useState(false)
  const [error, setError] = useState("")
  const [saving, setSaving] = useState(false)
  const { delivery, method } = details
  const itemsChanged = action === "edit" && JSON.stringify(lines) !== JSON.stringify(initial.lines)
  const replacesPayment = action === "edit" && !!order.receipt && method !== order.receipt.method
  const subtotal = itemsChanged ? draftTotal(lines, initial.items) : order.total - (order.delivery?.fee ?? 0)
  const fee = delivery ? (cents(delivery.fee) ?? 0) / 100 : 0
  const total = action === "cancel" ? 0 : action === "refund" ? order.total
    : Math.round((subtotal + fee) * 100) / 100
  const invalid = action === "edit" ? detailsIssue(details, order.delivery?.address, subtotal, plan) : ""
  const refund = action === "refund" ? (cents(amount) ?? 0) / 100
    : order.receipt ? Math.round((order.total - total) * 100) / 100 : 0
  const cashChange = replacesPayment && method === "cash" ? (cents(cashReceived) ?? -1) - Math.round(total * 100) : null
  const issue = !online ? "Aguarde a conexão." : invalid ? invalid : itemsChanged && menu.version !== initial.version
    ? "O cardápio mudou. Feche e abra novamente."
    : replacesPayment && (refund !== 0 || !shiftId) ? "Corrija a forma de pagamento no turno original, sem alterar o total."
    : cashChange !== null && cashChange < 0 ? "Confira o valor recebido em dinheiro."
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
        details: action === "edit" ? details : undefined, total, cashReceived: cashChange !== null ? cashReceived : undefined,
        order: !itemsChanged ? undefined : { id: order.id, source: order.source, customer: details.customer,
          orderType: order.orderType, createdAt: order.createdAt, promisedAt: order.promisedAt, status: "new",
          menuVersion: initial.version, total, lines: lines.map(l => ({ ...l, stations: previewLine(l, initial.items).stations })) },
      }) })
      close(true)
    } catch (e) { setError(e instanceof Error ? e.message : "Falha ao registrar.") }
    finally { setSaving(false) }
  }
  const history = <><p>Original · #{order.number} · {order.customer} · {money(order.total)}</p>
    {order.delivery && <p>{order.delivery.address} · Taxa de entrega {money(order.delivery.fee)}</p>}
    <ul>{order.lines.map(l => <TicketLine demo={order.id.startsWith("demo-")} key={l.id} line={l} />)}</ul>
    {initial.warnings.map((w,i) => <p className="late" key={i}>{w}</p>)}</>
  return <dialog ref={openDialog} aria-labelledby={review ? "review-title" : "new-title"}
    className={review ? "review" : "order-workspace"} onCancel={e => saving ? e.preventDefault() : close()}>
    {!review ? <form noValidate className="new-order-modal" onKeyDown={e => {
      if (e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault()
    }} onSubmit={e => { e.preventDefault(); setReview(true); setConfirmed(false); setError("") }}>
      <MenuPicker title={"Editar pedido #" + order.number} submitLabel="Revisar correção" lines={lines} menuItems={initial.items}
        summary={"#" + order.number + " · " + details.customer + " · " + money(order.total)} fee={order.delivery ? fee : null}
        notice={initial.warnings.length ? <p className="late">Confira itens e opções em Dados antes de salvar.</p> : null}
        newId={newId} update={setLines} total={total} issue={invalid} saving={false} blocked={!online} close={() => close()}
        detailsOnly={!itemsChanged}>
        <label className="field-label">Nome ou identificação
          <input value={details.customer} maxLength={160} onChange={e => setDetails({...details,customer:e.target.value})} />
        </label>
        {order.customerId && <small>As alterações valem só para este pedido. O cadastro do cliente será mantido.</small>}
        {delivery ? <DeliveryFields plan={plan} original={order.delivery} paid={order.paid} value={delivery}
          total={total} update={value => setDetails({...details, delivery:value, method:value.collection === "prepaid" ? method : null})} />
          : <label className="field-label">Telefone (opcional)
            <input type="tel" maxLength={24} value={details.phone} onChange={e => setDetails({...details,phone:e.target.value})} />
          </label>}
        {(!delivery || delivery.collection === "prepaid") && <>
          <label className="field-label">Forma de pagamento
            <select value={method ?? ""} disabled={!!order.receipt && deliveryOnly}
              onChange={e => setDetails({...details, method:(e.target.value || null) as Method | null})}>
              {!order.receipt && <option value="">Definir no caixa</option>}
              {Object.entries(methods).map(([key,label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
          {!order.receipt ? <small>A escolha será sugerida no Caixa. O pedido continua a receber.</small>
            : deliveryOnly && <small>Altere um pagamento já registrado no Caixa ou em Pedidos.</small>}
        </>}
        <details><summary>Ver pedido original</summary>{history}</details>
      </MenuPicker>
    </form> : <div className="review-content">
      <h2 id="review-title" tabIndex={-1} autoFocus>{labels[action]} #{order.number}</h2>
      {action === "edit" ? <>
        <strong>{money(order.total)} → {money(total)}{itemsChanged && " · preços atuais"}</strong>
        <p>{details.customer} {(delivery?.phone || details.phone) && " · " + (delivery?.phone || details.phone)}</p>
        {delivery && order.delivery && <p>{delivery.address}{delivery.reference && " · " + delivery.reference}<br />
          Entrega · {money(order.delivery.fee)} → {money(fee)}{delivery.tendered && " · Troco para " + delivery.tendered}</p>}
        <p>{delivery && delivery.collection !== "prepaid" ? methods[delivery.collection] + " na entrega"
          : "No caixa · " + (method ? methods[method] : "A definir")}</p>
        {itemsChanged && <ul>{lines.map(l => <TicketLine demo={false} key={l.id} line={{ ...l, ...previewLine(l, initial.items) }} />)}</ul>}
        {itemsChanged && initial.warnings.length > 0 && history}
        {itemsChanged && order.status === "preparing" && <p role="alert">As estações afetadas vão conferir o preparo novamente.</p>}
        {itemsChanged && order.status === "ready" && <p role="alert">O pedido voltará ao preparo. Confira as alterações com a cozinha antes de embalar novamente.</p>}
        {!itemsChanged && <small>Itens e preparo mantidos.</small>}
        {cashChange !== null && <div className="form-row">
          <label className="field-label">Valor recebido (R$)
            <input inputMode="decimal" value={cashReceived} maxLength={15} placeholder="0,00"
              onChange={e => { setCashReceived(e.target.value); setConfirmed(false) }} />
          </label>
          <button onClick={() => { setCashReceived(total.toFixed(2).replace(".", ",")); setConfirmed(false) }}>Valor exato</button>
          {cashChange >= 0 && <strong role="status">Troco {money(cashChange / 100)}</strong>}
        </div>}
      </> : action === "cancel" ? <>
        <strong>{money(order.total)} → {money(0)}</strong>
        <p>O pedido sairá das filas de preparo e entrega. Avise a equipe.</p>
      </> : <label className="field-label">Valor a devolver · até {money(order.receipt?.remaining ?? 0)}
        <input inputMode="decimal" value={amount} onChange={e => { setAmount(e.target.value); setConfirmed(false) }} /></label>}
      <label className="field-label">Motivo<input maxLength={240} value={reason} onChange={e => setReason(e.target.value)} /></label>
      {issue && <p role="alert" className="late">{issue}</p>}
      {replacesPayment && order.receipt && method && !issue && <label className="check-action">
        <input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />
        Confirmei {money(total)} em {methods[method]}. Estornar o registro em {methods[order.receipt.method]} e registrar em {methods[method]} no caixa, sem movimentar o banco.
      </label>}
      {refund > 0 && order.receipt && !issue && <label className="check-action">
        <input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />
        Já devolvi {money(refund)} via {methods[order.receipt.method]}. Registrar no turno #{shiftId} sem movimentar o banco.
      </label>}
      {error && <p role="alert" className="late">{error}</p>}
      <div className="action-line">
        <button disabled={saving} onClick={() => action === "edit" ? setReview(false) : close()}>Voltar</button>
        <button className={action === "edit" ? "primary" : "caution"} onClick={save}
          disabled={saving || !reason.trim() || !!issue || ((refund > 0 || replacesPayment) && !confirmed) || (action === "refund" && !refund)}>
          {saving ? "Registrando…" : action === "cancel" ? "Confirmar cancelamento" : action === "refund" ? "Registrar reembolso" : "Salvar correção"}
        </button>
      </div>
    </div>}
  </dialog>
}
