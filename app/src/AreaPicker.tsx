import { locate, quote, type DeliveryPlan } from "./areas"
import type { DeliveryInput } from "./delivery"
import { money } from "./ticketLabels"
import Button from "@mui/material/Button"
import { ChoiceGroup } from "./ui"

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
    {result.matches.length !== 1 && <ChoiceGroup label="Área de entrega" value={areaId ?? ""} maxButtons={6} placeholder="Selecione a área"
      change={id => update(locate(plan,value,point,id))}
      options={[...(result.matches.length ? [] : [["default", "Padrão da loja"] as const]), ...result.options.map(a => [a.id, a.name] as const)]} />}
    {!stale && result.resolved && <strong role="status">{result.area?.name ?? "Padrão da loja"} · {editing && "Taxa sugerida "}{money(result.feeCents/100)}{!editing && " · " + result.minutes + " min de trajeto"}</strong>}
  </>
}
