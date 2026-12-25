/*
 * Opening hours and booking windows. Pure functions over a moment in milliseconds. São Paulo has been UTC-3 all year
 * since 2019, as in the rest of the app.
 */
export type Span = { from: string; to: string }
/** days: 1 Monday to 7 Sunday. A `to` at or before `from` ends on the next day. */
export type Period = Span & { days: number[] }
/** Replaces the weekly hours on one date. No spans means closed all day. */
export type SpecialDay = { day: string; spans: Span[]; note: string }
/** Between `from` and `until` the store is open only up to `to`, whatever the published hours say. In milliseconds. */
export type Today = { from: number; to: number; until: number }
export type Hours = { periods: Period[]; special: SpecialDay[]; today?: Today }

const minute = 60_000, dayMs = 86_400_000, offset = 3 * 3_600_000
export const dayOf = (at: number) => new Date(at - offset).toISOString().slice(0, 10)
export const midnight = (day: string) => Date.parse(day + "T03:00:00.000Z")
export const plusDays = (day: string, days: number) => new Date(Date.parse(day) + days * dayMs).toISOString().slice(0, 10)
export const weekday = (day: string) => new Date(day).getUTCDay() || 7
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3))

/** Openings that begin on this day, joined when they touch. */
export function windowsOf(hours: Hours, day: string): [number, number][] {
  const special = hours.special.find(s => s.day === day), start = midnight(day), { today } = hours
  const spans = special ? special.spans : hours.periods.filter(p => p.days.includes(weekday(day)))
  const usual = spans.map(({ from, to }): [number, number] => {
    const begin = minutes(from), end = minutes(to)
    return [start + begin * minute, start + (end <= begin ? end + 1440 : end) * minute]
  })
  const list = (!today ? usual : [...usual.flatMap(([from, to]): [number, number][] => [[from, Math.min(to, today.from)], [Math.max(from, today.until), to]]),
    ...(dayOf(today.from) === day ? [[today.from, today.to] as [number, number]] : [])].filter(([from, to]) => from < to)).sort((a, b) => a[0] - b[0])
  const joined: [number, number][] = []
  for (const [from, to] of list) {
    const last = joined.at(-1)
    if (last && from <= last[1]) last[1] = Math.max(last[1], to)
    else joined.push([from, to])
  }
  return joined
}

/** The opening this moment falls in, which may have begun yesterday, joined with one that follows without a break. */
export function openWindow(hours: Hours, at: number): [number, number] | null {
  const day = dayOf(at)
  const all = [-1, 0, 1].flatMap(n => windowsOf(hours, plusDays(day, n)))
  const found = all.find(([from, to]) => from <= at && at < to)
  if (!found) return null
  let end = found[1]
  for (const [from, to] of all) if (from <= end && to > end) end = to
  return [found[0], end]
}

export function nextOpening(hours: Hours, at: number, days = 21): number | null {
  const day = dayOf(at)
  for (let n = 0; n <= days; n++) for (const [from] of windowsOf(hours, plusDays(day, n))) if (from > at) return from
  return null
}

/** The published opening a moment falls in. One that never closes is taken a day at a time. */
function usualAt(hours: Hours, at: number): [number, number] | null {
  const usual = { ...hours, today: undefined }, found = openWindow(usual, at)
  if (!found || found[1] - found[0] < dayMs) return found
  return windowsOf(usual, dayOf(at)).find(([from, to]) => from <= at && at < to) ?? found
}
/** Closing at another time today: the opening going on, or the next one. Null when that time changes nothing. */
export function closeAt(hours: Hours, to: number, at: number): Today | null {
  const next = nextOpening(hours, at, 1), window = openWindow(hours, at) ?? (next === null ? null : openWindow(hours, next))
  if (!window || to < at || to <= window[0] || to >= window[1]) return null
  return { from: window[0], to, until: Math.max(to, usualAt(hours, to)?.[1] ?? 0) }
}
/** Opening now, or staying open, until that time. Reaching an opening that has not begun goes on to its end. */
export function openUntil(hours: Hours, to: number, at: number): Today | null {
  const window = openWindow(hours, at)
  if (to <= (window?.[1] ?? at)) return null
  const usual = usualAt(hours, to), end = usual && usual[0] > at ? usual[1] : to
  return { from: window?.[0] ?? at, to: end, until: Math.max(end, usual?.[1] ?? 0) }
}

export type SlotRules = { leadMinutes: number; days: number; slotMinutes: number }
/** Starts of the windows a customer may book. Each lies whole inside an opening. */
export function slotsOf(hours: Hours, rules: SlotRules, at: number): number[] {
  const earliest = at + rules.leadMinutes * minute, size = rules.slotMinutes * minute, day = dayOf(at), last = plusDays(day, rules.days)
  const slots = new Set<number>()
  for (let n = -1; n <= rules.days; n++) for (const [from, to] of windowsOf(hours, plusDays(day, n)))
    for (let slot = from; slot + size <= to; slot += size) if (slot >= earliest && dayOf(slot) <= last) slots.add(slot)
  return [...slots].sort((a, b) => a - b)
}

const time = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" })
export const timeText = (at: number) => time.format(at)
const names = ["segunda", "terça", "quarta", "quinta", "sexta", "sábado", "domingo"]
/** "18h", "18h30" */
export const hourText = (text: string) => text.slice(0, 2).replace(/^0(?=\d)/, "") + "h" + (text.endsWith("00") ? "" : text.slice(3))
/** "às 18h", "amanhã às 11h", "sábado às 11h", "em 03/01 às 11h" */
export function whenText(at: number, now: number) {
  const day = dayOf(at), today = dayOf(now), hour = "às " + hourText(timeText(at))
  if (day === today) return hour
  if (day === plusDays(today, 1)) return "amanhã " + hour
  return (day <= plusDays(today, 6) ? names[weekday(day) - 1] : "em " + day.slice(8) + "/" + day.slice(5, 7)) + " " + hour
}
export function dayText(day: string, now: number) {
  const today = dayOf(now)
  if (day === today) return "Hoje"
  if (day === plusDays(today, 1)) return "Amanhã"
  const name = names[weekday(day) - 1]
  return name[0].toUpperCase() + name.slice(1) + ", " + day.slice(8) + "/" + day.slice(5, 7)
}
export const weekNames = names.map(n => n[0].toUpperCase() + n.slice(1))
