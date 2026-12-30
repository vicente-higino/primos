import type { RhythmFacts } from "./rhythm.ts"
import { buysLess, limitsOf, spendsLess } from "./rhythm.ts"

/** Orders by weekday (1 Monday to 7 Sunday) and hour of São Paulo. */
export type Slot = { weekday: number; hour: number; count: number }
export type Peak = { weekday: number; from: number; to: number; count: number }
export const peakRules = { orders: 4, share: .3 } as const
/** The two hours of one weekday with most orders, when they hold a real part of them. */
export function peakOf(slots: Slot[]): Peak | null {
  const total = slots.reduce((sum, s) => sum + s.count, 0), at = (weekday: number, hour: number) => slots.filter(s => s.weekday === weekday && s.hour === hour).reduce((sum, s) => sum + s.count, 0)
  if (total < peakRules.orders) return null
  const [best] = slots.map(s => ({ weekday: s.weekday, from: s.hour, to: s.hour + 2, count: at(s.weekday, s.hour) + at(s.weekday, s.hour + 1) })).sort((a, b) => b.count - a.count || a.weekday - b.weekday || a.from - b.from)
  return best.count >= 2 && best.count / total >= peakRules.share ? best : null
}
export const weekdayNames = ["segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado", "domingo"] as const
export const peakText = (p: Peak) => `${weekdayNames[p.weekday - 1]}, entre ${p.from}h e ${p.to === 24 ? 0 : p.to}h`

/** What changed in the last 90 days against the 90 before, when there is enough to compare. Amounts only for whoever sees them. */
export function changesOf(f: RhythmFacts, money: boolean) {
  const enough = limitsOf(f) !== null && f.earlierDays > 0
  return enough ? { recentDays: f.recentDays, earlierDays: f.earlierDays, less: buysLess(f), recentCents: money ? f.recentCents : null, earlierCents: money ? f.earlierCents : null, spendsLess: money && spendsLess(f) } : null
}
export type Changes = ReturnType<typeof changesOf>
