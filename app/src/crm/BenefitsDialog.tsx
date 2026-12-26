import { useEffect, useRef, useState } from "react"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { ApiError, request, requestId, sendOnce } from "../api"
import CustomerBook from "../CustomerBook"
import type { Customer } from "../customers"
import type { RestaurantOrder } from "../domain"
import { useLive } from "../live"
import { ledgerLine, modalHeading } from "../styles"
import { money } from "../ticketLabels"
import { CloseButton, Modal, Loading } from "../ui"
import { usePayments } from "../usePayments"
import { permissions } from "../staff"
import ApprovalFields, { discountNeeds, type Approver } from "./ApprovalFields"
import OrderBenefits from "./OrderBenefits"
import { forAnother, quoteLines, type AskedBenefits } from "./quoteBody"
import useQuote from "./useQuote"

type Current = { asked: AskedBenefits; method: string | null; feeCents: number; customer: { id: number; name: string } | null }
/** Coupons, points and discounts on an order already in the queue and not paid. The kitchen is not touched. */
export default function BenefitsDialog({ order, approver, close }: { order: RestaurantOrder; approver: boolean; close: (done?: boolean) => void }) {
  const { online, orders, staff } = useLive(), { plansFor } = usePayments()
  const [current, setCurrent] = useState<Current>(), [customer, setCustomer] = useState<{ id: number; name: string }>()
  const [book, setBook] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(""), [approval, setApproval] = useState<Approver | undefined>(approver ? { login: "", pin: "" } : undefined)
  const attempt = useRef<{ id: string; body: string }>(undefined)
  useEffect(() => {
    const controller = new AbortController()
    request<Current>("/api/crm/orders/" + encodeURIComponent(order.id), { signal: controller.signal })
      .then(setCurrent, reason => { if (!controller.signal.aborted) setError(reason instanceof ApiError ? reason.message : "Sem resposta do servidor. Feche e abra de novo.") })
    return () => controller.abort()
  }, [order.id])
  const who = customer ?? current?.customer ?? null
  const state = useQuote(current ? { source: order.source, orderType: order.orderType, method: current.method, areaId: order.delivery?.areaId ?? null, feeCents: current.feeCents, customerId: who?.id ?? null, newCustomer: false, lines: quoteLines(order.lines), asked: current.asked, orderId: order.id } : null, online)
  const total = state.quote?.priced.totalCents, live = orders.find(o => o.id === order.id), moved = !live || live.revision !== order.revision || !!live.receipt
  async function save() {
    if (!current || total === undefined) return
    setBusy(true)
    setError("")
    const command = { orderId: order.id, revision: order.revision ?? 0, method: current.method, asked: current.asked, expectedCents: total, ...(customer ? { customerId: customer.id } : {}) }
    const body = JSON.stringify(command)
    if (attempt.current?.body !== body) attempt.current = { id: requestId(), body }
    try {
      await sendOnce("/api/crm/orders", attempt.current.id, { ...command, approval: current.asked.manual && approval ? approval : undefined })
      close(true)
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : "Sem resposta do servidor. Confirme de novo: a alteração não será duplicada.")
      // Above the store's limit, even who may give discounts needs someone else.
      if (reason instanceof ApiError && reason.status === 403) setApproval(old => ({ login: old?.login ?? "", pin: "" }))
    } finally { setBusy(false) }
  }
  function pick(c: Customer) {
    setCustomer({ id: c.id, name: c.name })
    setCurrent(old => old && { ...old, asked: forAnother(old.asked) })
    setBook(false)
  }
  const locked = !!current?.asked.manual && !!approval && (!approval.login || approval.pin.length < 4)
  return <Modal className="scroll-pb-24" aria-labelledby="benefits-title" onCancel={e => busy ? e.preventDefault() : close()}>
    <div className="grid gap-4">
      <div className={modalHeading}><Typography variant="h2" id="benefits-title">Benefícios · #{order.number}</Typography><CloseButton disabled={busy} onClick={() => close()} /></div>
      {!current && !error && <Loading>Consultando benefícios…</Loading>}
      {current && <>
        <div className="flex flex-wrap items-center justify-between gap-2"><strong>{who?.name ?? "Sem cliente identificado"}</strong>
          {staff && <Button type="button" disabled={busy} onClick={() => setBook(true)}>{who ? "Trocar cliente" : "Identificar cliente"}</Button>}</div>
        <OrderBenefits state={state} asked={current.asked} disabled={busy} discount change={asked => setCurrent({ ...current, asked })}
          method={order.delivery ? undefined : { value: current.method ?? "", options: plansFor(order).map(m => [m.id, m.name] as const), change: method => setCurrent({ ...current, method: method || null }) }} />
        {current.asked.manual && approval && <ApprovalFields needs={staff ? discountNeeds(permissions(staff)) : []} value={approval} change={setApproval} />}
        <div className={ledgerLine}><span>Total agora</span><b>{money(order.total)}</b></div>
        <div className={ledgerLine}><b>Novo total</b><strong className="text-[1.5rem]!">{total === undefined ? "…" : money(total / 100)}</strong></div>
      </>}
      {moved && <p role="alert" className="text-danger">O pedido mudou em outra tela. Feche e abra de novo.</p>}
      {error && <p role="alert" className="text-danger">{error}</p>}
      {current && <Button type="button" variant="contained" color="primary" disabled={busy || !online || moved || state.pending || !!state.error || total === undefined || locked} onClick={() => void save()}>{busy ? "Registrando…" : "Salvar benefícios"}</Button>}
    </div>
    {book && <CustomerBook orders={orders} close={() => setBook(false)} initial={undefined} select={pick} seed={{ name: order.customer, phone: order.contactPhone ?? order.delivery?.phone ?? "", addresses: [] }} />}
  </Modal>
}
