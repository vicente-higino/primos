import type { MenuItem } from "../catalog.ts"
import type { Draft } from "../recipes.ts"

// The suggestions of Novo pedido. The screen has the rules before an order starts and picks from them alone, against the menu it shows: its
// products are already the ones on sale, at the price of the channel. So a tap never waits, and an old rule never brings back what is out.

/** Products that go with a product, or with anything of a category, the strongest first. Without numbers: staff see no figure. */
export type SuggestionRules = { on: boolean; products: Record<string, string[]>; categories: Record<string, string[]> }
export const noSuggestions: SuggestionRules = { on: false, products: {}, categories: {} }
export const mostSuggestions = 3
/** What a customer's record rules out. `all` when they reported an allergy: nothing is suggested to them. */
export type Avoid = { all: boolean; products: string[] }

type Item = Pick<MenuItem, "id" | "category" | "components" | "packagingOut">
/** Up to three, each of another category and none of a category already in the order. */
export function pickSuggestions<T extends Item>(lines: Pick<Draft, "productId">[], rules: SuggestionRules, items: T[], packed: boolean, avoid?: Avoid): T[] {
  if (!rules.on || !lines.length || avoid?.all) return []
  const byId = new Map(items.map(i => [i.id, i])), inside = lines.flatMap(l => [l.productId, ...byId.get(l.productId)?.components?.map(c => c.productId) ?? []])
  const has = new Set(inside.flatMap(id => byId.get(id)?.category ?? [])), score = new Map<string, number>()
  for (const id of new Set(lines.map(l => l.productId))) {
    const own = rules.products[id] ?? [], category = byId.get(id)?.category
    for (const [at, to] of [...own, ...(category ? rules.categories[category] ?? [] : []).filter(x => !own.includes(x))].entries()) score.set(to, (score.get(to) ?? 0) + 1 / (at + 1))
  }
  const chosen: T[] = []
  for (const [id] of [...score].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))) {
    const item = byId.get(id)
    if (!item || has.has(item.category) || (packed && item.packagingOut) || avoid?.products.includes(id)) continue
    has.add(item.category)
    chosen.push(item)
    if (chosen.length === mostSuggestions) break
  }
  return chosen
}
