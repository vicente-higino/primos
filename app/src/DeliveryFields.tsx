import { AreaPicker } from "./AreaPicker"
import { locate, type DeliveryPlan } from "./areas"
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
  const newAddress = !original || original.address !== value.address.trim()
  const fee = <label className="field-label">Taxa de entrega (R$)<input required inputMode="decimal" value={value.fee}
    onChange={e => update({ ...value, fee: e.target.value })} /></label>
  return <fieldset className="delivery-fields">
    <legend>Dados da entrega</legend>
    <label className="field-label">Telefone<input required type="tel" maxLength={24} value={value.phone}
      onChange={e => update({ ...value, phone: e.target.value })} /></label>
    <label className="field-label">Endereço<input required placeholder="Rua, número, complemento e bairro" maxLength={240}
      value={value.address} onChange={e => {
        const next = { ...value, address: e.target.value }
        if (original && next.address.trim() === original.address) update({ ...next, fee: original.fee.toFixed(2).replace(".", ",") })
        else update(plan.version ? locate(plan, next) : next)
      }} /></label>
    <label className="field-label">Referência (opcional)<input maxLength={160} value={value.reference}
      onChange={e => update({ ...value, reference: e.target.value })} /></label>
    {!!plan.version && newAddress && <AreaPicker plan={plan} value={value} update={update} editing={!!original} />}
    {original ? <>
      {fee}
      <small>Taxa só deste pedido. Entrega prevista para {new Date(original.arrival).toLocaleTimeString("pt-BR", {hour:"2-digit",minute:"2-digit"})}.</small>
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
