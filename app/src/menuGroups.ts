import type { Group, MenuItem, Option } from "./catalog.ts"
import type { Station } from "./domain.ts"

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

/**
 * Asks before publishing `item` when its linked groups would change other products.
 * Returns whether to go ahead.
 */
export function confirmLinked(item: MenuItem, items: MenuItem[]) {
  const reached = [...new Set(item.groups.flatMap(group => linkedProducts(group, item, items)
    .filter(link => linkedShape(link.group) !== linkedShape(group) || (group.samePrices && optionPrices(link.group) !== optionPrices(group)))
    .map(link => link.product.name)))]
  const prices = item.groups.some(group => group.samePrices && linkedProducts(group, item, items).length)
  return !reached.length || window.confirm((prices ? "Os grupos vinculados e seus preços também mudam em: " : "Os grupos vinculados também mudam em: ")
    + reached.join(", ") + ".")
}

export const optionPrices = (group: Group) => JSON.stringify(group.options.map(o => [o.id, o.price]))

/** What a link shares, leaving out each product's prices. */
export function linkedShape(group: Group) {
  const { label, min, max, defaultLabel, options, halves } = group
  return JSON.stringify({ label, min: min ?? 1, max: max ?? 1, defaultLabel, halves: !!halves, options: options.map(({ price: _p, stockOut: _s, ...o }) => o) })
}
