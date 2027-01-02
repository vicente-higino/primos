import type { MenuItem, Option, Portion } from "../catalog.ts"
import { normalize } from "../search.ts"
import type { MistakeKind, Snapshot } from "./model.ts"

/** A phone, an e-mail, a link or a street other than Rua Teste. */
export function looksPersonal(text: string) {
  const said = normalize(text)
  return /@|https?:|www\./.test(said) || /\d{7,}/.test(said.replace(/[\s().+-]/g, "")) || /\b(rua|r|av|avenida|travessa|estrada)\b\.? +(?!teste\b)[a-z0-9]/.test(said)
}
/** One mistake a manager confirmed and wrote without anybody's data, in the file of Baixar exemplos. Options are named, since their ids mean nothing on another menu. */
export type Example = {
  id: number; /** When the team corrected it. */ at?: string; kind: MistakeKind; /** Checked by whoever fixed it, only in the copy kept beside the code: from then on it may not come back. */ fixed?: true; /** Pointed at in the conversation, so nobody said what the order should be. */ marked: boolean
  /** One message of the customer each. [Retirada] is a button they tapped. */ say: string[]
  /** As the team left it, and as the agent had written it. */ order: Snapshot; was: Snapshot
} & Partial<Replay>

/** A line of an example that the agent wrote. Every other one is a message of the customer. */
export const agentLine = /^atendente: */i
export type CartState = Snapshot & { /** What the agent had just asked. */ asked?: string }
type Half = "both" | "first" | "second"
/** What the model answered, by the names of the menu instead of its positions. An address is always Rua Teste and a name Fulano. */
export type NamedForm = {
  intent: string; team?: string | null; type: "Delivery" | "Pickup" | null; payment: string | null; change: string | null; name: string | null; category: string | null
  address: Record<"street" | "number" | "complement" | "district" | "reference", string | null> | null
  doubt: { about: string; products: string[]; text: string | null } | null
  edits: { op: "add" | "set" | "remove"; line: number | null; product: string | null; quantity: number | null; without: string[]; note: string | null; choices: { group: string; option: string; quantity: number; half: Half }[]; extras: { extra: string; quantity: number; half: Half }[] }[]
}
export type Answered = NamedForm | { failed: true }
/** The second reading of the whole conversation, which already comes in names. */
export type WholeReading = { items: { product: string; quantity: number; without: string[]; choices: { group: string; option: string; quantity: number; half: Half }[]; extras: { extra: string; half: Half }[] }[] }
/** Messages read together, and what came of them. */
export type ExampleStep = { say: string[]; reply?: string; model?: Answered[]; second?: (WholeReading | null)[]; /** answered, ordered, or handed with the reason. */ ended?: string; /** The draft after it. */ order?: CartState }
export type Replay = { /** Primos, revision of the menu and ways to pay at that moment. */ from: { version: string; menu: number; pay: string[] }; /** What was already there. */ start?: CartState; steps: ExampleStep[] }

/** The file of Baixar exemplos. The menu goes with them, as it is then, so the tests never fall behind it. */
export type ExampleFile = { /** Revision of this menu. Another one in an example means that it changed since. */ revision?: number; menu: MenuItem[]; examples: Example[] }
/** The menu without what customers cannot see: weights, ingredient links, packaging, stock and the prices of other channels. The file leaves the restaurant. */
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
