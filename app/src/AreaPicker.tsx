import { locate, quote, type DeliveryPlan } from "./areas"
import type { DeliveryInput } from "./delivery"
import { money } from "./ticketLabels"
import Button from "@mui/material/Button"
import { SelectField } from "./ui"

export function AreaPicker({ plan, value, update, editing }: {
  editing?: boolean
  plan: DeliveryPlan; value: DeliveryInput; update: (d: DeliveryInput) => void
}) {
  const { point, areaId } = value
  const result = quote(plan, point, areaId)
  const stale = plan.version !== value.areaVersion
  return <>
    {stale && <Button type="button" onClick={() => update(locate(plan,value,point))}>Atualizar áreas e taxa</Button>}
    {result.review && !result.resolved && <p className="text-danger">{result.review}</p>}
    {result.matches.length !== 1 && <SelectField label="Área de entrega" value={areaId ?? ""} onChange={e => update(locate(plan,value,point,e.target.value))}>
      <option value="" disabled>Selecione a área</option>
      {!result.matches.length && <option value="default">Padrão da loja</option>}
      {result.options.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
    </SelectField>}
    {!stale && result.resolved && <strong role="status">{result.area?.name ?? "Padrão da loja"} · {editing && "Taxa sugerida "}{money(result.feeCents/100)}{!editing && " · " + result.minutes + " min"}</strong>}
  </>
}
