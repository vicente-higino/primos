import type { ReactNode } from "react"
import { AreaPicker } from "./AreaPicker"
import type { DeliveryPlan } from "./areas"
import { AddressEditor } from "./AddressEditor"
import { moved } from "./orderDetails"
import { quote } from "./areas"
import type { Delivery, DeliveryInput } from "./delivery"
import { cents, unusualChange, type Method } from "./cash"
import { money } from "./ticketLabels"
import Button from "@mui/material/Button"
import Checkbox from "@mui/material/Checkbox"
import { useId } from "react"
import { Field } from "./ui"
import { formRow } from "./styles"

const choice = "flex min-h-14 flex-col items-start justify-center gap-0.5 text-left normal-case [overflow-wrap:anywhere] aria-pressed:border-pressed aria-pressed:bg-pressed aria-pressed:text-white disabled:opacity-60 disabled:aria-pressed:opacity-100"
const paidWith: [Method, string][] = [["pix", "Pix"], ["card", "Cartão"], ["cash", "Dinheiro"]]
const collections: [DeliveryInput["collection"], string, string][] = [
  // Kept for editing orders placed before Já pago existed. New orders choose Já pago or payment on delivery.
  ["prepaid", "No caixa", "Pagar antes da saída"],
  ["cash", "Dinheiro", "Na entrega, com troco"],
  ["pix", "Pix", "Na entrega"],
  ["card", "Cartão", "Na entrega"],
]

export default function DeliveryFields({ value, update, total, plan, original, paid, customer, save, fixedPhone }: {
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
    {original && <Collection value={value} update={update} total={total} original={original} paid={paid} />}
  </fieldset>
}

/** Recebimento: already paid, or collected on delivery. New orders choose it as the last step. */
export function Collection({ value, update, total, original, paid, takesCash }: {
  value: DeliveryInput; update: (fields: DeliveryInput) => void; total: number
  original?: Delivery
  paid?: boolean
  /** New orders: the operator may record cash already received into the open drawer. */
  takesCash?: boolean
}) {
  const id = useId()
  const change = (cents(value.tendered) ?? 0) - Math.round(total * 100)
  const unusual = unusualChange(0, change)
  return <>
    <div role="group" aria-labelledby={`${id}-collection`} aria-describedby={paid ? `${id}-paid` : undefined} className="grid gap-2">
      <span id={`${id}-collection`} className="font-semibold">Recebimento</span>
      <div className="grid grid-cols-2 gap-2 max-[340px]:grid-cols-1">
        {collections.filter(([option]) => original || option !== "prepaid").map(([option, title, detail]) => <Button type="button" key={option} disabled={paid}
          aria-pressed={value.collection === option && !value.paid} className={choice}
          onClick={() => { if (value.collection !== option || value.paid) update({ ...value, collection: option, paid: undefined, tendered: "" }) }}>
          <strong>{title}</strong><small>{detail}</small>
        </Button>)}
        {!original && <Button type="button" aria-pressed={!!value.paid} className={`${choice} col-span-full`}
          onClick={() => { if (!value.paid) update({ ...value, collection: "prepaid", paid: "pix", tendered: "" }) }}>
          <strong>Já pago</strong>
        </Button>}
      </div>
      {value.paid && <div role="group" aria-labelledby={`${id}-paid-with`} className="grid gap-2">
        <span id={`${id}-paid-with`} className="font-semibold">Pago com</span>
        <div className="grid grid-cols-3 gap-2 max-[340px]:grid-cols-1">
          {paidWith.filter(([method]) => method !== "cash" || takesCash).map(([method, title]) => <Button type="button" key={method}
            aria-pressed={value.paid === method} className={`${choice} items-center`}
            onClick={() => { if (value.paid !== method) update({ ...value, paid: method, tendered: "" }) }}>{title}</Button>)}
        </div>
      </div>}
      {paid && <small id={`${id}-paid`} className="text-muted">Há recebimento registrado. Confira o saldo no Caixa antes da saída.</small>}
    </div>
    {value.paid === "cash" && <Field label="Valor recebido (R$)" placeholder="Em branco para valor exato" value={value.tendered}
      input={{ inputMode: "decimal" }} onChange={e => update({ ...value, tendered: e.target.value })}
      error={unusual} hint={change >= 0 && value.tendered && `Troco: ${money(change / 100)}${unusual ? ". Confira o valor recebido." : ""}`} />}
    {value.collection === "cash" && <Field label="Troco para (R$)" placeholder="Em branco para valor exato" value={value.tendered}
      input={{ inputMode: "decimal" }} onChange={e => update({ ...value, tendered: e.target.value })}
      error={unusual} hint={change >= 0 && value.tendered && `Levar ${money(change / 100)} de troco${unusual ? ". Confira o valor." : ""}`} />}
  </>
}
