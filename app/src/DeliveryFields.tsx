import type { ReactNode } from "react"
import { AreaPicker } from "./AreaPicker"
import type { DeliveryPlan } from "./areas"
import { AddressEditor } from "./AddressEditor"
import { moved } from "./orderDetails"
import { quote } from "./areas"
import type { Delivery, DeliveryInput } from "./delivery"
import { cents, unusualChange } from "./cash"
import { CashNotes } from "./CashInput"
import type { OrderSource } from "./domain"
import { MethodDetails, MethodPicker } from "./PaymentFields"
import { usePayments } from "./usePayments"
import { money } from "./ticketLabels"
import Button from "@mui/material/Button"
import Checkbox from "@mui/material/Checkbox"
import { useId } from "react"
import { Field } from "./ui"
import { formRow } from "./styles"

const choice = "flex min-h-14 flex-col items-start justify-center gap-0.5 text-left normal-case [overflow-wrap:anywhere] aria-pressed:border-pressed aria-pressed:bg-pressed aria-pressed:text-white disabled:opacity-60 disabled:aria-pressed:opacity-100"

export default function DeliveryFields({ value, update, total, plan, original, paid, customer, save, fixedPhone, source = "Phone" }: {
  source?: OrderSource
  fixedPhone?: boolean
  plan: DeliveryPlan
  /** Profile match and saved addresses, shown under the phone. */
  customer?: ReactNode
  /** Option to save the customer, shown after the address. */
  save?: ReactNode
  original?: Delivery
  paid?: boolean
  value: DeliveryInput; update: (fields: DeliveryInput) => void; total: number
}) {
  const newAddress = !original || moved(value, original)
  const suggested = quote(plan, value.point, value.areaId)
  const fee = <Field label="Taxa de entrega (R$)" required value={value.fee} input={{ inputMode: "decimal" }}
    onChange={e => update({ ...value, fee: e.target.value, manualFee:!!original })} />
  return <fieldset className="m-0 grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 border-0 p-0">
    <legend className="pb-3 text-[1.12rem] font-bold">Dados da entrega</legend>
    <Field label="Telefone" readOnly={fixedPhone} required type="tel" value={value.phone} input={{ maxLength: 24 }}
      onChange={e => update({ ...value, phone: e.target.value })} />
    {customer}
    <AddressEditor value={value} plan={plan} update={update} />
    <Field label="Referência (opcional)" value={value.reference} input={{ maxLength: 160 }}
      onChange={e => update({ ...value, reference: e.target.value })} />
    {!!plan.version && newAddress && <AreaPicker plan={plan} value={value} update={update} editing={!!original} />}
    {save}
    {original ? <>
      {fee}
      {!!plan.version && value.manualFee && suggested.resolved && <Button type="button"
        onClick={()=>update({...value, manualFee:false, fee:(suggested.feeCents/100).toFixed(2)})}>Usar taxa da área</Button>}
      {!!plan.version && newAddress && suggested.resolved && cents(value.fee) !== suggested.feeCents &&
        <p className="text-danger">Taxa manual diferente da área.</p>}
      <small className="text-muted">Horário combinado {new Date(original.arrival).toLocaleTimeString("pt-BR", {hour:"2-digit",minute:"2-digit"})}.</small>
      {newAddress && <label className="flex min-h-12 cursor-pointer items-center gap-1">
        <Checkbox color="success" checked={!!value.reschedule} onChange={e => update({ ...value, reschedule: e.target.checked })} />
        Atualizar previsão (+{value.minutes} min de trajeto)
      </label>}
    </> : !plan.version && <div className={formRow}>
      {fee}
      <Field label="Trajeto (min)" required type="number" value={value.minutes || ""} input={{ inputMode: "numeric", min: 1, max: 1440 }}
        onChange={e => update({ ...value, minutes: Number(e.target.value) })} />
    </div>}
    {original && <Collection source={source} value={value} update={update} total={total} original={original} paid={paid} />}
  </fieldset>
}

const unpaid = { paid: undefined, paidTerminal: undefined, paidConfirmed: undefined, tendered: "" }

/** Recebimento: already paid, or collected on delivery. New orders choose it as the last step. */
export function Collection({ value, update, total, original, paid, takesCash, source }: {
  source: OrderSource
  value: DeliveryInput; update: (fields: DeliveryInput) => void; total: number
  original?: Delivery
  paid?: boolean
  /** New orders: the operator may record cash already received into the open drawer. */
  takesCash?: boolean
}) {
  const id = useId()
  const { config, methodsFor, plansFor } = usePayments()
  const sale = { source, orderType: "Delivery" } as const
  const plans = plansFor(sale)
  // The method already agreed stays visible even after it was turned off.
  const agreed = original && config.methods.find(m => m.id === original.collection && !plans.includes(m))
  const doors = agreed ? [agreed, ...plans] : plans
  const receiving = methodsFor(sale).filter(m => m.category !== "customerCredit" && (m.category !== "cash" || takesCash))
  const paidMethod = receiving.find(m => m.id === value.paid)
  const change = (cents(value.tendered) ?? 0) - Math.round(total * 100)
  const unusual = unusualChange(0, change)
  // Empty means the exact amount, which keeps following the total while items change.
  const notes = (label: string) => <CashNotes label={label} due={Math.round(total * 100)} exact="" value={value.tendered ?? ""} set={tendered => update({ ...value, tendered })} />
  return <>
    <div aria-describedby={paid ? `${id}-paid` : undefined} className="grid gap-2">
      <MethodPicker label="Recebimento" methods={doors} value={value.paid ? "" : value.collection} disabled={paid} detail={m => m.category === "cash" ? "Na entrega, com troco" : "Na entrega"}
        change={option => update({ ...value, ...unpaid, collection: option })}>
        {original ? <Button type="button" disabled={paid} aria-pressed={value.collection === "prepaid"} className={choice}
          onClick={() => { if (value.collection !== "prepaid") update({ ...value, ...unpaid, collection: "prepaid" }) }}>
          <strong>No caixa</strong><small>Pagar antes da saída</small>
        </Button> : receiving.length > 0 && <Button type="button" aria-pressed={!!value.paid} className={`${choice} col-span-full`}
          onClick={() => { if (!value.paid) update({ ...value, ...unpaid, collection: "prepaid", paid: (receiving.find(m => m.category === "pix") ?? receiving[0]).id }) }}>
          <strong>Já pago</strong>
        </Button>}
      </MethodPicker>
      {value.paid && <MethodPicker label="Pago com" methods={receiving} value={value.paid} change={method => update({ ...value, ...unpaid, paid: method })} />}
      {paidMethod && (paidMethod.confirm || paidMethod.terminals.length > 1 || paidMethod.pickTerminal) && <MethodDetails method={paidMethod}
        value={{ terminalId: value.paidTerminal, confirmed: value.paidConfirmed }} update={v => update({ ...value, paidTerminal: v.terminalId, paidConfirmed: v.confirmed })} />}
      {paid && <small id={`${id}-paid`} className="text-muted">Há recebimento registrado. Confira o saldo no Caixa antes da saída.</small>}
    </div>
    {value.paid === "cash" && <Field label="Valor recebido (R$)" placeholder="Em branco para valor exato" value={value.tendered}
      input={{ inputMode: "decimal" }} onChange={e => update({ ...value, tendered: e.target.value })}
      error={unusual} hint={change >= 0 && value.tendered && `Troco: ${money(change / 100)}${unusual ? ". Confira o valor recebido." : ""}`} />}
    {value.paid === "cash" && notes("Preencher valor recebido")}
    {value.collection === "cash" && <Field label="Troco para (R$)" placeholder="Em branco para valor exato" value={value.tendered}
      input={{ inputMode: "decimal" }} onChange={e => update({ ...value, tendered: e.target.value })}
      error={unusual} hint={change >= 0 && value.tendered && `Levar ${money(change / 100)} de troco${unusual ? ". Confira o valor." : ""}`} />}
    {value.collection === "cash" && notes("Preencher troco")}
  </>
}
