import type { MenuItem, Option, Portion } from "../catalog.ts"
import type { MistakeKind, Snapshot } from "./model.ts"

/** One mistake a manager confirmed and wrote without anybody's data, in the file of Baixar exemplos. Options are named, since their ids mean nothing on another menu. */
export type Example = {
  id: number; kind: MistakeKind; /** Pointed at in the conversation, so nobody said what the order should be. */ marked: boolean
  /** One message of the customer each. [Retirada] is a button they tapped. */ say: string[]
  /** As the team left it, and as the agent had written it. */ order: Snapshot; was: Snapshot
}

/** The file of Baixar exemplos. The menu goes with them, as it is then, so the tests never fall behind it. */
export type ExampleFile = { menu: MenuItem[]; examples: Example[] }
/** The menu without what customers cannot see: weights, ingredient links, packaging, stock and the prices of other channels. The file goes to a public repository. */
export function publicMenu(items: MenuItem[]): MenuItem[] {
  const parts = (list: Portion[]) => list.map(({ name, amount, unit, station, removable }) => ({ name, amount: unit === "un" ? amount : 1, unit, station, ...(removable ? { removable } : {}) }))
  const prices = <T extends { prices?: MenuItem["prices"] }>({ prices: p }: T) => p?.WhatsApp === undefined ? {} : { WhatsApp: p.WhatsApp }
  const option = ({ id, station, label, price, ...o }: Option): Option => ({ id, ...(station ? { station } : {}), label, price, parts: parts(o.parts), prices: prices(o) })
  return items.filter(i => i.availability !== "archived").map(({ id, name, category, station, base, groups, extras, limit, removable, components, routes, halfExtras, extrasLinkId, ...i }) => ({ id, name, category, station, base, limit, removable, minutes: null, availability: "active", parts: parts(i.parts), prices: prices(i),
    groups: groups.map(({ min, max, label, options, defaultLabel, linkId, extraPrice, halves }) => ({ min, max, label, defaultLabel, linkId, extraPrice, halves, options: options.map(option) })), extras: extras.map(option),
    ...(components ? { components } : {}), ...(routes ? { routes } : {}), ...(halfExtras ? { halfExtras } : {}), ...(extrasLinkId ? { extrasLinkId } : {}) }))
}

/** The choices of a line by name instead of id, or back to the ids of this menu with `back`. What is not on the menu stays as it was. */
export function renamed(changes: Record<string, string>, product: MenuItem | undefined, items: MenuItem[], back = false): Record<string, string> {
  const names = new Map<string, string>(), add = (p: MenuItem | undefined, id = "", name = "") => { for (const g of p?.groups ?? []) for (const o of g.options) names.set(id + "#" + o.id, name + "#" + g.label + ": " + o.label) }
  add(product)
  const parts = (product?.components ?? []).flatMap(c => { const child = items.find(p => p.id === c.productId); return child ? [{ child, id: "@" + child.id + ":", name: "@" + child.name + ":" }] : [] })
  for (const { child, id, name } of parts) add(child, id, name)
  const swap = new Map([...names].map(([id, name]) => back ? [name, id] : [id, name]))
  return Object.fromEntries(Object.entries(changes).map(([key, value]) => {
    const part = parts.find(p => key.startsWith(back ? p.name : p.id))
    return [swap.get(key) ?? (part ? back ? part.id + key.slice(part.name.length) : part.name + key.slice(part.id.length) : key), value]
  }))
}
