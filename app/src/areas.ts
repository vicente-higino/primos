import { cents } from "./cash.ts"
import type { DeliveryInput } from "./delivery.ts"

export type Point = { lat: number; lng: number }
export type Area = {
  id: string; name: string; active: boolean; points: Point[]
  feeCents: number | null; minutes: number | null
}
export type DeliveryPlan = { version: number; feeCents: number; minutes: number; areas: Area[] }
export const initialPlan: DeliveryPlan = { version: 0, feeCents: 0, minutes: 45, areas: [] }

export function validPoint(p: Point) {
  return !!p && Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180
}

function side(a: Point, b: Point, p: Point) {
  const cross = (b.lng - a.lng) * (p.lat - a.lat) - (b.lat - a.lat) * (p.lng - a.lng)
  return Math.abs(cross) < 1e-13 ? 0 : Math.sign(cross)
}
function onEdge(a: Point, b: Point, p: Point) {
  return !side(a,b,p) && (p.lat-a.lat)*(p.lat-b.lat) <= 0 && (p.lng-a.lng)*(p.lng-b.lng) <= 0
}
export function validPolygon(points: Point[]) {
  if (!Array.isArray(points) || points.length < 3 || points.length > 100 || !points.every(validPoint)) return false
  const n = points.length
  for (let i = 0; i < n; i++) {
    const a = points[i], b = points[(i+1)%n]
    if (a.lng === b.lng && a.lat === b.lat) return false
    const next = points[(i+2)%n]
    if (onEdge(a,b,next) || onEdge(b,next,a)) return false
    for (let j = i+2; j < n; j++) {
      if (!i && j === n-1) continue
      const c = points[j], d = points[(j+1)%n]
      if (onEdge(a,b,c) || onEdge(a,b,d) || onEdge(c,d,a) || onEdge(c,d,b)
        || (side(a,b,c)*side(a,b,d) < 0 && side(c,d,a)*side(c,d,b) < 0)) return false
    }
  }
  return true
}

export function contains(points: Point[], p: Point) {
  let inside = false
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i+1)%points.length]
    if (onEdge(a,b,p)) return true
    if ((a.lat > p.lat) !== (b.lat > p.lat) &&
      p.lng < a.lng + (b.lng-a.lng)*(p.lat-a.lat)/(b.lat-a.lat)) inside = !inside
  }
  return inside
}

export function quote(plan: DeliveryPlan, point?: Point, selection?: string) {
  const active = plan.areas.filter(a => a.active)
  const matches = point ? active.filter(a => contains(a.points, point)) : []
  const options = matches.length ? matches : active
  const area = matches.length === 1 ? matches[0] : options.find(a => a.id === selection)
  const review = point && !matches.length ? "Fora das áreas. Confirme a cobertura e selecione a taxa."
    : matches.length > 1 ? "Mais de uma área neste ponto. Escolha a correta."
    : !point && active.length ? "Selecione a área manualmente ou marque no mapa." : ""
  const resolved = !!area || (!matches.length && selection === "default") || !review
  return { options, matches, area, review, resolved,
    feeCents: area?.feeCents ?? plan.feeCents, minutes: area?.minutes ?? plan.minutes }
}

export function areaIssue(plan: DeliveryPlan, input: DeliveryInput) {
  if (input.point !== undefined && !validPoint(input.point)) return "Local inválido."
  if ((input.areaVersion ?? 0) !== plan.version) return "As áreas mudaram. Atualize a entrega."
  if (!plan.version) return ""
  const result = quote(plan, input.point, input.areaId)
  if (!result.resolved || result.review && !input.areaId) return result.review
  if ((input.areaId ?? "default") !== (result.area?.id ?? "default") ||
      result.feeCents !== cents(input.fee) || result.minutes !== input.minutes)
    return "Revise a área, a taxa e o prazo."
  return ""
}

export function locate(plan: DeliveryPlan, input: DeliveryInput, point?: Point, id?: string): DeliveryInput {
  const result = quote(plan, point, id)
  return { ...input, point, areaVersion: plan.version, areaId: result.area?.id ?? (result.resolved ? "default" : undefined),
    fee: input.manualFee ? input.fee : (result.feeCents/100).toFixed(2), minutes: result.minutes }
}
