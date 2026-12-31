import type { OrderLine, RestaurantOrder, Station } from "./domain.ts"
import type { Product, Portion, MenuItem, Group, Option } from "./catalog.ts"

export type Part = Portion & {
  change?: "remove" | "add" | "extra" // Older order snapshots
  instruction?: string
  component?: string
}
export type Choices = Record<string, string>
export type Draft = { productId: string; id: string; name: string; quantity: number; changes: Choices; notes?: string }

export function productFor(items: MenuItem[], id: string) {
  const item = items.find(item => item.id === id)
  if (!item) throw new Error("Produto desconhecido")
  return item
}

/** Used only when no product in the order has a Preparo time. */
export const defaultPrepMinutes = 20

/** An order is due after its slowest product: its own Preparo, or for a combo without one, its slowest component. */
export function prepMinutes(lines: { productId?: string }[], items: MenuItem[]) {
  const time = (id: string | undefined, depth = 0): number | null => {
    const item = items.find(item => item.id === id)
    if (!item) return null
    if (item.minutes !== null || depth > 2) return item.minutes
    const parts = (item.components ?? []).map(c => time(c.productId, depth + 1)).filter(m => m !== null)
    return parts.length ? Math.max(...parts) : null
  }
  const times = lines.map(line => time(line.productId)).filter(m => m !== null)
  return times.length ? Math.max(...times) : defaultPrepMinutes
}

type Recipe = { productId?: string; quantity: number; changes?: Choices }
const recipeKey = (line: Recipe) => (line.productId ?? "") + JSON.stringify(Object.entries(line.changes ?? {})
  .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0))

/** A pure addition retains all accepted portions, including their instructions.
 * Match quantities rather than IDs because the editor rebuilds draft lines. */
export function additionalLines<T extends Recipe & { notes?: string }>(before: OrderLine[], after: T[]) {
  if (before.some(line => !line.productId)) return undefined
  const key = (line: Recipe & { notes?: string }) => JSON.stringify([recipeKey(line), line.notes ?? ""])
  const remaining = new Map<string, number>()
  for (const line of before) remaining.set(key(line), (remaining.get(key(line)) ?? 0) + line.quantity)
  const extra: T[] = []
  for (const line of after) {
    const id = key(line)
    const old = remaining.get(id) ?? 0
    const kept = Math.min(line.quantity, old)
    if (old > kept) remaining.set(id, old - kept)
    else remaining.delete(id)
    if (kept < line.quantity) extra.push({ ...line, quantity: line.quantity - kept })
  }
  return !remaining.size && extra.length ? extra : undefined
}

/**
 * Lines of a correction holding units the kitchen has not seen: a product or option set that is new, or more of it.
 * Matched by recipe rather than line id, because the editor gives lines new ids. Notes and fewer units add no work.
 */
export function addedWork<T extends Recipe>(before: Recipe[], after: T[]) {
  const left = new Map<string, number>()
  for (const line of before) left.set(recipeKey(line), (left.get(recipeKey(line)) ?? 0) + line.quantity)
  return after.filter(line => {
    const key = recipeKey(line)
    const had = left.get(key) ?? 0
    left.set(key, had - line.quantity)
    return line.quantity > had
  })
}

/** A correction never brings the deadline forward. Added work starts now and takes its own Preparo time. */
export function correctedDeadline(promisedAt: number, before: Recipe[], after: Recipe[], items: MenuItem[], now = Date.now()) {
  const added = addedWork(before, after)
  return added.length ? Math.max(promisedAt, now + prepMinutes(added, items) * 60_000) : promisedAt
}

// Half placement belongs to the recipe even if the preparation station changes.
/** Ingredients staff can remove from a line: the base recipe's, then those of the chosen options and add-ons. */
export function removableNames(item: Product, changes: Choices = {}) {
  const names = new Set(item.removable)
  const chosen = (option: Option) => { for (const part of option.parts) if (part.removable) names.add(part.name) }
  for (const group of item.groups) {
    const single = group.options.length === 1 && (group.min ?? 1) === 1 ? group.options[0].label : undefined
    const labels = group.halves ? halfKeys.map(key => changes[key] ?? group.defaultLabel)
      : (group.max ?? 1) > 1 ? undefined : [changes[group.label] ?? group.defaultLabel ?? single]
    for (const option of group.options) if (labels ? labels.includes(option.label) : changes["#" + option.id]) chosen(option)
  }
  for (const extra of item.extras) if (changes["+" + extra.label]) chosen(extra)
  return [...names]
}

/** Order-line keys of a halves group, the same keys the two separate half groups used. */
export const halfKeys = ["1ª metade", "2ª metade"] as const
const wholeKey = "Inteira"

/** Flavour and add-on work, recognized by the instructions prepare() writes. Accepted orders carry the same text. */
export const isFlavor = (part: Part) => [wholeKey, ...halfKeys].some(key => !!part.instruction?.startsWith(key + ": "))
export const isAddOn = (part: Part) => !!part.instruction?.startsWith("+ ")

export function usesHalves(item: Product) {
  return item.halfExtras ?? item.groups.some(group => group.halves || group.label === "1ª metade")
}

export function extraCount(item: Product, value: string) {
  if (usesHalves(item)) {
    if (value === "inteira") return 2
    if (value === "1ª metade" || value === "2ª metade") return 1
  } else if (/^[1-9]\d?$/.test(value) && Number(value) <= item.limit) return Number(value)
  throw new Error("Adicional inválido")
}

export function available(item: MenuItem, items: MenuItem[]) {
  return !item.stockOut && item.availability === "active" && (item.components ?? []).every(c =>
    items.some(i => i.id === c.productId && !i.stockOut && i.availability === "active" && !i.components?.length))
}

export function minimumCharge(group: Group) {
  if (group.extraPrice !== undefined) return (group.min ?? 1) * (cheapestOption(group)?.price ?? 0)
  const lowest = group.options.map(o => o.price).sort((a,b) => a-b).slice(0, group.min ?? 1).reduce((a,b) => a+b, 0)
  return group.halves ? lowest * 2 : lowest
}

export function cheapestOption(group: Group) {
  return group.options.reduce<Option | undefined>((best, o) => !best || o.price < best.price ? o : best, undefined)
}

/** Seed new lines once. Clearing a group during editing must leave it empty until the operator chooses again. */
export function initialChoices(item: MenuItem, items: MenuItem[]): Choices {
  const changes: Choices = {}
  for (const group of item.groups) {
    if (group.extraPrice === undefined || (group.max ?? 1) === 1 || !group.defaultLabel) continue
    const option = group.options.find(o => o.label === group.defaultLabel)
    const count = group.min ?? 1
    if (option?.id && !option.stockOut && count > 0) changes["#" + option.id] = String(count)
  }
  for (const component of item.components ?? []) {
    const child = items.find(i => i.id === component.productId)
    if (!child) continue
    for (const [key, value] of Object.entries(initialChoices(child, []))) changes["@" + child.id + ":" + key] = value
  }
  return changes
}

/** The one choice left to make on a new line, when a single tap settles it: the flavour of a can, the filling of a hot dog. */
export function quickGroup(item: Product): Group | undefined {
  if (item.components?.length) return
  const open = item.groups.filter(g => (g.min ?? 1) > 0 && !g.defaultLabel && !((g.max ?? 1) === 1 && g.options.length === 1))
  return open.length === 1 && !open[0].halves && (open[0].max ?? 1) === 1 && open[0].options.length <= 12 ? open[0] : undefined
}

/** The same item as the menu makes it. What the customer had to choose, such as a flavour, stays chosen. */
export function standardChoices(item: MenuItem, changes: Choices, items: MenuItem[]): Choices {
  const next = initialChoices(item, items)
  const keep = (product: MenuItem, prefix: string) => {
    for (const group of product.groups) {
      if ((group.min ?? 1) === 0 || group.defaultLabel) continue
      for (const name of group.halves ? halfKeys : (group.max ?? 1) > 1 ? group.options.map(o => "#" + o.id) : [group.label])
        if (changes[prefix + name]) next[prefix + name] = changes[prefix + name]
    }
  }
  keep(item, "")
  for (const component of item.components ?? []) {
    const child = items.find(i => i.id === component.productId)
    if (child) keep(child, "@" + child.id + ":")
  }
  return next
}

/** Whether two sets of choices are the same, whatever their order. */
export function sameChoices(a: Choices, b: Choices) {
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every(key => a[key] === b[key])
}

/**
 * Tapping an option of a group sold by quantity. It takes every unit of the group; once it holds them all, it adds one
 * more. `units` are the new quantities by option, null when the group is full. `prefix` is the combo's part.
 */
export function tapOption(group: Group, option: Option, changes: Choices, prefix = "") {
  const units = (o: Option) => Number(changes[prefix + "#" + o.id] ?? 0), count = group.options.reduce((sum, o) => sum + units(o), 0), max = group.max ?? 1
  const adds = units(option) > 0 && units(option) === count, wanted = adds ? count + 1 : Math.min(max, Math.max(count, group.min ?? 1, 1))
  return { adds, units: wanted > max ? null : new Map(group.options.map(o => [prefix + "#" + o.id, o === option ? wanted : 0])) }
}

export function componentChoices(changes: Choices, id: string) {
  const prefix = "@" + id + ":"
  return Object.fromEntries(Object.entries(changes).filter(([key]) => key.startsWith(prefix))
    .map(([key, value]) => [key.slice(prefix.length), value]))
}

// Missing selections use the minimum displayed price in previews only.
export function prepare(item: Product, changes: Choices = {}, preview = false, items: (Product | MenuItem)[] = []) {
  let price = item.base
  const pending = new Set(Object.keys(changes))
  const parts: Part[] = []
  const missing: string[] = []
  const instruction = (text: string, station = item.station) =>
    parts.push({ station, name: text, amount: 0, unit: "un", instruction: text })
  const route = new Set<Station>([item.station, ...(item.routes ?? [])])
  for (const component of item.components ?? []) {
    const child = items.find(i => "id" in i && i.id === component.productId)
    if (!child || !("availability" in child) || child.availability !== "active" || child.components?.length)
      throw new Error("Componente indisponível")
    const choices = componentChoices(changes, child.id)
    for (const key of Object.keys(choices)) pending.delete("@" + child.id + ":" + key)
    const prepared = prepare({ ...child, base: 0 }, choices, preview)
    const standard = child.groups.reduce((sum, group) => sum + minimumCharge(group), 0)
    price += (prepared.price - standard) * component.quantity
    missing.push(...prepared.missing.map(label => child.name + " · " + label))
    for (const station of prepared.stations) {
      route.add(station)
      parts.push({ name: child.name, amount: 0, unit: "un", station, component: child.id,
        instruction: component.quantity + "× " + child.name })
    }
    for (const part of prepared.parts)
      parts.push({ ...part, amount: part.amount * component.quantity, component: child.id })
  }
  // "-" + name leaves an ingredient out wherever it may be removed: the base recipe's list, or an option or add-on part
  // marked removable. A removal for an option not chosen on this line does nothing.
  const removing = new Set<string>()
  const optionRemovable = new Set([...item.groups.flatMap(g => g.options), ...item.extras].flatMap(o => o.parts.filter(p => p.removable).map(p => p.name)))
  for (const key of [...pending].filter(k => k.startsWith("-"))) {
    const name = key.slice(1)
    if (changes[key] !== "remove" || !(item.removable.includes(name) || optionRemovable.has(name))) throw new Error("Remoção inválida")
    pending.delete(key)
    removing.add(name)
  }
  const removed = new Set<string>()
  const keep = (part: Portion, allowed: boolean, station = item.station) => {
    if (!allowed || !removing.has(part.name)) return true
    const key = station + ":" + part.name
    if (!removed.has(key)) instruction("Sem " + part.name.toLowerCase(), station)
    removed.add(key)
    return false
  }
  // The station that makes an option reads what to leave out of it. It already has the option's own instruction.
  const kept = (list: Portion[]) => list.filter(part => keep(part, !!part.removable, part.station))
  for (const part of item.parts) {
    if (!keep(part, item.removable.includes(part.name))) continue
    parts.push(part)
    if (part.station !== item.station) instruction(part.amount + " " + part.unit + " · " + part.name, part.station)
  }
  for (const group of item.groups) {
    if (group.halves) {
      const picks = halfKeys.map(key => {
        pending.delete(key)
        const value = changes[key] ?? group.defaultLabel
        const choice = group.options.find(o => o.label === value)
        if (changes[key] !== undefined && !choice) throw new Error("Seleção inválida")
        return choice
      })
      if (picks.some(pick => !pick)) {
        if (!preview) throw new Error("Seleção obrigatória")
        missing.push(group.label)
      }
      const whole = !!picks[0] && picks[0] === picks[1]
      picks.forEach((choice, index) => {
        if (!choice) { price += minimumCharge(group) / 2; return }
        price += choice.price
        // The flavour line comes first, then any "Sem …" for it.
        if (!(whole && index === 1)) {
          const targets = new Set([choice.station ?? choice.parts[0]?.station ?? item.station, ...choice.parts.map(p => p.station)])
          for (const target of targets) instruction((whole ? wholeKey : halfKeys[index]) + ": " + choice.label, target)
        }
        parts.push(...kept(choice.parts))
      })
      continue
    }
    const min = group.min ?? 1
    const max = group.max ?? 1
    const selected = new Map<Option, number>()
    for (const option of group.options) {
      if (max > 1) {
        const key = "#" + option.id
        if (!pending.delete(key)) continue
        const value = changes[key]
        if (typeof value !== "string" || !/^[1-9]\d?$/.test(value) || (group.extraPrice === undefined && value !== "1"))
          throw new Error("Seleção inválida")
        selected.set(option, Number(value))
      } else {
        const value = changes[group.label] ?? group.defaultLabel ??
          (min === 1 && group.options.length === 1 ? group.options[0].label : undefined)
        if (option.label !== value) continue
        pending.delete(group.label)
        selected.set(option, 1)
      }
    }
    const total = [...selected.values()].reduce((sum, count) => sum + count, 0)
    if (total > max) throw new Error("Limite do grupo excedido")
    if (total < min) {
      if (!preview) throw new Error("Seleção obrigatória")
      const options = group.extraPrice !== undefined ? group.options : group.options.filter(o => !selected.has(o))
      price += minimumCharge({ ...group, options, min: min - total })
      missing.push(group.label)
    }
    price += Math.max(0, total - min) * (group.extraPrice ?? 0)
    for (const [choice, count] of selected) {
      price += choice.price * count
      const targets = new Set([choice.station ?? choice.parts[0]?.station ?? item.station, ...choice.parts.map(p => p.station)])
      for (const target of targets) instruction(group.label + ": " + (count > 1 ? count + "× " : "") + choice.label, target)
      for (const p of kept(choice.parts)) parts.push(count === 1 ? p : { ...p, amount: p.amount * count })
    }
  }
  let extraTotal = 0
  for (const extra of item.extras) {
    const key = "+" + extra.label
    if (!pending.delete(key)) continue
    const value = changes[key]
    if (typeof value !== "string") throw new Error("Adicional inválido")
    const count = extraCount(item, value)
    extraTotal += count
    if (extraTotal > item.limit) throw new Error("Limite de adicionais excedido")
    price += extra.price * count
    const targets = new Set([extra.station ?? extra.parts[0]?.station ?? item.station, ...extra.parts.map(p => p.station)])
    for (const target of targets) instruction(usesHalves(item) ? "+ " + extra.label + " · " + value : "+ " + count + "× " + extra.label, target)
    parts.push(...kept(extra.parts).map(p => ({ ...p, amount: p.amount * count })))
  }
  if (pending.size) throw new Error("Opção inválida")
  const stations = [...new Set<Station>([...route, ...parts.map(p => p.station), "Packing"])]
  return { price: Math.round(price * 100) / 100, parts, stations, missing, extraTotal }
}

/** Orders that leave the restaurant take packaging. Eating in takes none. */
export const takesPackaging = (orderType: RestaurantOrder["orderType"]) => orderType !== "Dine in"

/** The packaging one unit leaves with, that of its combo items included. */
export function packagingFor(item: Product, items: (Product | MenuItem)[] = []): Part[] {
  const own = (product: Product) => (product.packaging ?? []).map((part): Part => ({ ...part, station: product.station, packaging: true }))
  return [...own(item), ...(item.components ?? []).flatMap(c => {
    const child = items.find(i => "id" in i && i.id === c.productId)
    return child ? own(child).map(part => ({ ...part, amount: Math.round(part.amount * c.quantity * 1000) / 1000, component: c.productId })) : []
  })]
}

/** Names of the products in these lines that cannot leave for lack of packaging. */
export const withoutPackaging = (lines: { productId?: string }[], items: MenuItem[]) =>
  [...new Set(lines.flatMap(line => items.find(i => i.id === line.productId && i.packagingOut)?.name ?? []))]

/** Remove ingredients marked Esgotado where the recipe allows it, as the server does. */
export function withRemovals(changes: Choices = {}, missing: string[] = []): Choices {
  return missing.length ? { ...changes, ...Object.fromEntries(missing.map(name => ["-" + name, "remove"])) } : changes
}

export function previewLine(line: Draft, items: MenuItem[]) {
  const item = productFor(items, line.productId)
  return prepare(item, withRemovals(line.changes, item.missing), true, items)
}

const previews = new WeakMap<Draft, { items: MenuItem[]; preview: ReturnType<typeof previewLine> }>()
/** previewLine for a screen, which asks for the same line many times. Lines there are replaced, never changed in place. */
export function linePreview(line: Draft, items: MenuItem[]) {
  const known = previews.get(line)
  if (known?.items === items) return known.preview
  const preview = previewLine(line, items)
  previews.set(line, { items, preview })
  return preview
}

export function draftTotal(lines: Draft[], items: MenuItem[]) {
  return lines.reduce((sum, line) => sum + linePreview(line, items).price * line.quantity, 0)
}

// Historical pre-snapshot estimates. These names are never available for sale.
function legacyParts(line: OrderLine): Part[] {
  const parts: Part[] = []
  function add(station: Station, name: string, amount = 1, unit: Part["unit"] = "un") {
    parts.push({ station, name, amount, unit })
  }
  const combo = line.name === "Cheeseburger combo"
  if (line.name === "Smash burger" || combo) {
    add("Grill", "Hambúrguer", combo ? 2 : 1)
    add("Grill", "Pão de hambúrguer")
    add("Grill", "Cheddar", combo ? 40 : 20, "g")
    if (!["No onion", "Sem cebola"].includes(line.notes ?? "")) add("Grill", "Cebola", 10, "g")
    add("Grill", "Ketchup", 10, "g")
    add("Grill", "Mostarda", 5, "g")
  }
  if (line.name === "Chicken sandwich") {
    add("Fryer", "Filé de frango")
    add("Fryer", "Pão de hambúrguer")
    add("Fryer", "Tomate", 25, "g")
    add("Fryer", "Maionese", 15, "g")
  }
  if (line.name === "Fries" || combo) add("Fryer", "Batata frita", 150, "g")
  if (line.name === "House lemonade" || combo) {
    add("Drinks", "Suco de limão", 50, "ml")
    add("Drinks", "Água", 250, "ml")
    add("Drinks", "Açúcar", 10, "g")
  }
  if (line.name === "Cachorro-quente") {
    add("HotDog", "Salsicha")
    add("HotDog", "Pão de cachorro-quente")
    for (const [name, grams] of Object.entries({ Ketchup: 10, Maionese: 15, Mostarda: 5, Milho: 20, "Batata palha": 15 }))
      add("HotDog", name, grams, "g")
  }
  if (line.name === "Pizza") {
    add("Pizza", "Disco de pizza")
    add("Pizza", "Molho de tomate", 80, "g")
    add("Pizza", "Muçarela", 180, "g")
    add("Pizza", "Tomate", 25, "g")
  }
  return parts
}

export function partsFor(line: OrderLine) {
  return line.parts ?? legacyParts(line)
}

/**
 * Ingredients still to prepare: every station's, one station's, or those of a screen that shows several. Embalagem alone
 * checks the full contents; beside other stations it adds only its own items, so nothing counts twice.
 */
export function demand(orders: RestaurantOrder[], shown?: Station | Station[]) {
  const several = Array.isArray(shown) ? shown : undefined
  const station = Array.isArray(shown) ? undefined : shown
  const totals = new Map<string, number>()
  for (const order of orders) {
    if (order.canceled || order.heldUntil) continue
    if (order.status !== "new" && order.status !== "preparing") continue
    const finished = new Set(order.stationTasks.filter(task => task.status === "ready").map(task => task.station))
    if (station && finished.has(station)) continue
    for (const line of order.lines) {
      for (const part of partsFor(line)) {
        if (part.packaging || (several && !several.includes(part.station))) continue
        if (!part.amount || (station && station !== "Packing" && part.station !== station)) continue
        // Packing checks the full contents. Production counts only unfinished work.
        if (station !== "Packing" && finished.has(part.station)) continue
        const quantity = line.quantity - (line.prepared?.[station ?? part.station] ?? 0)
        if (quantity <= 0) continue
        const key = part.name + " (" + part.unit + ")"
        totals.set(key, (totals.get(key) ?? 0) + part.amount * quantity)
      }
    }
  }
  return [...totals].map(([name, amount]): [string, number] => [name, Math.round(amount * 1000) / 1000])
}
