import { LocalMap } from "./LocalMap"
import { locate, quote, type DeliveryPlan } from "./areas"
import type { DeliveryInput } from "./delivery"
import { money } from "./ticketLabels"

export function AreaPicker({ plan, value, update, editing }: {
  editing?: boolean
  plan: DeliveryPlan; value: DeliveryInput; update: (d: DeliveryInput) => void
}) {
  const { point, areaId } = value
  const result = quote(plan, point, areaId)
  const stale = plan.version !== value.areaVersion
  return <>
    <details>
      <summary>Marcar no mapa {point && "· ponto marcado"}</summary>
      <LocalMap areas={plan.areas} points={point ? [point] : []} focus={point}
        mark={p => update(locate(plan,value,p))} />
    </details>
    {point && <button type="button" onClick={() => update(locate(plan,value))}>Remover ponto e escolher manualmente</button>}
    {stale && <button type="button" onClick={() => update(locate(plan,value,point))}>Atualizar áreas e taxa</button>}
    {result.review && !result.resolved && <p className="late">{result.review}</p>}
    {result.matches.length !== 1 && <label className="field-label">Área de entrega
      <select value={areaId ?? ""} onChange={e => update(locate(plan,value,point,e.target.value))}>
        <option value="" disabled>Selecione a área</option>
        {!result.matches.length && <option value="default">Padrão da loja</option>}
        {result.options.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
      </select>
    </label>}
    {!stale && result.resolved && <strong role="status">{result.area?.name ?? "Padrão da loja"} · {editing && "Taxa sugerida "}{money(result.feeCents/100)}{!editing && " · " + result.minutes + " min"}</strong>}
  </>
}
