import type { Lists } from "./context"
import type { Names, Selector } from "./offers"

/** Names for the sentences that describe an offer. */
export function namesOf(lists: Lists): Names {
  const find = (rows: { id: string | number; name: string }[]) => (id: string | number) => rows.find(r => r.id === id)?.name ?? "item removido"
  return { product: find(lists.products), method: find(lists.methods), area: find(lists.areas), tag: find(lists.tags), segment: find(lists.segments), tier: find(lists.tiers), offer: find(lists.offers) }
}
export const categoriesOf = (lists: Lists) => [...new Set(lists.products.map(p => p.category))].map(name => ({ id: name, name }))
/** Sizes, flavours and add-ons sold with the items of a choice. */
export function optionsOf(lists: Lists, of?: Selector) {
  const limited = !!of && (of.products.length > 0 || of.categories.length > 0)
  const products = lists.products.filter(p => !limited || of.products.includes(p.id) || of.categories.includes(p.category))
  return [...new Set(products.flatMap(p => p.options))].sort((a, b) => a.localeCompare(b, "pt-BR")).map(name => ({ id: name, name }))
}
