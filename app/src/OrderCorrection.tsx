import { HelpButton } from "./help/Help"
import { useLive } from "./live"
import { useRef, useState } from "react"
import { ApiError, requestId, sendOnce } from "./api"
import ApproverField from "./ApproverField"
import CashInput from "./CashInput"
import { TableButtons } from "./QuickFill"
import ReasonField from "./ReasonField"
import type { Menu } from "./catalog"
import { amountDue, cashSettles, cents, refundParts } from "./cash"
import { creditMethod, fits } from "./payments"
import { MethodDetails, paidWith, payingIssue } from "./PaymentFields"
import { usePayments } from "./usePayments"
import type { DeliveryPlan } from "./areas"
import { PricedChanges, useEditPrice } from "./crm/editPrice"
import { quoteLines } from "./crm/quoteBody"
import DeliveryFields from "./DeliveryFields"
import { detailsIssue, orderDetails, orderTitle } from "./orderDetails"
import type { RestaurantOrder } from "./domain"
import { MenuPicker } from "./MenuPicker"
import { additionalLines, correctedDeadline, draftTotal, previewLine } from "./recipes"
import { money } from "./ticketLabels"
import { reviewOrder } from "./review"
import { TicketLine } from "./Ingredients"
import Button from "@mui/material/Button"
import Checkbox from "@mui/material/Checkbox"
import Typography from "@mui/material/Typography"
import { ChoiceGroup, Field, Modal, Stepper } from "./ui"
import { entryForm, modalActions, reviewContent, summaryClass } from "./styles"

const checkAction = "flex min-h-12 cursor-pointer items-center gap-1"
// Reviewing replaces the form inside the open dialog, so continue from its heading. autoFocus skips headings.
const focusOnMount = (heading: HTMLElement | null) => heading?.focus()
const clockTime = (time: number) => new Date(time).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })

const labels = { edit: "Editar pedido", cancel: "Cancelar pedido", refund: "Reembolsar" }
const reasons: Record<keyof typeof labels, string[]> = {
  edit: ["Cliente mudou o pedido", "Erro ao anotar", "Item em falta"],
  cancel: ["Cliente desistiu", "Pedido repetido", "Item em falta", "Demorou"],
  refund: ["Item em falta", "Pedido errado", "Demorou", "Cobrado a mais"],
}
export type CorrectionAction = keyof typeof labels
export type Correct = (order: RestaurantOrder, action: CorrectionAction) => void

export function OrderCorrection({ action, order, menu, plan, newId, shiftId, close, deliveryOnly, needsApproval = false }: {
  /** Cancel or refund by someone without the permission: another employee approves with login and PIN. */
  needsApproval?: boolean
  plan: DeliveryPlan
  deliveryOnly: boolean
  action: CorrectionAction; order: RestaurantOrder; menu: Menu; newId: () => string; shiftId?: number
  close: (done?: boolean) => void
}) {
  const { online } = useLive()
  const [initial] = useState(() => ({ ...reviewOrder(order, menu, newId, true), version: menu.version }))
  const [lines, setLines] = useState(initial.lines)
  const [details, setDetails] = useState(() => orderDetails(order))
  const [review, setReview] = useState(action !== "edit")
  const [reason, setReason] = useState("")
  const [amount, setAmount] = useState("")
  const [received, setReceived] = useState({ value: "", confirmed: false })
  const cashReceived = received.value
  // The same correction sent again after a lost answer keeps its id; a changed one is a new request.
  const attempt = useRef<{ id: string; body: string }>(undefined)
  const sending = useRef(false)
  const [confirmed, setConfirmed] = useState(false)
  const [approver, setApprover] = useState("")
  const [pin, setPin] = useState("")
  const pinField = useRef<HTMLInputElement>(null)
  // Units per line that went back to stock unused, for cancelling an order whose ingredients were already used.
  const [returns, setReturns] = useState<Record<string, number>>({})
  const prepared = action === "cancel" && order.status === "ready" && !!menu.stockVersion
  const [error, setError] = useState("")
  const [saving, setSaving] = useState(false)
  const { delivery, method } = details
  const { config, methodName, methodsFor, plansFor } = usePayments()
  const [paying, setPaying] = useState<{ terminalId?: string; confirmed?: boolean }>({})
  const picked = config.methods.find(m => m.id === method)
  // Recording money needs a method this employee can use now; a plan for later may keep the one it had.
  const options = (order.receipt ? methodsFor(order) : plansFor(order)).map(m => [m.id, m.name] as const)
  const kept = method && !options.some(([id]) => id === method) ? [[method, methodName(method)] as const] : []
  const itemsChanged = action === "edit" && JSON.stringify(lines) !== JSON.stringify(initial.lines)
  // Preview of the server's rule: added units push the deadline (and an agreed arrival) back by the same amount.
  const promised = Date.parse(order.promisedAt)
  const delay = itemsChanged ? correctedDeadline(promised, order.lines, lines, initial.items) - promised : 0
  // Under a minute the shown time does not change.
  const postponed = clockTime(promised + delay) !== clockTime(promised)
  const replacesPayment = action === "edit" && !!order.receipt && method !== order.receipt.method
  const additions = itemsChanged ? additionalLines(order.lines, lines) : undefined
  // An order with offers is priced by the server, under the terms the customer accepted.
  const priced = useEditPrice(action === "edit" && order.benefits ? { orderId: order.id, ...(itemsChanged ? { lines: quoteLines(lines) } : {}),
    ...(delivery ? { feeCents: cents(delivery.fee) ?? 0, areaId: delivery.areaId ?? null, ...(!order.receipt && delivery.collection !== "prepaid" && delivery.collection !== order.delivery?.collection ? { method: delivery.collection } : {}) } : {}) } : null, online)
  const originalSubtotal = order.total - (order.delivery?.fee ?? 0)
  const subtotal = priced.value ? priced.value.itemsCents / 100 : additions ? originalSubtotal + draftTotal(additions, initial.items)
    : itemsChanged ? draftTotal(lines, initial.items) : originalSubtotal
  const fee = priced.value ? priced.value.feeCents / 100 : delivery ? (cents(delivery.fee) ?? 0) / 100 : 0
  const total = action === "cancel" ? 0 : action === "refund" ? order.total
    : Math.round((subtotal + fee) * 100) / 100
  const invalid = action === "edit" ? detailsIssue(details, order.delivery, delivery ? total - (cents(delivery.fee) ?? 0) / 100 : subtotal, plan) : ""
  const collected = order.receipt?.remaining ?? 0
  const due = amountDue({ total, receipt: order.receipt, courtesy: order.courtesy })
  const refund = action === "refund" ? (cents(amount) ?? 0) / 100
    : Math.max(0, Math.round(collected * 100) - Math.round(total * 100)) / 100
  const back = order.receipt ? refundParts(order.receipt, refund) : [], byHand = back.filter(p => !p.online), byProvider = back.filter(p => p.online).reduce((sum, p) => sum + Math.round(p.amount * 100), 0) / 100
  const totalCents = Math.round((total - (order.courtesy ?? 0)) * 100)
  const cashChange = replacesPayment && method === "cash" ? (cents(cashReceived) ?? -1) - totalCents : null
  const issue = !online ? "Aguarde a conexão." : priced.pending ? "Calculando o novo total…" : priced.error ? priced.error : invalid ? invalid : itemsChanged && menu.version !== initial.version
    ? "O cardápio mudou. Feche e abra novamente."
    : order.courtesy && Math.round(total * 100) < Math.round((collected + order.courtesy) * 100) && action === "edit" ? "Desfaça a cortesia no Caixa antes de reduzir o valor."
    : replacesPayment && (total !== order.total || Math.round(total * 100) !== Math.round((collected + (order.courtesy ?? 0)) * 100) || !shiftId) ? "Corrija a forma de pagamento no turno original, sem alterar o total."
    : replacesPayment && (!picked?.active || !fits(picked, order)) ? "Escolha outra forma de pagamento."
    : replacesPayment && payingIssue(picked, paying) ? payingIssue(picked, paying)
    : cashChange !== null && !cashSettles(totalCents, received) ? "Confira o valor recebido em dinheiro."
    : refund > 0 && deliveryOnly ? "Faça esta alteração no Caixa para registrar a devolução."
    : byHand.length > 0 && !shiftId ? "Abra o caixa antes de reembolsar."
    : refund > (order.receipt?.remaining ?? 0) ? "Valor acima do saldo." : ""

  async function save() {
    if (sending.current) return
    sending.current = true
    setSaving(true)
    setError("")
    try {
      const correction = {
        orderId: order.id, revision: order.revision, deliveryVersion: order.delivery?.version ?? null,
        status: order.status, paymentId: order.receipt?.id ?? null, reason, action, shiftId, amount, confirmed,
        paymentIds: order.receipt?.parts?.map(p => p.id),
        returns: prepared ? Object.entries(returns).filter(([, quantity]) => quantity > 0).map(([lineId, quantity]) => ({ lineId, quantity })) : undefined,
        details: action === "edit" ? details : undefined, total, cashReceived: cashChange !== null ? cashReceived : undefined,
        terminalId: replacesPayment && picked ? paidWith(picked, paying).terminalId : undefined, methodConfirmed: replacesPayment ? paying.confirmed : undefined,
        order: !itemsChanged ? undefined : { id: order.id, source: order.source, customer: details.customer,
          orderType: order.orderType, createdAt: order.createdAt, promisedAt: order.promisedAt, status: "new",
          menuVersion: initial.version, total, lines: lines.map(l => ({ ...l, stations: previewLine(l, initial.items).stations })) },
      }
      const body = JSON.stringify(correction)
      if (attempt.current?.body !== body) attempt.current = { id: requestId(), body }
      await sendOnce("/api/corrections", attempt.current.id, { ...correction,
        approval: needsApproval ? { login: approver.trim().toLowerCase(), pin } : undefined })
      close(true)
    } catch (e) {
      setError(e instanceof ApiError ? e.message : e instanceof Error
        ? e.message + (byHand.length ? " Não devolva o dinheiro de novo." : "") + " Confirme de novo: a alteração não será duplicada." : "Falha ao registrar.")
      setPin("")
      pinField.current?.focus()
    } finally { sending.current = false; setSaving(false) }
  }
  const history = <><p>Original · {orderTitle(order)} · {money(order.total)}</p>
    {order.delivery && <p>{order.delivery.address} · Taxa de entrega {money(order.delivery.fee)}</p>}
    <ul className="my-3 p-0">{order.lines.map(l => <TicketLine demo={order.id.startsWith("demo-")} key={l.id} line={l} />)}</ul>
    {initial.warnings.map((w,i) => <p className="text-danger" key={i}>{w}</p>)}</>
  return <Modal variant={review ? "card" : "workspace"} className={review ? "scroll-pb-24 max-[660px]:scroll-pb-36" : ""} aria-labelledby={review ? "review-title" : "new-title"}
    onCancel={e => saving ? e.preventDefault() : close()}>
    {!review ? <form noValidate className={entryForm} onKeyDown={e => {
      if (e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault()
    }} onSubmit={e => { e.preventDefault(); setReview(true); setConfirmed(false); setError("") }}>
      <MenuPicker title={"Editar pedido #" + order.number} submitLabel="Revisar correção" lines={lines} menuItems={initial.items}
        summary={orderTitle({ ...order, customer: details.customer }) + " · " + money(order.total)} fee={order.delivery ? fee : null}
        notice={initial.warnings.length ? <p className="mb-2 text-danger">Confira itens e opções em Dados antes de salvar.</p> : null}
        newId={newId} update={setLines} total={total} issue={invalid} saving={false} blocked={!online} close={() => close()}
        note={{ value: details.notes ?? "", change: notes => setDetails({ ...details, notes }) }}
        detailsOnly={!itemsChanged}>
        <Field label="Nome ou identificação" value={details.customer} input={{ maxLength: 160 }}
          onChange={e => setDetails({...details,customer:e.target.value})} />
        {order.orderType === "Dine in" && <TableButtons value={details.customer} choose={customer => setDetails({ ...details, customer })} />}
        {delivery ? <DeliveryFields plan={plan} source={order.source} original={order.delivery} paid={!!order.receipt || !!order.courtesy} value={delivery}
          total={total} update={value => setDetails({...details, delivery:value, method:value.collection === "prepaid" ? method : null})} />
          : <Field label="Telefone (opcional)" type="tel" value={details.phone} input={{ maxLength: 24 }}
            onChange={e => setDetails({...details,phone:e.target.value})} />}
        {order.receipt && (!order.paid || order.receipt.parts) ? <div>
          <strong>Já recebido · {money(collected)}</strong>
          {(order.receipt.parts ?? [order.receipt]).map(p => <p key={p.id}>{p.name} · {money(p.remaining)}</p>)}
          {!!order.courtesy && <p>Cortesia · {money(order.courtesy)}</p>}
          {due > 0 && <p>Receba o saldo de {money(due)} no Caixa.</p>}
        </div> : (!delivery || delivery.collection === "prepaid") && <ChoiceGroup label="Forma de pagamento" value={method ?? ""}
          disabled={!!order.receipt && deliveryOnly}
          hint={!!order.receipt && deliveryOnly && "Altere o pagamento no Caixa ou em Pedidos."}
          change={choice => { setDetails({...details, method: choice || null}); setPaying({}) }}
          options={[...(order.receipt ? [] : [["", "Definir no caixa"] as const]),
            ...kept, ...options]} />}
        <details><summary className={summaryClass}>Ver pedido original</summary>{history}</details>
      </MenuPicker>
    </form> : <div className={reviewContent}>
      <div className="flex items-center justify-between gap-3"><Typography variant="h2" id="review-title" tabIndex={-1} ref={focusOnMount}>{labels[action]} #{order.number}</Typography>
        {action !== "edit" && <HelpButton guide={action === "refund" ? "refund" : "cancel-order"} />}</div>
      {action === "edit" ? <>
        <strong>{money(order.total)} → {money(total)}{itemsChanged && !additions && " · preços atuais"}</strong>
        {order.receipt && due > 0 && <p role="status">Já recebido · {money(collected)}<br />
          <strong className="text-warning">Saldo a receber · {money(due)}</strong></p>}
        {priced.value && <PricedChanges before={order.benefits!} after={priced.value} />}
        {(details.notes ?? "").trim() !== (order.notes ?? "") && <p>Obs. do pedido · {order.notes || "sem observação"} → {details.notes?.trim() || "sem observação"}</p>}
        <p>{[details.customer, delivery?.phone || details.phone].filter(Boolean).join(" · ")}</p>
        {delivery && order.delivery && <p>{delivery.address}{delivery.reference && " · " + delivery.reference}<br />
          Entrega · {money(order.delivery.fee)} → {money(fee)}{delivery.tendered && " · Troco para " + delivery.tendered}</p>}
        {(!order.receipt || replacesPayment) && <p>{delivery && delivery.collection !== "prepaid" ? methodName(delivery.collection) + " na entrega"
          : "No caixa · " + (method ? methodName(method) : "A definir")}</p>}
        {additions && <p>Itens acrescentados · {money(draftTotal(additions, initial.items))}</p>}
        {itemsChanged && <ul className="my-3 p-0">{(additions ?? lines).map(l => <TicketLine demo={false} key={l.id} line={{ ...l, ...previewLine(l, initial.items) }} />)}</ul>}
        {itemsChanged && initial.warnings.length > 0 && history}
        {itemsChanged && order.status === "preparing" && <p role="alert">As estações afetadas vão conferir o preparo novamente.</p>}
        {itemsChanged && order.status === "ready" && <p role="alert">{additions
          ? "Só os itens acrescentados vão para a cozinha."
          : "O pedido voltará ao preparo."}</p>}
        {!itemsChanged && <small className="text-muted">Itens e preparo mantidos.</small>}
        {postponed && <p role="status">Novos itens · prazo {clockTime(promised)} → {clockTime(promised + delay)}
          {order.delivery && (delivery?.reschedule ? " · nova chegada calculada ao salvar"
            : ` · chegada ${clockTime(Date.parse(order.delivery.arrival))} → ${clockTime(Date.parse(order.delivery.arrival) + delay)}`)}.
          {order.delivery && " Avise o cliente."}</p>}
        {itemsChanged && !postponed && <small className="text-muted">Prazo mantido.</small>}
        {replacesPayment && picked && <MethodDetails method={picked} value={paying} update={value => { setPaying(value); setConfirmed(false) }} />}
        {cashChange !== null && <CashInput due={totalCents} entry={received} update={entry => { setReceived(entry); setConfirmed(false) }} />}
      </> : null}
      {action !== "edit" && <ul className="m-0 max-h-[30dvh] overflow-auto overscroll-contain border-0 border-y border-solid border-rule p-0 py-2">
        {order.lines.map(l => <TicketLine demo={order.id.startsWith("demo-")} key={l.id} line={l} />)}
      </ul>}
      {action === "edit" ? null : action === "cancel" ? <>
        <strong>{money(order.total)} → {money(0)}</strong>
        <p>O pedido sairá das filas de preparo e entrega.</p>
      </> : <Field label={"Valor a devolver · até " + money(order.receipt?.remaining ?? 0)} value={amount} input={{ inputMode: "decimal" }}
        onChange={e => { setAmount(e.target.value); setConfirmed(false) }} />}
      <ReasonField reasons={reasons[action]} value={reason} change={setReason} />
      {issue && <p role="alert" className="text-danger">{issue}</p>}
      {replacesPayment && order.receipt && method && !issue && <label className={checkAction}>
        <Checkbox color="success" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />
        Confirmei {money(total)} em {methodName(method)}. Estornar o registro em {order.receipt.name} e registrar em {methodName(method)} no caixa, sem movimentar o banco.
      </label>}
      {refund > 0 && order.receipt && !issue && <label className={checkAction}>
        <Checkbox color="success" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />
        {byProvider > 0 && "Devolver " + money(byProvider) + " ao cliente pelo Mercado Pago. "}
        {[byHand.filter(p => p.method !== creditMethod).map(p => money(p.amount) + " via " + p.name).join(" + ")].map(text => text && "Já devolvi " + text + ". ")}
        {byHand.some(p => p.method === creditMethod) && "O valor no fiado será abatido da conta do cliente, sem devolver dinheiro. "}
        {byHand.length > 0 && <>Registrar no turno #{shiftId} sem movimentar o banco.</>}
      </label>}
      {prepared && <fieldset className="m-0 grid min-w-0 gap-2 border-0 border-t border-solid border-rule p-0 pt-3">
        <legend className="float-left mb-1 w-full font-bold">Devolver ao estoque</legend>
        <p className="text-muted">Marque só o que voltou intacto.</p>
        {order.lines.map(line => {
          const count = returns[line.id] ?? 0
          const set = (value: number) => setReturns({ ...returns, [line.id]: value })
          return <div key={line.id} className="flex flex-wrap items-center justify-between gap-2.5 border-0 border-t border-solid border-rule py-2 [overflow-wrap:anywhere]">
            <span>{line.quantity}× {line.name}<small className="block text-muted">{count ? "Devolver " + count + " de " + line.quantity : "Não devolver"}</small></span>
            <Stepper className="ml-auto" value={count} name={line.name} canDecrease={count > 0} canIncrease={count < line.quantity}
              decreaseLabel={"Devolver menos " + line.name} increaseLabel={"Devolver mais " + line.name}
              decrease={() => set(count - 1)} increase={() => set(count + 1)} />
          </div>
        })}
      </fieldset>}
      {needsApproval && <fieldset className="m-0 grid min-w-0 gap-3 border-0 border-t border-solid border-rule p-0 pt-3">
        <legend className="float-left mb-1 w-full font-bold">Aprovação no balcão</legend>
        <p className="text-muted">Sua função não permite esta ação. Peça aprovação com PIN.</p>
        <ApproverField needs={action === "refund" ? ["orders.refund"] : (order.receipt?.parts ?? [order.receipt]).some(part => part?.online) ? ["orders.cancel", "orders.refund"] : ["orders.cancel"]} value={approver} change={setApprover} />
        <Field label="PIN" type="password" autoComplete="off" value={pin} inputRef={pinField}
          input={{ inputMode: "numeric", pattern: "[0-9]*", maxLength: 8, enterKeyHint: "done" }}
          onChange={e => setPin(e.target.value.replace(/\D/g, "").slice(0, 8))} />
      </fieldset>}
      {error && <p role="alert" className="text-danger">{error}</p>}
      <div className={modalActions}>
        <Button disabled={saving} onClick={() => action === "edit" ? setReview(false) : close()}>Voltar</Button>
        <Button variant={action === "edit" ? "contained" : "outlined"} color={action === "edit" ? "primary" : "error"} onClick={save}
          disabled={saving || !reason.trim() || !!issue || ((refund > 0 || replacesPayment) && !confirmed) || (action === "refund" && !refund)
            || (needsApproval && (!approver.trim() || pin.length < 4))}>
          {saving ? "Registrando…" : needsApproval ? "Confirmar com aprovação" : action === "cancel" ? "Confirmar cancelamento" : action === "refund" ? byProvider && !byHand.length ? "Devolver pelo Mercado Pago" : "Registrar reembolso" : "Salvar correção"}
        </Button>
      </div>
    </div>}
  </Modal>
}
