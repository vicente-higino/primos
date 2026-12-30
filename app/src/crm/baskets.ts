import type { MenuItem } from "../catalog.ts"
import type { OrderSource, RestaurantOrder } from "../domain.ts"
import { unitContribution, unitMargin } from "../financial/simulator.ts"
import { lowerShare } from "./second.ts"

// What goes together in one order. Only counting: the server reads finished, paid orders and these rules decide what is worth showing.

export const pairRules = {
  days: 180, /** Orders with the first product, and with both. */ orders: 30, together: 10,
  /** Least share of the orders with A that take B, and how much more often than in every order. */ share: .1, lift: 1.2,
  /** What is offered with a product costs at most this many times its price: fries with a burger, never a pizza with a drink. */ dearest: 2,
  /** 99% confidence, since hundreds of pairs are compared at once. */ z: 2.58,
} as const
export const comboRules = { together: 15, /** Of the separate prices, to start from. */ price: .93 } as const
export const extraRules = { lines: 30, taken: 10, share: .05 } as const

/** Equal orders counted together. `products` were chosen and paid. `covered` came inside a combo or for free, so nobody chose them. */
export type Basket = { products: string[]; covered: string[]; source: OrderSource; type: RestaurantOrder["orderType"]; orders: number }
/** `from` is a product, or "category:" and its name. */
export type Pair = {
  from: string; to: string; withFrom: number; withTo: number; both: number; total: number
  /** Share of the orders with `from` that take `to`, the same share over every order, and one over the other. */
  confidence: number; base: number; lift: number
  /** Orders with `from` and without `to`, and those without anything of its category either. */
  without: number; missing: number
}
type Listed = Pick<MenuItem, "id" | "category" | "availability">
export const categoryKey = (name: string) => "category:" + name
export const isCategory = (key: string) => key.startsWith("category:")

/** Every pair worth trusting, the strongest first. Products of one category replace each other, so they are never paired. */
export function findPairs(baskets: Basket[], menu: Listed[]): Pair[] {
  const listed = new Map(menu.filter(i => i.availability === "active").map(i => [i.id, i])), categories = new Map(menu.map(i => [i.id, i.category])), total = baskets.reduce((sum, b) => sum + b.orders, 0)
  const single = new Map<string, number>(), both = new Map<string, Map<string, number>>()
  const keysOf = (b: Basket) => { const ids = [...new Set(b.products)]; return [...ids, ...new Set(ids.flatMap(id => categories.has(id) ? [categoryKey(categories.get(id)!)] : []))] }
  for (const b of baskets) {
    const keys = keysOf(b), taken = keys.filter(k => listed.has(k))
    for (const key of keys) single.set(key, (single.get(key) ?? 0) + b.orders)
    for (const from of keys) for (const to of taken) if (from !== to) { const row = both.get(from) ?? new Map<string, number>(); both.set(from, row.set(to, (row.get(to) ?? 0) + b.orders)) }
  }
  const found: Pair[] = []
  for (const [from, row] of both) {
    const category = isCategory(from) ? from.slice(9) : listed.get(from)?.category, withFrom = single.get(from)!
    if (category === undefined || withFrom < pairRules.orders) continue
    for (const [to, n] of row) {
      const withTo = single.get(to)!, confidence = n / withFrom, base = withTo / total
      if (listed.get(to)!.category === category || n < pairRules.together || confidence < pairRules.share || confidence / base < pairRules.lift || lowerShare(n, withFrom, pairRules.z) <= base) continue
      found.push({ from, to, withFrom, withTo, both: n, total, confidence, base, lift: confidence / base, without: 0, missing: 0 })
    }
  }
  const byFrom = new Map<string, Pair[]>()
  for (const pair of found) byFrom.set(pair.from, [...byFrom.get(pair.from) ?? [], pair])
  for (const b of baskets) for (const from of keysOf(b)) for (const pair of byFrom.get(from) ?? []) {
    if (b.products.includes(pair.to) || b.covered.includes(pair.to)) continue
    pair.without += b.orders
    if (lacks(b, listed.get(pair.to)!.category, categories)) pair.missing += b.orders
  }
  return found.sort((a, b) => b.confidence - a.confidence || b.lift - a.lift || a.from.localeCompare(b.from) || a.to.localeCompare(b.to))
}
/** The pairs worth offering: the second product is an addition to the first one, not a bigger purchase. Prices of today, and the average of a category. */
export function offers<T extends Pair>(pairs: T[], menu: (Pick<MenuItem, "id" | "category" | "availability"> & { price: number })[]): T[] {
  const price = new Map(menu.map(i => [i.id, i.price])), groups = new Map<string, number[]>()
  for (const i of menu) if (i.availability === "active") groups.set(categoryKey(i.category), [...groups.get(categoryKey(i.category)) ?? [], i.price])
  const of = (key: string) => { const list = groups.get(key); return list ? list.reduce((a, b) => a + b, 0) / list.length : price.get(key) ?? 0 }
  return pairs.filter(p => of(p.to) > 0 && of(p.to) <= of(p.from) * pairRules.dearest)
}
const lacks = (b: Basket, category: string, categories: ReadonlyMap<string, string>) => ![...b.products, ...b.covered].some(id => categories.get(id) === category)

/** One order may miss several things. Each is given only to the first pair it fits, so totals never count an order twice. */
export function missedOnce(baskets: Basket[], pairs: Pick<Pair, "from" | "to">[], menu: Listed[]): number[] {
  const categories = new Map(menu.map(i => [i.id, i.category])), counts = pairs.map(() => 0)
  for (const b of baskets) { const at = pairs.findIndex(p => b.products.includes(p.from) && lacks(b, categories.get(p.to)!, categories)); if (at >= 0) counts[at] += b.orders }
  return counts
}
/** Share of these orders that leave with packaging. */
export function awayShare(baskets: Basket[], keep: (basket: Basket) => boolean) {
  const mine = baskets.filter(keep), all = mine.reduce((sum, b) => sum + b.orders, 0)
  return all ? mine.filter(b => b.type !== "Dine in").reduce((sum, b) => sum + b.orders, 0) / all : 1
}

// ---- Combos

export type ComboIdea = { products: string[]; together: number; /** A combo on the menu with some of the same products. */ like: string | null }
/** Twos and threes of different categories that people already order together and no combo sells yet. */
export function comboIdeas(baskets: Basket[], pairs: Pair[], menu: Pick<MenuItem, "id" | "name" | "category" | "availability" | "components">[]): ComboIdea[] {
  const single = new Map(menu.filter(i => i.availability === "active" && !i.components?.length).map(i => [i.id, i])), total = baskets.reduce((sum, b) => sum + b.orders, 0)
  const joined = new Set(pairs.filter(p => single.has(p.from) && single.has(p.to)).map(p => [p.from, p.to].sort().join("|"))), counts = new Map<string, number>(), add = (key: string, n: number) => counts.set(key, (counts.get(key) ?? 0) + n)
  for (const b of baskets) {
    const ids = [...new Set(b.products)].filter(id => single.has(id)).sort()
    for (const [i, x] of ids.entries()) { add(x, b.orders); for (const [j, y] of ids.entries()) if (j > i) { add(x + "|" + y, b.orders); for (const [k, z] of ids.entries()) if (k > j) add(`${x}|${y}|${z}`, b.orders) } }
  }
  const combos = menu.filter(i => i.availability !== "archived" && i.components?.length).map(i => ({ name: i.name, parts: i.components!.map(c => c.productId) }))
  const share = (...ids: string[]) => (counts.get(ids.join("|")) ?? 0) / total
  return [...counts].flatMap(([key, together]) => {
    const ids = key.split("|"), [x, y, z] = ids
    if (ids.length < 2 || together < comboRules.together || new Set(ids.map(id => single.get(id)!.category)).size < ids.length) return []
    // Three together have to say more than a pair that happens to meet a popular product.
    if (ids.length === 2 ? !joined.has(key) : share(...ids) < pairRules.lift * Math.max(share(x, y) * share(z), share(x, z) * share(y), share(y, z) * share(x))) return []
    if (combos.some(c => c.parts.length === ids.length && ids.every(id => c.parts.includes(id)))) return []
    return [{ products: ids, together, like: combos.find(c => ids.filter(id => c.parts.includes(id)).length > 1)?.name ?? null }]
  }).sort((a, b) => b.together - a.together || b.products.length - a.products.length || a.products.join().localeCompare(b.products.join()))
}
/** A price ending in ,90 near 93% of the separate prices, always below them. Only a start for the simulation. */
export function startingCombo(separate: number) { const price = Math.round((separate * comboRules.price - 90) / 100) * 100 + 90; return price > 0 && price < separate ? price : Math.max(0, separate - 1) }
export type ComboInput = { separate: number; /** Null hides what depends on it. */ cost: number | null; price: number; /** Orders that already take everything, and those a combo would add. */ joint: number; extra: number }
/** Whoever already buys everything would pay less, and only new orders bring something. Amounts in centavos. */
export function simulateCombo({ separate, cost, price, joint, extra }: ComboInput) {
  const given = joint * (separate - price), costs = { cost: cost ?? 0, percent: 0, fixed: 0 }, unit = cost === null ? null : unitContribution(price, costs)
  return { discount: separate - price, share: separate > 0 ? (separate - price) / separate : 0, given, revenue: extra * price - given, unit, margin: cost === null ? null : unitMargin(price, costs), difference: unit === null ? null : extra * unit - given,
    /** New orders that pay for the discount of the others. Null when each one leaves nothing. */ needed: unit === null || unit <= 0 ? null : Math.max(0, Math.ceil(given / unit - 1e-6)) }
}

/** What an acceptance rate would bring, if it happened. */
export function simulateUpsell({ missing, rate, price, cost }: { missing: number; rate: number; price: number; cost: number | null }) {
  const units = Math.round(missing * rate)
  return { units, salesCents: units * price, contributionCents: cost === null ? null : Math.round(units * (price - cost)) }
}

// ---- What the screens receive

type Costed = { /** Normal price today, in centavos. */ price: number; /** Null without permission or with a cost missing. */ cost: number | null }
export type Opportunity = Pair & Costed & { fromName: string; toName: string; /** Of the second product. */ category: string; /** Orders of this pair that no other one of the list counts. */ once: number }
export type ExtraUse = { product: string; name: string; extra: string; lines: number; taken: number; price: number; contribution: number | null }
export type CategoryExtras = { category: string; lines: number; taken: number; low: boolean }
export type Combo = ComboIdea & { names: string[]; separate: number; cost: number | null }
export type QuietDay = { weekday: number; days: number; orders: number; perDay: number; quiet: boolean }
export type Opportunities = { from: string; to: string; orders: number; /** The person may see costs. */ costs: boolean; opportunities: Opportunity[]; pairs: (Pair & { fromName: string; toName: string })[]; combos: Combo[]; extras: ExtraUse[]; categories: CategoryExtras[]; weekdays: QuietDay[] }

/** Weekdays with at least four open days, quiet when they sell under 80% of the average open day. */
export function quietDays(days: { weekday: number; orders: number }[]): QuietDay[] {
  const average = days.length ? days.reduce((sum, d) => sum + d.orders, 0) / days.length : 0
  return [1, 2, 3, 4, 5, 6, 7].flatMap(weekday => { const mine = days.filter(d => d.weekday === weekday), orders = mine.reduce((sum, d) => sum + d.orders, 0); return mine.length >= 4 ? [{ weekday, days: mine.length, orders, perDay: orders / mine.length, quiet: orders / mine.length < average * .8 }] : [] })
}

