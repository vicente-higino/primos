import type { ReactNode } from "react"
import { AreaPicker } from "./AreaPicker"
import type { DeliveryPlan } from "./areas"
import { AddressEditor } from "./AddressEditor"
import { moved } from "./orderDetails"
import { quote } from "./areas"
import type { Delivery, DeliveryInput } from "./delivery"
import { cents } from "./cash"
import { money } from "./ticketLabels"
import Button from "@mui/material/Button"
import Checkbox from "@mui/material/Checkbox"
import { useId } from "react"
import { Field } from "./ui"
import { formRow } from "./styles"

const collections: [DeliveryInput["collection"], string, string][] = [
  ["prepaid", "No caixa", "Pago antes da saída"],
  ["cash", "Dinheiro", "Na entrega, com troco"],
  ["pix", "Pix", "Na entrega"],
  ["card", "Cartão", "Na entrega"],
]

export default function DeliveryFields({ value, update, total, plan, original, paid, customer, save }: {
  plan: DeliveryPlan
  /** Profile match and saved addresses, shown under the phone. */
  customer?: ReactNode
  /** Option to save the customer, shown after the address. */
  save?: ReactNode
  original?: Delivery
  paid?: boolean
  value: DeliveryInput; update: (fields: DeliveryInput) => void; total: number
}) {
  const id = useId()
  const change = (cents(value.tendered) ?? 0) - Math.round(total * 100)
  const newAddress = !original || moved(value, original)
  const suggested = quote(plan, value.point, value.areaId)
  const fee = <Field label="Taxa de entrega (R$)" required value={value.fee} input={{ inputMode: "decimal" }}
    onChange={e => update({ ...value, fee: e.target.value, manualFee:!!original })} />
  return <fieldset className="m-0 grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 border-0 p-0">
    <legend className="pb-3 text-[1.12rem] font-bold">Dados da entrega</legend>
    <Field label="Telefone" required type="tel" value={value.phone} input={{ maxLength: 24 }}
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
        <p className="text-danger">Taxa manual diferente da área. Confira antes de salvar.</p>}
      <small className="text-muted">Taxa só deste pedido. Horário combinado {new Date(original.arrival).toLocaleTimeString("pt-BR", {hour:"2-digit",minute:"2-digit"})}.</small>
      {newAddress && <label className="flex min-h-12 cursor-pointer items-center gap-1">
        <Checkbox color="success" checked={!!value.reschedule} onChange={e => update({ ...value, reschedule: e.target.checked })} />
        Atualizar previsão para {value.minutes} min a partir de agora. Desmarcado mantém o horário combinado.
      </label>}
    </> : !plan.version && <div className={formRow}>
      {fee}
      <Field label="Chegada em (min)" required type="number" value={value.minutes || ""} input={{ inputMode: "numeric", min: 1, max: 1440 }}
        onChange={e => update({ ...value, minutes: Number(e.target.value) })} />
    </div>}
    <div role="group" aria-labelledby={`${id}-collection`} aria-describedby={paid ? `${id}-paid` : undefined} className="grid gap-2">
      <span id={`${id}-collection`} className="font-semibold">Recebimento</span>
      <div className="grid grid-cols-2 gap-2 max-[340px]:grid-cols-1">
        {collections.map(([option, title, detail]) => <Button type="button" key={option} disabled={paid}
          aria-pressed={value.collection === option}
          className="flex min-h-14 flex-col items-start justify-center gap-0.5 text-left normal-case [overflow-wrap:anywhere] aria-pressed:border-pressed aria-pressed:bg-pressed aria-pressed:text-white disabled:opacity-60 disabled:aria-pressed:opacity-100"
          onClick={() => { if (value.collection !== option) update({ ...value, collection: option, tendered: "" }) }}>
          <strong>{title}</strong><small>{detail}</small>
        </Button>)}
      </div>
      {paid && <small id={`${id}-paid`} className="text-muted">Para cobrar na entrega, estorne primeiro o pagamento no Caixa.</small>}
    </div>
    {value.collection === "cash" && <Field label="Troco para (R$)" placeholder="Em branco para valor exato" value={value.tendered}
      input={{ inputMode: "decimal" }} onChange={e => update({ ...value, tendered: e.target.value })}
      hint={change >= 0 && value.tendered && `Levar ${money(change / 100)} de troco`} />}
  </fieldset>
}
