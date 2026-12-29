import type { Group, MenuItem, Option } from "./catalog.ts"
import type { Station } from "./domain.ts"
import { priceKey, pricedAs } from "./channelPrices.ts"
import { usesHalves } from "./recipes.ts"
import { money } from "./ticketLabels.ts"
import { linkedRules } from "./groupRules.ts"
import { samePortion } from "./flavours.ts"

/** The names offered while typing an ingredient, drawn once by IngredientCatalog. */
export const catalogList = "ingredient-catalog"

/** Option edits keep their position. Insertions and deletions keep the other option objects. */
export function editedDefault(label: string | undefined, before: Option[], after: Option[]) {
  if (!label) return undefined
  const index = before.findIndex(o => o.label.trim() === label)
  if (index < 0) return undefined
  const next = before.length === after.length ? after[index] : after.find(o => o === before[index])
  return next?.label.trim() || undefined
}

export function groupLimitParts(group: Group): [string, string?] {
  if (group.halves) return ["Meio a meio"]
  const min = group.min ?? 1, max = group.max ?? 1
  if (group.extraPrice === undefined) return [min + " a " + max]
  const included = group.defaultLabel ? min + "× " + group.defaultLabel : min + (min === 1 ? " incluso" : " inclusos")
  return max > min ? [included, "até " + max + " · +" + money(group.extraPrice) + " por extra"] : [included]
}

export function groupLimits(group: Group) {
  return groupLimitParts(group).join(" · ")
}

/** A free name for a copy: “Molho (cópia)”, then “Molho (cópia 2)”. */
export function copyLabel(label: string, taken: string[]) {
  const used = new Set(taken.map(name => name.trim().toLowerCase()))
  if (!used.has(label.trim().toLowerCase())) return label
  for (let n = 1; ; n++) {
    const suffix = n === 1 ? " (cópia)" : ` (cópia ${n})`
    const name = label.trim().slice(0, 100 - suffix.length) + suffix
    if (!used.has(name.toLowerCase())) return name
  }
}

/** Options without their IDs, so the server issues new ones. Work at the source's main station moves to the target's. */
export function copyOptions(options: Option[], from: Station, to: Station): Option[] {
  const move = <T extends { station?: Station }>(entry: T): T => from !== to && entry.station === from ? { ...entry, station: to } : entry
  return options.map(({ id: _id, stockOut: _stock, ...option }) => ({ ...move(option), parts: option.parts.map(move) }))
}

/** An independent copy: no link and new option IDs. */
export function copyGroup({ linkId: _link, samePrices: _same, ...group }: Group, from: Station, to: Station, taken: string[]): Group {
  return { ...group, label: copyLabel(group.label, taken), options: copyOptions(group.options, from, to) }
}

// getRandomValues also works on the plain-HTTP phone test launcher, where randomUUID does not.
export const newLinkId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("")

/** Other products sharing this linked group, including an unlinked group it is about to link. */
export function linkedProducts(group: Group, item: MenuItem, items: MenuItem[]) {
  return items.flatMap(product => {
    const match = product.id !== item.id && linkedGroup(group, product)
    return match ? [{ product, group: match }] : []
  })
}
function linkedGroup(group: Group, product: MenuItem) {
  if (!group.linkId) return undefined
  return product.groups.find(g => g.linkId === group.linkId
    || (!g.linkId && g.options.some(o => group.options.some(m => m.id && m.id === o.id))))
}

/** Other products sharing this product's linked add-ons, including an unlinked product it is about to link. */
export function linkedExtras(item: MenuItem, items: MenuItem[]) {
  if (!item.extrasLinkId) return []
  return items.filter(p => p.id !== item.id && (p.extrasLinkId === item.extrasLinkId
    || (!p.extrasLinkId && p.extras.some(o => item.extras.some(m => m.id && m.id === o.id)))))
}

/** What linked add-ons share, leaving out each product's prices and quantities. */
export function extrasShape(item: MenuItem) {
  // Half pricing as charged: a pizza without the stored flag still charges add-ons per half.
  return JSON.stringify({ limit: item.limit, halfExtras: usesHalves(item),
    extras: item.extras.map(({ price: _p, prices: _c, stockOut: _s, parts, ...o }) => ({ ...o, parts: parts.map(({ amount: _a, ...p }) => p) })) })
}

/** Linked add-ons as `product` has them: its price and ingredient quantities for each add-on it already has. */
export function ownExtras(extras: Option[], product: MenuItem): Option[] {
  return extras.map(o => {
    const theirs = o.id ? product.extras.find(m => m.id === o.id) : undefined
    return theirs ? { ...pricedAs(o, theirs), parts: o.parts.map(p => { const q = theirs.parts.find(x => samePortion(x, p)); return q ? { ...p, amount: q.amount } : p }) } : o
  })
}

/**
 * Add-ons for linking `item` to `source`: the source's list and IDs. An add-on this product already has under the
 * same name keeps its price and ingredient quantities, so pizza sizes keep their scaling.
 */
export function linkExtras(item: MenuItem, source: MenuItem): Option[] {
  return source.extras.map(({ stockOut: _s, ...o }) => {
    const mine = item.extras.find(m => m.label.trim().toLowerCase() === o.label.trim().toLowerCase())
    return mine ? { ...pricedAs(o, mine), parts: o.parts.map(p => { const own = mine.parts.find(q => samePortion(q, p)); return own ? { ...p, amount: own.amount } : p }) } : o
  })
}

/**
 * Asks before publishing `item` when its linked groups would change other products.
 * Returns whether to go ahead.
 */
export function confirmLinked(item: MenuItem, items: MenuItem[], quantityChanges: string[] = []) {
  const extraValues = (p: MenuItem) => JSON.stringify(p.extras.map(o => [o.id, priceKey(o), o.parts.map(q => q.amount)]))
  const reached = [...new Set([...quantityChanges, ...item.groups.flatMap(group => linkedProducts(group, item, items)
    .filter(link => linkedShape(link.group) !== linkedShape({ ...group, ...linkedRules(group, link.group) })
      || (group.samePrices && (optionPrices(link.group) !== optionPrices(group) || linkedShape(link.group) !== linkedShape(group)
        || link.group.extraPrice !== group.extraPrice)))
    .map(link => link.product.name)),
    ...linkedExtras(item, items).filter(p => extrasShape(p) !== extrasShape(item) || (item.extrasSamePrices && extraValues(p) !== extraValues(item)))
      .map(p => p.name)])]
  const sync = item.groups.some(group => group.samePrices && linkedProducts(group, item, items).length)
    || (!!item.extrasSamePrices && linkedExtras(item, items).length > 0)
  return !reached.length || window.confirm((sync ? "Itens vinculados, seus preços e quantidades também mudam em: " : "Itens vinculados também mudam em: ")
    + reached.join(", ") + ".")
}

export const optionPrices = (group: Group) => JSON.stringify(group.options.map(o => [o.id, priceKey(o)]))

/** What a link shares, leaving out each product's prices and, for pizza flavours, its quantities. */
export function linkedShape(group: Group) {
  const { label, min, max, defaultLabel, options, halves } = group
  return JSON.stringify({ label, min: min ?? 1, max: max ?? 1, defaultLabel, halves: !!halves, options: options.map(({ price: _p, prices: _c, stockOut: _s, ...o }) =>
    halves ? { ...o, parts: o.parts.map(({ amount: _a, ...p }) => p) } : o) })
}
