import { AreaPicker } from "./AreaPicker"
import type { DeliveryPlan } from "./areas"
import { AddressEditor } from "./AddressEditor"
import { moved } from "./orderDetails"
import { quote } from "./areas"
import type { Delivery, DeliveryInput } from "./delivery"
import { cents } from "./cash"
import { money } from "./ticketLabels"

export default function DeliveryFields({ value, update, total, plan, original, paid }: {
  plan: DeliveryPlan
  original?: Delivery
  paid?: boolean
  value: DeliveryInput; update: (fields: DeliveryInput) => void; total: number
}) {
  const change = (cents(value.tendered) ?? 0) - Math.round(total * 100)
  const newAddress = !original || moved(value, original)
  const suggested = quote(plan, value.point, value.areaId)
  const fee = <label className="field-label">Taxa de entrega (R$)<input required inputMode="decimal" value={value.fee}
    onChange={e => update({ ...value, fee: e.target.value, manualFee:!!original })} /></label>
  return <fieldset className="delivery-fields">
    <legend>Dados da entrega</legend>
    <label className="field-label">Telefone<input required type="tel" maxLength={24} value={value.phone}
      onChange={e => update({ ...value, phone: e.target.value })} /></label>
    <AddressEditor value={value} plan={plan} update={update} />
    <label className="field-label">Referência (opcional)<input maxLength={160} value={value.reference}
      onChange={e => update({ ...value, reference: e.target.value })} /></label>
    {!!plan.version && newAddress && <AreaPicker plan={plan} value={value} update={update} editing={!!original} />}
    {original ? <>
      {fee}
      {!!plan.version && value.manualFee && suggested.resolved && <button type="button"
        onClick={()=>update({...value, manualFee:false, fee:(suggested.feeCents/100).toFixed(2)})}>Usar taxa da área</button>}
      {!!plan.version && newAddress && suggested.resolved && cents(value.fee) !== suggested.feeCents &&
        <p className="late">Taxa manual diferente da área. Confira antes de salvar.</p>}
      <small>Taxa só deste pedido. Horário combinado {new Date(original.arrival).toLocaleTimeString("pt-BR", {hour:"2-digit",minute:"2-digit"})}.</small>
      {newAddress && <label className="address-time">
        <input type="checkbox" checked={!!value.reschedule} onChange={e => update({ ...value, reschedule: e.target.checked })} />
        Atualizar previsão para {value.minutes} min a partir de agora. Desmarcado mantém o horário combinado.
      </label>}
    </> : !plan.version && <div className="form-row">
      {fee}
      <label className="field-label">Chegada em (min)<input required type="number" inputMode="numeric" min={1} max={1440} value={value.minutes || ""}
        onChange={e => update({ ...value, minutes: Number(e.target.value) })} /></label>
    </div>}
    <label className="field-label">Recebimento<select value={value.collection} disabled={paid}
      onChange={e => update({ ...value, collection: e.target.value as DeliveryInput["collection"], tendered: "" })}>
      <option value="prepaid">No caixa antes da saída</option>
      <option value="cash">Dinheiro na entrega</option>
      <option value="pix">Pix na entrega</option>
      <option value="card">Cartão na entrega</option>
    </select></label>
    {paid && <small>Para cobrar na entrega, estorne primeiro o pagamento no Caixa.</small>}
    {value.collection === "cash" && <label className="field-label">Troco para (R$)
      <input inputMode="decimal" placeholder="Em branco para valor exato" value={value.tendered}
        onChange={e => update({ ...value, tendered: e.target.value })} />
      {change >= 0 && value.tendered && <small>Levar {money(change / 100)} de troco</small>}
    </label>}
  </fieldset>
}
