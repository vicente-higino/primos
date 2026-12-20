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

export type TimesReport = {
  filter: TimesFilter
  /** First restaurant day included, YYYY-MM-DD. */
  first: string
  /** Order created → order ready, against its promised deadline. */
  orders: TimeFigure | null
  /** Waiting is pending → Iniciar preparo, work is Iniciar preparo → Pronto. Late compares Pronto with the order deadline.
   * `bursts` is the share (0 to 1) of all Pronto taps, dropped ones included, made in a burst.
   * `work` uses only the `worked` tickets; `together` counts tickets started and marked ready within `quickSeconds`. */
  stations: { station: Station; count: number; wait: number; work: number; worked: number; together: number; p90: number; late: number; dropped: number; bursts: number
    /** Median number of tickets in preparation at once (at the midpoint of each ticket's work), at least 1. */
    parallel: number }[]
  /** Orders holding a single product line: order created → ready, against the Preparo the order was promised with. */
  products: (TimeFigure & { id: string; name: string })[]
  /** Em rota → Entregue against the area's Trajeto; late compares Entregue with the promised arrival. */
  areas: (TimeFigure & { id: string; name: string })[]
  excluded: { canceled: number; edited: number }
}

/** At this share of Pronto taps made in bursts or more, a station's times are flagged as doubtful. */
export const doubtfulBursts = 0.3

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
