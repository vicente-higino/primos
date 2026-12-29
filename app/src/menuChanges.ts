import { changedPrices, channels, type OptionPrice } from "./channelPrices.ts"
import type { Group, MenuItem, Option, Portion } from "./catalog.ts"
import type { OrderSource, Station } from "./domain.ts"
import { money, sourceLabels } from "./ticketLabels.ts"

/** Changes to one product, from a bulk edit or a spreadsheet. Anything left out stays as it is. */
export type ProductChange = {
  /** Left out for a new product. */
  id?: string
  /** Spreadsheet lines that asked for this. */
  lines?: number[]
  name?: string
  category?: string
  station?: Station
  availability?: MenuItem["availability"]
  /** null removes the value. */
  minutes?: number | null
  base?: number
  prices?: Partial<Record<OrderSource, number | null>>
  groups?: { label: string; min?: number; max?: number }[]
  options?: OptionChange[]
}
/** Without `group` it is an add-on. Without `id` it is new. */
export type OptionChange = { id?: string; group?: string; label?: string; price?: number
  /** By channel. null removes one, which then charges the normal price. */
  prices?: Partial<Record<OrderSource, number | null>> }

/** `from` is left out for something new. */
export type ReviewLine = { label: string; from?: string; to: string }
export type ReviewProduct = { id: string; name: string; added: boolean
  /** Changed only because it shares a linked group or add-ons with a chosen product. */
  linked: boolean; changes: ReviewLine[] }
export type ReviewProblem = { line?: number; product?: string; message: string }
export type MenuReview = {
  version: number
  /** Sent back to confirm exactly this review. */
  digest: string
  products: ReviewProduct[]
  problems: ReviewProblem[]
  /** Spreadsheet only. */
  sheet?: { added: number; updated: number; same: string[]; notices: string[] }
}

export const priceTargets = { base: "Preço base", channels: "Preços por canal", options: "Opções", extras: "Adicionais" } as const
export type PriceTarget = keyof typeof priceTargets
/** With `source`, only the prices of that channel change. A product or option without one there starts from its normal price. */
export type PriceEdit = { kind: "percent" | "amount"; value: number; targets: PriceTarget[]; source?: OrderSource } | { kind: "fixed"; value: number; source?: OrderSource }
  /** Back to the normal price. */
  | { kind: "normal"; source: OrderSource; targets: PriceTarget[] }
export type BulkEdit = { category?: string; station?: Station; availability?: "active" | "soldOut"; price?: PriceEdit }

export const availabilityLabels = { active: "Disponível", soldOut: "Esgotado", archived: "Arquivado" } as const
export const maxProducts = 2000
export const maxSheetBytes = 2_000_000

const cents = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100

type Moves = ReadonlyMap<Station, Station>
const movePart = <T extends { station?: Station }>(part: T, moves: Moves): T => {
  const to = part.station && moves.get(part.station)
  return to ? { ...part, station: to } : part
}
const moveOption = (option: Option, moves: Moves): Option =>
  ({ ...movePart(option, moves), parts: option.parts.map(part => movePart(part, moves)) })

/** Work prepared at the product's own station follows it to the new one. Work at other stations stays there. */
export function moveStation<T extends Portion>(item: MenuItem, parts: T[], station: Station) {
  const moves = new Map([[item.station, station]])
  return { parts: parts.map(part => movePart(part, moves)), station, routes: item.routes?.filter(s => s !== station),
    groups: item.groups.map(g => ({ ...g, options: g.options.map(o => moveOption(o, moves)) })),
    extras: item.extras.map(o => moveOption(o, moves)) }
}

/** The prices of one channel. Free options stay free there too. */
function inOneChannel(item: MenuItem, price: PriceEdit, source: OrderSource): ProductChange {
  if (price.kind === "fixed") return { prices: { [source]: price.value } }
  const next = (own: number | undefined, normal: number) => {
    if (price.kind === "normal") return own === undefined ? undefined : null
    const from = own ?? normal, value = cents(price.kind === "percent" ? from * (1 + price.value / 100) : from + price.value)
    return value === from ? undefined : value
  }
  const reach = (options: Option[], group?: string): OptionChange[] => options.flatMap(o => {
    const own = o.prices?.[source], value = own ?? o.price ? next(own, o.price) : price.kind === "normal" ? next(own, 0) : undefined
    return o.id && value !== undefined ? [{ id: o.id, group, prices: { [source]: value } }] : []
  })
  const base = price.targets.includes("base") ? next(item.prices[source], item.base) : undefined
  return { ...(base === undefined ? {} : { prices: { [source]: base } }), options: [
    ...price.targets.includes("options") ? item.groups.flatMap(g => reach(g.options, g.label)) : [],
    ...price.targets.includes("extras") ? reach(item.extras) : [],
  ] }
}

/** A bulk edit as one change per product. Free options stay free, so an adjustment never starts charging for them. */
export function bulkChanges(items: MenuItem[], ids: string[], edit: BulkEdit): ProductChange[] {
  const chosen = new Set(ids)
  const { price, ...fields } = edit
  return items.filter(item => chosen.has(item.id)).map(item => {
    const change: ProductChange = { ...fields, id: item.id }
    if (!price) return change
    if (price.source) return { ...change, ...inOneChannel(item, price, price.source) }
    if (price.kind === "fixed") return { ...change, base: price.value }
    const next = (value: number) => cents(price.kind === "percent" ? value * (1 + price.value / 100) : value + price.value)
    const reach = (options: Option[], group?: string): OptionChange[] =>
      options.flatMap(o => {
        // Prices by channel move only when both they and this kind of option were chosen.
        const own = price.targets.includes("channels") ? Object.entries(o.prices ?? {}).flatMap(([source, value]) => value ? [[source, next(value)] as const] : []) : []
        return o.id && (o.price || own.length) ? [{ id: o.id, group, ...(o.price ? { price: next(o.price) } : {}), ...(own.length ? { prices: Object.fromEntries(own) } : {}) }] : []
      })
    if (price.targets.includes("base")) change.base = next(item.base)
    if (price.targets.includes("channels"))
      change.prices = Object.fromEntries(Object.entries(item.prices).flatMap(([source, value]) => value === undefined ? [] : [[source, next(value)]]))
    change.options = [
      ...price.targets.includes("options") ? item.groups.flatMap(g => reach(g.options, g.label)) : [],
      ...price.targets.includes("extras") ? reach(item.extras) : [],
    ]
    return change
  })
}

/** What a list of options shares: one product's own group, or every product in the link. */
type Shared = { moves: Map<Station, Station>; labels: Map<string, string>; added: Map<string, OptionPrice & { id: string; label: string }> }
const optionKey = (item: string, group: string | undefined, label = "") => JSON.stringify([item, group ?? null, label.toLowerCase()])

/**
 * The menu with the changes applied. Linked groups and add-ons keep the same options, names and stations in every
 * product of the link, as when publishing one product; prices stay per product. Two changes that ask for different
 * values of something shared are reported and neither is chosen. The caller validates each changed product.
 */
export function applyChanges(items: MenuItem[], changes: ProductChange[], newId: () => string) {
  const problems: ReviewProblem[] = []
  const report = (change: ProductChange, product: string | undefined, message: string) => {
    problems.push({ ...(change.lines?.length ? { line: change.lines[0] } : {}), ...(product ? { product } : {}), message })
  }
  const fresh = changes.filter(change => change.id === undefined).map((change): [MenuItem, ProductChange] => {
    const name = change.name!, station = change.station!
    // Off sale until someone checks it. The recipe is only the product itself.
    const item: MenuItem = { id: newId(), name, category: change.category!, station, availability: "archived", base: change.base!, minutes: null,
      prices: {}, parts: [{ name, amount: 1, unit: "un", station }], removable: [], groups: [], extras: [], limit: 0 }
    return [item, { ...change, id: item.id }]
  })
  const start = [...items, ...fresh.map(([item]) => item)]
  const all = new Map([...changes.filter(change => change.id !== undefined), ...fresh.map(([, change]) => change)].map(change => [change.id!, change]))

  const shared = new Map<string, Shared>()
  const rules = new Map<string, { min?: number; max?: number }>()
  const prices = new Map<string, number>(), ofChannels = new Map<string, NonNullable<OptionChange["prices"]>>()
  const listKey = (item: MenuItem, group?: string) => {
    const link = group === undefined ? item.extrasLinkId : item.groups.find(g => g.label === group)?.linkId
    return link ? "link:" + (group === undefined ? "+" : "") + link : optionKey(item.id, group)
  }
  // Ordinary linked groups share their limits. Quantity groups keep one per product.
  const ruleKey = (item: MenuItem, group: Pick<Group, "label" | "linkId" | "extraPrice">) =>
    group.linkId && group.extraPrice === undefined ? "link:" + group.linkId : optionKey(item.id, group.label)
  const listOf = (key: string) => {
    const known = shared.get(key)
    if (known) return known
    const list: Shared = { moves: new Map(), labels: new Map(), added: new Map() }
    shared.set(key, list)
    return list
  }
  const agreed = <K, V>(map: Map<K, V>, key: K, value: V) => {
    if (map.has(key) && map.get(key) !== value) return false
    map.set(key, value)
    return true
  }
  const clash = (what: string) => `${what} é compartilhado com outros produtos e recebeu valores diferentes.`

  for (const item of start) {
    const change = all.get(item.id)
    if (!change) continue
    if (change.station && change.station !== item.station) {
      const keys = new Set([...item.groups.map(g => listKey(item, g.label)), listKey(item)])
      for (const key of keys) if (!agreed(listOf(key).moves, item.station, change.station)) report(change, item.name, clash("A estação de um grupo vinculado"))
    }
    for (const { label, ...limits } of change.groups ?? []) {
      const group = item.groups.find(g => g.label === label)
      const key = ruleKey(item, group ?? { label })
      const rule = rules.get(key) ?? {}
      rules.set(key, rule)
      for (const limit of ["min", "max"] as const) {
        if (limits[limit] === undefined) continue
        if (rule[limit] !== undefined && rule[limit] !== limits[limit]) report(change, item.name, clash(`O limite de ${label}`))
        rule[limit] = limits[limit]
      }
    }
    for (const option of change.options ?? []) {
      const list = listOf(listKey(item, option.group))
      if (option.id === undefined) {
        const label = option.label!
        const known = list.added.get(label.toLowerCase()) ?? { id: newId(), label, price: option.price!, prices: changedPrices(undefined, option.prices ?? {}) }
        list.added.set(label.toLowerCase(), known)
        prices.set(optionKey(item.id, option.group, known.id), option.price!)
        ofChannels.set(optionKey(item.id, option.group, known.id), option.prices ?? {})
        continue
      }
      if (option.label !== undefined && !agreed(list.labels, option.id, option.label)) report(change, item.name, clash("O nome da opção"))
      if (option.price !== undefined) prices.set(optionKey(item.id, option.group, option.id), option.price)
      if (option.prices) ofChannels.set(optionKey(item.id, option.group, option.id), option.prices)
    }
  }

  const optionsOf = (item: MenuItem, options: Option[], group?: string) => {
    const list = shared.get(listKey(item, group))
    const own = (id: string | undefined, price: number) => prices.get(optionKey(item.id, group, id)) ?? price
    const channelled = (option: Option): Option => {
      const change = ofChannels.get(optionKey(item.id, group, option.id))
      if (!change) return option
      const { prices: before, ...rest } = option, next = changedPrices(before, change)
      return next ? { ...rest, prices: next } : rest
    }
    return [
      ...options.map(option => channelled({ ...(list?.moves.size ? moveOption(option, list.moves) : option),
        label: list?.labels.get(option.id ?? "") ?? option.label, price: own(option.id, option.price) })),
      // Another product of the link that says nothing about the new option takes every price of the first.
      ...[...list?.added.values() ?? []].map(({ id, label, price, prices: first }): Option => {
        const mine = ofChannels.get(optionKey(item.id, group, id)), given = mine ? changedPrices(undefined, mine) : first
        return { id, label, price: own(id, price), ...(given ? { prices: given } : {}), parts: [] }
      }),
    ]
  }
  const next = start.map((item): MenuItem => {
    const change = all.get(item.id)
    const moved = change?.station && change.station !== item.station ? change.station : undefined
    const groups = item.groups.map((group): Group => {
      const options = optionsOf(item, group.options, group.label)
      const standard = group.options.findIndex(o => o.label === group.defaultLabel)
      return { ...group, ...rules.get(ruleKey(item, group)), options, ...(standard >= 0 ? { defaultLabel: options[standard].label } : {}) }
    })
    const names = new Set(item.groups.map(g => g.label))
    for (const { group } of change?.options ?? []) if (group !== undefined && !names.has(group)) {
      names.add(group)
      groups.push({ label: group, min: 1, max: 1, ...rules.get(ruleKey(item, { label: group })), options: optionsOf(item, [], group) })
    }
    const extras = optionsOf(item, item.extras)
    const after: MenuItem = { ...item, groups, extras, limit: extras.length ? item.limit || 1 : item.limit }
    if (moved) {
      const { parts, routes } = moveStation(item, item.parts, moved)
      Object.assign(after, { station: moved, parts }, routes ? { routes } : {})
    }
    if (change) {
      const { name, category, availability, minutes, base } = change
      Object.assign(after, Object.fromEntries(Object.entries({ name, category, minutes, base }).filter(([, value]) => value !== undefined)))
      // New products stay archived whatever the change says.
      if (availability && items.includes(item)) after.availability = availability
      if (change.prices) after.prices = Object.fromEntries(Object.entries({ ...item.prices, ...change.prices }).filter(([, value]) => value != null))
    }
    return items.includes(item) && JSON.stringify(after) === JSON.stringify(item) ? item : after
  })
  const names = new Map<string, MenuItem>()
  for (const item of next) {
    const name = item.name.toLowerCase(), other = names.get(name)
    if (other) {
      const change = all.get(item.id) ?? all.get(other.id)
      if (change) report(change, item.name, "Mais de um produto ficaria com esse nome.")
    } else names.set(name, item)
  }
  if (next.length > maxProducts && fresh.length) problems.push({ message: `O cardápio aceita até ${maxProducts} produtos.` })
  return { items: next, problems }
}

const minutes = (value: number | null) => value === null ? "Não definido" : value + " min"

/** Everything that differs between two versions of a product, in words. */
export function describe(before: MenuItem | undefined, after: MenuItem, stationName: (id: Station) => string): ReviewLine[] {
  const lines: ReviewLine[] = []
  const line = (label: string, from: string | undefined, to: string) => { if (from !== to) lines.push({ label, ...(from === undefined ? {} : { from }), to }) }
  if (before) line("Nome", before.name, after.name)
  line("Categoria", before?.category, after.category)
  line("Estação", before && stationName(before.station), stationName(after.station))
  line("Situação", before && availabilityLabels[before.availability], availabilityLabels[after.availability])
  if (before || after.minutes !== null) line("Preparo", before && minutes(before.minutes), minutes(after.minutes))
  line("Preço base", before && money(before.base), money(after.base))
  for (const source of channels) {
    const from = before?.prices[source], to = after.prices[source]
    if (from !== to) line("Preço " + sourceLabels[source], before && (from === undefined ? "Preço base" : money(from)), to === undefined ? "Preço base" : money(to))
  }
  const compare = (was: Option[] | undefined, now: Option[], title: string) => {
    const moved = new Set<string>()
    const byChannel = (option: Option, old?: Option) => {
      const named = (price: number | undefined) => price === undefined ? "Preço normal" : money(price)
      for (const source of channels) if (old?.prices?.[source] !== option.prices?.[source])
        line(title + " · " + option.label + " · " + sourceLabels[source], old && named(old.prices?.[source]), named(option.prices?.[source]))
    }
    for (const option of now) {
      const old = was?.find(o => o.id === option.id)
      if (!old) { line(title + " · " + option.label, undefined, money(option.price)); byChannel(option); continue }
      line(title + " · " + old.label, old.label, option.label)
      line(title + " · " + option.label, money(old.price), money(option.price))
      byChannel(option, old)
      const places = (o: Option) => [o.station, ...o.parts.map(p => p.station)]
      places(option).forEach((to, i) => {
        const from = places(old)[i]
        if (from && to && from !== to) moved.add(JSON.stringify([from, to]))
      })
    }
    // Shown for linked products too, whose own station stays where it was.
    for (const [from, to] of [...moved].map(pair => JSON.parse(pair) as [Station, Station])) line(title + " · estação", stationName(from), stationName(to))
  }
  for (const group of after.groups) {
    const old = before?.groups.find(g => g.label === group.label)
    line(group.label + " · mínimo", old && String(old.min ?? 1), String(group.min ?? 1))
    line(group.label + " · máximo", old && String(old.max ?? 1), String(group.max ?? 1))
    compare(old?.options, group.options, group.label)
  }
  compare(before?.extras, after.extras, "Adicional")
  if (before && before.limit !== after.limit) line("Limite de adicionais", String(before.limit), String(after.limit))
  return lines
}
