import { availableQuantity, larger, type Unit } from "./stock.ts"

/*
 * Estimates when each ingredient runs out, from the stock ledger. Read only: nothing here buys or moves stock.
 * The ledger holds what each accepted order really used (recipe, extras, removals, combos), so changes customers
 * make are already in it. Every rule below is explained for managers in docs/using-primos.md.
 */

/** Days of ledger read, and the furthest day a shortage is projected to. */
export const historyDays = 28
export const horizonDays = 30
/** Fewer complete service days than this say too little about a week. */
export const minimumDays = 7
/** Fewer days with any use than this do not make an average. */
export const minimumUses = 3
/** A day above this many times the ordinary day (median of days with use) counts only up to that amount. */
export const spikeFactor = 3
/** Counts and unexplained exits above this share of the recorded use mean the ledger misses real use. */
export const adjustedShare = 0.3
export const coverageChoices = [3, 7, 14, 30] as const

/** One service day of one ingredient. Quantities in its own unit, never converted between units. */
export type DayUse = {
  /** Consumed by orders and by batches made in the restaurant, less what came back. */
  used: number
  /** Waste and spoilage. */
  lost: number
  /** Size of the corrections by physical count and manual exits, without direction. */
  adjusted: number
}
/** Who usually sells an ingredient: the last purchase says, or the supplier's list. */
export type Seller = { id: number; name: string; leadDays: number | null
  /** How this supplier sells it, in stock units: a box of 24. */
  pack: { unit: string; size: number } | null }
export type ForecastItem = {
  id: number; name: string; unit: Unit
  onHand: number; reserved: number; minimum: number
  /** Purchases recorded and not yet received. */
  incoming: number
  /** The ingredient's own coverage, or null for the general one. */
  coverageDays: number | null
  /** Service day on which its stock control began. */
  opened: string
  days: Record<string, DayUse>
  /** Whether a product on the menu uses it. */
  inRecipes: boolean
  /** Made in the restaurant: what one batch yields. The suggestion is then to produce, not to buy. */
  recipeYield?: number | null
  supplier?: Seller | null
  /** Units in which recipes use the same name without stock control. */
  otherUnits: Unit[]
}
export type ServiceCalendar = {
  /** Current service day, YYYY-MM-DD. */
  today: string
  /** Complete days with orders in the history window, oldest first. */
  served: string[]
  /** First day the window covers: 28 days ago, or the first order when that is later. */
  first: string
  /** Past the hour when the last order usually arrives. */
  over: boolean
}

export type Doubt = "negative" | "unmapped" | "units" | "adjusted" | "irregular"
/** estimated: usable. unreliable: records contradict it. insufficient: no estimate. idle: enough days, no use. */
export type ForecastState = "estimated" | "unreliable" | "insufficient" | "idle"
export type Risk = "out" | "next" | "maybe" | "coverage" | "minimum"

/** Typical is the average day, strong a busy one (one day in ten is busier). They give each range its two ends. */
export type Rate = { typical: number; strong: number }
export type Projection = {
  rate: Rate
  /** Still expected today beyond what was used and reserved. */
  restOfToday: number
  /** Whole upcoming service days covered, on busy days and on typical days. Null: past the horizon. */
  lasts: [number | null, number | null]
  /** First day with a shortage, on busy days and on typical days. Null: past the horizon. */
  shortage: [string | null, string | null]
}
export type Purchase = {
  /** Whole packs when the supplier sells in packs, otherwise rounded up to two significant digits. */
  quantity: number
  packs?: number
  /** Expected use until the coverage ends. Null when only the minimum is known. */
  use: number | null
  until: string | null
}
export type Forecast = Omit<ForecastItem, "days" | "inRecipes"> & {
  available: number
  /** Without the days the delivery takes, which `lead` holds. */
  coverage: number
  lead: number
  /** Last day to order before the first shortage, on busy days. Only when the delivery time is known. */
  orderBy: string | null
  state: ForecastState
  doubts: Doubt[]
  /** The complete service days the estimate reads. */
  history: { from: string | null; to: string | null; days: number; uses: number; used: number; lost: number; adjusted: number
    spikes: { day: string; quantity: number; counted: number }[] }
  projection: Projection | null
  purchase: Purchase | null
  risk: Risk | null
}
export type ForecastView = {
  version: number
  coverage: number
  today: string
  /** The next day with service: today until the last order usually arrives. */
  next: string | null
  items: Forecast[]
  /** Dated goods still in stock, oldest first. */
  expiries: { id: number; name: string; on: string }[]
  /** Left out of every estimate, by name. */
  gaps: { untracked: string[]; withoutRecipe: string[] }
}

const round = (n: number) => Math.round(n * 1000) / 1000
const sum = (list: number[]) => list.reduce((total, n) => total + n, 0)

/** Calendar arithmetic on YYYY-MM-DD, away from any time zone. */
export function addDays(day: string, days: number) {
  return new Date(Date.parse(day + "T00:00:00Z") + days * 86_400_000).toISOString().slice(0, 10)
}
const weekday = (day: string) => new Date(day + "T00:00:00Z").getUTCDay()

/** Two significant digits, always up, and whole units: a purchase of 1.234 g reads as 1.300 g. */
export function roundUp(quantity: number) {
  if (quantity <= 0) return 0
  const step = Math.max(1, 10 ** (Math.floor(Math.log10(quantity)) - 1))
  // The small subtraction keeps floating-point dust from adding a whole step.
  return Math.ceil(quantity / step - 1e-9) * step
}

/** Weekdays with orders at least every other time. One not seen yet counts as open. */
export function openWeekdays({ first, today, served }: ServiceCalendar) {
  const seen = Array<number>(7).fill(0), open = Array<number>(7).fill(0)
  for (let day = first; day < today; day = addDays(day, 1)) seen[weekday(day)]++
  for (const day of served) open[weekday(day)]++
  return seen.map((count, day) => count === 0 || open[day] * 2 >= count)
}

function upcoming(calendar: ServiceCalendar) {
  const open = openWeekdays(calendar)
  const days: string[] = []
  for (let n = 0; n <= horizonDays; n++) {
    const day = addDays(calendar.today, n)
    if (open[weekday(day)] && (n > 0 || !calendar.over)) days.push(day)
  }
  return days
}
export const nextService = (calendar: ServiceCalendar): string | null => upcoming(calendar)[0] ?? null

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

/** Daily totals of the complete service days since control began. Use on a day without orders joins the day before it. */
function daily(item: ForecastItem, { served, today }: ServiceCalendar) {
  // The first day is partial: control began at some point during it.
  const days = served.filter(day => day > item.opened)
  const totals = days.map(() => ({ used: 0, lost: 0, adjusted: 0 }))
  for (const [day, use] of Object.entries(item.days)) {
    if (day <= item.opened || day >= today) continue
    const total = totals[Math.max(0, days.findLastIndex(d => d <= day))]
    if (!total) continue
    total.used += use.used
    total.lost += use.lost
    total.adjusted += use.adjusted
  }
  return days.map((day, n) => ({ day, ...totals[n], quantity: round(Math.max(0, totals[n].used + totals[n].lost)) }))
}

export function forecast(item: ForecastItem, calendar: ServiceCalendar, generalCoverage: number): Forecast {
  const { days: recorded, inRecipes, ...base } = item
  const coverage = item.coverageDays ?? generalCoverage
  // What is bought today arrives `lead` days from now and must last from then on.
  const lead = item.recipeYield ? 0 : item.supplier?.leadDays ?? 0
  const available = availableQuantity(item)
  const days = daily(item, calendar)
  const active = days.filter(day => day.quantity > 0)
  const total = sum(days.map(day => day.quantity))
  const adjusted = round(sum(days.map(day => day.adjusted)))

  // One large catering order should not set the pace of every other day.
  const limit = active.length ? median(active.map(day => day.quantity)) * spikeFactor : 0
  const above = active.length >= minimumUses ? active.filter(day => day.quantity > limit) : []
  // Many such days are how this ingredient sells, not exceptions, so none is limited.
  const irregular = above.length > Math.max(1, Math.floor(active.length * 0.15))
  const spikes = irregular ? [] : above.map(({ day, quantity }) => ({ day, quantity, counted: round(limit) }))
  const counted = days.map(day => spikes.length ? Math.min(day.quantity, limit) : day.quantity)

  const doubts: Doubt[] = []
  if (item.onHand < 0) doubts.push("negative")
  if (!inRecipes) doubts.push("unmapped")
  if (item.otherUnits.length) doubts.push("units")
  if (adjusted > total * adjustedShare) doubts.push("adjusted")
  if (irregular) doubts.push("irregular")

  const state: ForecastState = days.length < minimumDays || (active.length > 0 && active.length < minimumUses) ? "insufficient"
    : doubts.length && (total > 0 || doubts.some(doubt => doubt !== "unmapped")) ? "unreliable"
    : active.length ? "estimated" : "idle"
  // A wrong balance or a recipe that no longer exists leaves nothing to project from.
  const usable = active.length > 0 && state !== "insufficient" && !doubts.includes("negative") && !doubts.includes("unmapped")

  const services = upcoming(calendar)
  const today = recorded[calendar.today]
  const already = Math.max(0, (today?.used ?? 0) + (today?.lost ?? 0)) + item.reserved
  const need = (day: string, rate: number) => day === calendar.today ? Math.max(0, rate - already) : rate
  function reach(rate: number): [number | null, string | null] {
    let left = available
    for (const [covered, day] of services.entries()) {
      left = round(left - need(day, rate))
      if (left < 0) return [covered, day]
    }
    return [null, null]
  }

  let projection: Projection | null = null
  if (usable) {
    const typical = sum(counted) / counted.length
    const strong = Math.max(typical, [...counted].sort((a, b) => a - b)[Math.ceil(counted.length * 0.9) - 1])
    const early = reach(strong), late = reach(typical)
    projection = { rate: { typical, strong }, restOfToday: services[0] === calendar.today ? need(calendar.today, typical) : 0,
      lasts: [early[0], late[0]], shortage: [early[1], late[1]] }
  }

  const until = addDays(calendar.today, coverage + lead)
  const use = projection && sum(services.filter(day => day <= until).map(day => need(day, projection.rate.typical)))
  const missing = round((use ?? 0) + item.minimum - available - item.incoming)
  // Count first: buying against a balance that cannot exist only hides the mistake.
  const pack = item.recipeYield ? null : item.supplier?.pack, packs = pack && Math.ceil(missing / pack.size - 1e-9)
  const purchase = missing > 0 && !doubts.includes("negative") ? { quantity: pack && packs ? round(packs * pack.size) : roundUp(missing), ...(packs && { packs }), use, until: projection && until } : null

  const next = services[0]
  const [early, late] = projection?.shortage ?? [null, null]
  const risk: Risk | null = available < 0 || (available === 0 && (active.length > 0 || item.minimum > 0)) ? "out"
    : late && late === next ? "next"
    : early && early === next ? "maybe"
    : early && early <= until ? "coverage"
    : available <= item.minimum ? "minimum" : null

  const last = early && lead ? addDays(early, -lead) : null
  return { ...base, available, coverage, lead, orderBy: last && last < calendar.today ? calendar.today : last, state, doubts, projection, purchase, risk,
    history: { from: days[0]?.day ?? null, to: days.at(-1)?.day ?? null, days: days.length, uses: active.length, adjusted, spikes,
      used: round(sum(days.map(day => day.used))), lost: round(sum(days.map(day => day.lost))) } }
}

const order: Risk[] = ["out", "next", "maybe", "coverage", "minimum"]
/** Most urgent first: by risk, then by the earliest shortage, then by name. */
export function buySoon(items: Forecast[]) {
  const date = (item: Forecast) => item.projection?.shortage[0] ?? "9999"
  return items.filter(item => item.risk).sort((a, b) => order.indexOf(a.risk!) - order.indexOf(b.risk!)
    || date(a).localeCompare(date(b)) || a.name.localeCompare(b.name, "pt-BR"))
}
/** What to buy from each supplier, most urgent supplier first. Without a known one comes last. */
export function shoppingList(items: Forecast[]) {
  const groups = new Map<number | null, { supplier: Seller | null; items: Forecast[] }>()
  for (const item of buySoon(items)) {
    if (!item.purchase || item.recipeYield) continue
    const id = item.supplier?.id ?? null, group = groups.get(id)
    if (group) group.items.push(item)
    else groups.set(id, { supplier: item.supplier ?? null, items: [item] })
  }
  return [...groups.values()].sort((a, b) => Number(!a.supplier) - Number(!b.supplier))
}
/** Tracked ingredients whose use cannot be projected. An idle one is known not to be used. */
export const withoutForecast = (items: Forecast[]) => items.filter(item => !item.projection && item.state !== "idle")
/** Expected or possible shortage by the end of the next service. */
export const atNextService = (items: Forecast[]) => buySoon(items).filter(item => ["out", "next", "maybe"].includes(item.risk!))

export const daysText = (n: number) => n + (n === 1 ? " dia" : " dias")
/** How long the balance lasts, from busy days to ordinary ones. */
export function lastsText([least, most]: Projection["lasts"]) {
  if (least === null) return "Mais de " + horizonDays + " dias"
  if (most === null) return daysText(least) + " ou mais"
  if (most === 0) return "Menos de 1 dia"
  if (least === most) return "Cerca de " + daysText(most)
  return least === 0 ? "Até " + daysText(most) : least + " a " + daysText(most)
}
/** A recorded quantity, exact. Thousands of g and ml read as kg and L; un and porção never convert. */
export function quantityText(quantity: number, unit: Unit) {
  const big = Math.abs(quantity) >= 1000 ? larger[unit] : undefined
  return (big ? quantity / 1000 : quantity).toLocaleString("pt-BR", { maximumFractionDigits: big ? 6 : 3 }) + " " + (big ?? unit)
}
/** An estimate, with two significant digits so it never looks measured. */
export const estimateText = (quantity: number, unit: Unit) => quantityText(Number(quantity.toPrecision(2)), unit)
