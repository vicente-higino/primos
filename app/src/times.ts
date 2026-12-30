import type { Station } from "./domain.ts"

/** Filters of the Tempos report in Gestão. Day parts and weekdays use America/Sao_Paulo time. */
export const periods = [7, 28, 90] as const
export const dayParts = ["all", "lunch", "dinner"] as const
export const weekParts = ["all", "weekdays", "weekends"] as const
export type TimesFilter = { days: typeof periods[number]; part: typeof dayParts[number]; week: typeof weekParts[number] }

/** Orders created before this hour count as lunch, from it on as dinner. */
export const dinnerFrom = 16
/** Below this many orders a figure is shown as "poucos dados". */
export const minimumSample = 20
/** A measured time longer than this is treated as a forgotten tap, counted as dropped and left out. */
export const outlierMinutes = 120
/** Pronto taps at one station closer together than this are counted as marked in a burst. */
export const burstSeconds = 20
/** Pronto tapped this soon after Iniciar preparo means both were tapped together, so the ticket has no work time. */
export const quickSeconds = 15

/** Minutes. `late` is the share (0 to 1) that finished after the promised time. */
export type TimeFigure = { count: number; planned: number | null; median: number; p90: number; late: number; dropped: number }

/**
 * One station's tickets in a period, in minutes. Every finished ticket is in exactly one of `usable`, `together`,
 * `unstarted` and `dropped`. Queue and preparation come only from usable tickets: when both taps come together,
 * nobody knows when the work began, so neither part can be told from the total.
 */
export type StationTimes = {
  station: Station
  finished: number
  /** Iniciar preparo and Pronto at least `quickSeconds` apart. */
  usable: number
  /** Both taps within `quickSeconds`. */
  together: number
  /** Finished without an Iniciar preparo tap, such as an order imported already in preparation. */
  unstarted: number
  /** Over `outlierMinutes` in total, left out of every figure. */
  dropped: number
  /** Share (0 to 1) of all Pronto taps, dropped ones included, made in a burst. */
  bursts: number
  /** Median from the moment the ticket could be started to Iniciar preparo. Embalagem can start once the other stations are ready. */
  queue: number | null
  /** Median Iniciar preparo → Pronto. */
  work: number | null
  /** Queue and preparation together, median and 90th percentile, from every ticket except dropped ones. */
  total: number | null
  p90: number | null
  /** Share finished a minute or more after the order deadline, and from `warningMinutes` before it until then ("próximos do prazo" in Cozinha). */
  late: number
  tight: number
  /** Median number of tickets in preparation at once (at the midpoint of each ticket's work), at least 1. */
  parallel: number
}

export type TimesReport = {
  filter: TimesFilter
  /** First restaurant day included, YYYY-MM-DD. */
  first: string
  /** Order created → order ready, against its promised deadline. */
  orders: TimeFigure | null
  /** Order created → finished: handed over, or delivered. Has no planned time. */
  fulfilled: TimeFigure | null
  /** `before` is the same station and filters over the equally long period just before. */
  stations: (StationTimes & { before: StationTimes | null })[]
  /** The figures that decide whether open work is added to new deadlines: always `loadFilter`, whatever the filter. */
  load: StationTimes[]
  /** Orders holding a single product line: order created → ready, against the Preparo the order was promised with. */
  products: (TimeFigure & { id: string; name: string })[]
  /** Em rota → Entregue against the area's Trajeto; late compares Entregue with the promised arrival. */
  areas: (TimeFigure & { id: string; name: string })[]
  excluded: { canceled: number; edited: number }
}

/** At this share of unusable tickets, or of Pronto taps made in bursts, a station's times are not trusted. */
export const doubtfulShare = 0.3

/** The kitchen load uses the last 28 days, every hour and weekday. */
export const loadFilter: TimesFilter = { days: 28, part: "all", week: "all" }

export type TimingIssue = "together" | "unstarted" | "dropped" | "bursts" | "few"

/**
 * Why a station's queue and preparation times cannot be trusted, most important first. Empty when they can.
 * A full sample is not enough: twenty good tickets among hundreds tapped together do not speak for the station.
 */
export function timingIssues(row: StationTimes): TimingIssue[] {
  const issues: TimingIssue[] = []
  if (row.finished && (row.finished - row.usable) / row.finished >= doubtfulShare)
    issues.push((["together", "unstarted", "dropped"] as const).reduce((most, kind) => row[kind] > row[most] ? kind : most))
  if (row.bursts >= doubtfulShare) issues.push("bursts")
  if (row.usable < minimumSample) issues.push("few")
  return issues
}

/** Reliable, only short of tickets, or recorded in a way that says little about the work. */
export function timingQuality(row: StationTimes) {
  const [issue] = timingIssues(row)
  return !issue ? "reliable" : issue === "few" ? "few" : "unreliable"
}

/** Change from `before` to `now` in minutes, or null unless both periods can be trusted. */
export function change(now: StationTimes, before: StationTimes | null, part: "queue" | "work" | "total") {
  if (!before) return null
  // The total does not depend on Iniciar preparo, only on enough tickets and on Pronto tapped as each one is done.
  const trusted = (row: StationTimes) => part === "total"
    ? row.finished - row.dropped >= minimumSample && row.bursts < doubtfulShare && row.dropped / row.finished < doubtfulShare
    : timingIssues(row).length === 0
  const [a, b] = [now[part], before[part]]
  return a !== null && b !== null && trusted(now) && trusted(before) ? Math.round((a - b) * 10) / 10 : null
}

/** Minutes each open ticket adds to the station's load: its preparation shared by the tickets it usually prepares at once. Null when untrusted. */
export function ticketMinutes(row: StationTimes) {
  return row.work && timingIssues(row).length === 0 ? row.work / row.parallel : null
}

/**
 * The time to suggest instead of `current`, or null. Suggests the time 9 in 10 orders met, rounded up,
 * only from a full sample of trusted records and only when it differs by at least 2 minutes and 10 %.
 * A suggestion never changes anything by itself: staff copy it into the editor and publish.
 */
export function suggestion(figure: TimeFigure | undefined, current: number | null | undefined, doubtful = false) {
  if (!figure || doubtful || figure.count < minimumSample) return null
  const next = Math.max(1, Math.ceil(figure.p90))
  if (current == null) return next
  return Math.abs(next - current) >= Math.max(2, current * 0.1) ? next : null
}

const number = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 })
export const minutes = (value: number) => number.format(value < 10 ? value : Math.round(value)) + " min"
export const plural = (count: number, one: string, many: string) => count + " " + (count === 1 ? one : many)
export const orders = (count: number) => plural(count, "pedido", "pedidos")

/** The most a busy kitchen may add to a new order's deadline (owner decision, 2026-12-19). */
export const backlogCap = 30

/** Minutes of open work per station, from the queue snapshot. Stations without trusted measurements are absent. */
export type KitchenLoad = Partial<Record<Station, number>>

/** Minutes a new order waits for the busiest station on its route, rounded up and capped. */
export function kitchenDelay(load: KitchenLoad | undefined, stations: Iterable<Station>) {
  let busiest = 0
  for (const station of stations) busiest = Math.max(busiest, load?.[station] ?? 0)
  return Math.min(backlogCap, Math.ceil(busiest))
}
