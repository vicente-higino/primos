import type { OrderSource } from "../domain.ts"

// From the first purchase to the second. A customer enters the share of a deadline only once that deadline is over for them, so someone who
// came yesterday never counts as not having returned in 30 days.

export const returnWindows = [7, 14, 30, 60] as const
export type ReturnWindow = typeof returnWindows[number]
/** The deadline of the lists by product and channel. */
export const mainWindow = 30
export const secondRules = { /** Customers whose deadline is over before a share is shown. */ customers: 10, /** Records this new cannot tell a first purchase from a first one written down. */ startDays: 60 } as const

/** One customer whose first purchase on record is in the period. */
export type FirstPurchase = { customer: number; /** Whole days since the first purchase. */ age: number; /** Days until they bought on another day. Null while they have not. */ after: number | null
  source: OrderSource; products: string[]; /** They may have bought before Primos kept it. */ unsure: boolean }
export type Returned = { customers: number; returned: number; /** Null with too few customers. */ rate: number | null }
export type ReturnRow = Returned & { key: string; name: string; /** Clearly above everyone else's share, beyond chance. */ above: boolean }
export type SecondReport = { from: string; to: string; /** Every first purchase of the period, and those that came back so far, whatever the time. */ customers: number; again: number; unsure: number
  windows: (Returned & { days: ReturnWindow; /** Customers whose deadline is still running. */ open: number })[]; /** Median days, among those who came back within 60 and had 60 to do it. */ typicalDays: number | null
  products: ReturnRow[]; chosen: { key: string; name: string; customers: number }[]; sources: ReturnRow[] }

/** Lower end of a share with 95% confidence (Wilson). Small samples end up far below what they show. */
export function lowerShare(part: number, whole: number, z = 1.96) {
  if (!whole) return 0
  const p = part / whole, z2 = z * z
  return Math.max(0, (p + z2 / (2 * whole) - z * Math.sqrt((p * (1 - p) + z2 / (4 * whole)) / whole)) / (1 + z2 / whole))
}
export const median = (values: number[]) => { if (!values.length) return null; const sorted = [...values].sort((a, b) => a - b), half = sorted.length >> 1; return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2 }

const over = (row: FirstPurchase, days: number) => row.age > days
const back = (row: FirstPurchase, days: number) => row.after !== null && row.after <= days
export function returned(rows: FirstPurchase[], days: number): Returned {
  const ended = rows.filter(r => over(r, days)), count = ended.filter(r => back(r, days)).length
  return { customers: ended.length, returned: count, rate: ended.length >= secondRules.customers ? count / ended.length : null }
}
export function secondReport(rows: FirstPurchase[], period: { from: string; to: string }, productName: (id: string) => string | undefined, sourceName: (source: OrderSource) => string): SecondReport {
  const by = (keys: (row: FirstPurchase) => string[], name: (key: string) => string | undefined): ReturnRow[] => {
    const groups = new Map<string, FirstPurchase[]>()
    for (const row of rows) for (const key of new Set(keys(row))) groups.set(key, [...groups.get(key) ?? [], row])
    return [...groups].flatMap(([key, list]) => {
      const label = name(key), own = returned(list, mainWindow)
      if (!label || own.rate === null) return []
      // Against the customers without it, so a popular product is not compared with itself.
      const mine = new Set(list), others = returned(rows.filter(r => !mine.has(r)), mainWindow)
      return [{ key, name: label, ...own, above: others.rate !== null && lowerShare(own.returned, own.customers) > others.rate }]
    }).sort((a, b) => b.rate! - a.rate! || b.customers - a.customers || a.name.localeCompare(b.name, "pt-BR"))
  }
  const chosen = new Map<string, number>()
  for (const row of rows) for (const id of new Set(row.products)) chosen.set(id, (chosen.get(id) ?? 0) + 1)
  const longest = returnWindows.at(-1)!
  return { ...period, customers: rows.length, again: rows.filter(r => r.after !== null).length, unsure: rows.filter(r => r.unsure).length,
    windows: returnWindows.map(days => ({ days, ...returned(rows, days), open: rows.filter(r => !over(r, days)).length })),
    typicalDays: (values => values.length >= secondRules.customers ? median(values) : null)(rows.flatMap(r => over(r, longest) && back(r, longest) ? [r.after!] : [])),
    products: by(r => r.products, productName).slice(0, 15), sources: by(r => [r.source], key => sourceName(key as OrderSource)),
    chosen: [...chosen].flatMap(([key, customers]) => { const name = productName(key); return name ? [{ key, name, customers }] : [] }).sort((a, b) => b.customers - a.customers || a.name.localeCompare(b.name, "pt-BR")).slice(0, 8) }
}
