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

/** Minutes. `late` is the share (0 to 1) that finished after the promised time. */
export type TimeFigure = { count: number; planned: number | null; median: number; p90: number; late: number; dropped: number }

export type TimesReport = {
  filter: TimesFilter
  /** First restaurant day included, YYYY-MM-DD. */
  first: string
  /** Order created → order ready, against its promised deadline. */
  orders: TimeFigure | null
  /** Waiting is pending → Iniciar preparo, work is Iniciar preparo → Pronto. Late compares Pronto with the order deadline.
   * `bursts` is the share (0 to 1) of all Pronto taps, dropped ones included, made in a burst. */
  stations: { station: Station; count: number; wait: number; work: number; p90: number; late: number; dropped: number; bursts: number }[]
  /** Orders holding a single product line: order created → ready, against the Preparo the order was promised with. */
  products: (TimeFigure & { id: string; name: string })[]
  /** Em rota → Entregue against the area's Trajeto; late compares Entregue with the promised arrival. */
  areas: (TimeFigure & { id: string; name: string })[]
  excluded: { canceled: number; edited: number }
}
