import type { CatalogIngredient, Group, MenuItem, Option, Portion } from "./catalog.ts"
import { pricedAs, withPrice, type OptionPrice } from "./channelPrices.ts"
import type { OrderSource, Station } from "./domain.ts"
import type { PriceEdit } from "./menuChanges.ts"
import { normalize } from "./search.ts"

/**
 * Flavours shared by pizza sizes. A linked halves group has one list of names, ingredients and stations, while every
 * product keeps its price and its quantity of each ingredient. Editors hold one option list per product ("size"), all
 * with the same options and ingredients in the same order.
 */

/** `auto`: the quantity still follows the one typed for another size. Only in editors, never sent. */
export type DraftPart = Portion & { auto?: boolean }
export type DraftOption = Omit<Option, "parts"> & { parts: DraftPart[] }
export type Lists = DraftOption[][]
/** One product's price and quantities for the option at the same position of the published group. */
export type SizeValues = OptionPrice & { amounts: number[] }

const cents = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100
export const samePortion = (a: Portion, b: Portion) => a.ingredientId !== undefined && b.ingredientId !== undefined
  ? a.ingredientId === b.ingredientId : normalize(a.name) === normalize(b.name) && a.unit === b.unit
const flavourKey = (option: Pick<Option, "label">) => normalize(option.label.trim())
const sameOption = (a: Option, b: Option) => a.id && b.id && a.id === b.id || flavourKey(a) === flavourKey(b)

/** A quantity multiplied by a size, as the menu accepts it. */
export const scaled = (amount: number, ratio: number) => Math.min(100000, Math.max(.001, Math.round(amount * ratio * 1000) / 1000))

/**
 * How many times the quantities of `from` the same options take in `to`, as the menu has them: the most common ratio
 * of this ingredient, or of all ingredients when it is new. Undefined when nothing can be compared.
 */
export function sizeRatio(from: Option[], to: Option[], portion?: Portion) {
  const all = new Map<number, { count: number; ratio: number }>(), own: typeof all = new Map()
  for (const a of from) {
    const b = to.find(o => sameOption(a, o))
    for (const p of a.parts) {
      const q = b?.parts.find(x => samePortion(x, p))
      if (!q || !(p.amount > 0) || !(q.amount > 0)) continue
      const ratio = q.amount / p.amount, key = Math.round(ratio * 100)
      for (const tally of portion && samePortion(portion, p) ? [all, own] : [all]) tally.set(key, { ratio, count: (tally.get(key)?.count ?? 0) + 1 })
    }
  }
  const common = (tally: typeof all) => [...tally.values()].sort((a, b) => b.count - a.count)[0]?.ratio
  return common(own) ?? common(all)
}

/** The list of `source` as another size has it: its own prices and quantities, and new ingredients in proportion. */
export function carryOptions(source: Option[], before: Option[], target: Option[]): Option[] {
  return source.map(option => {
    const mine = target.find(o => o.id === option.id)
    return { ...pricedAs(option, mine ?? option), parts: option.parts.map(p => {
      const own = mine?.parts.find(q => samePortion(q, p))
      return { ...p, amount: own?.amount ?? scaled(p.amount, sizeRatio(before, target, p) ?? 1) }
    }) }
  })
}

export const sizeValues = (options: Option[]): SizeValues[] => options.map(o => ({ price: o.price, ...(o.prices ? { prices: o.prices } : {}), amounts: o.parts.map(p => p.amount) }))
export const published = (options: DraftOption[]): Option[] => options.map(({ stockOut: _s, ...o }) => ({ ...o, parts: o.parts.map(({ auto: _a, ...p }) => p) }))

/** What tells the sizes apart: "Pizza Gigante 45cm" and "Pizza Média 30cm" read "Gigante 45cm" and "Média 30cm". */
export function sizeNames(names: string[]) {
  const words = names.map(name => name.split(" "))
  let shared = 0
  while (names.length > 1 && words.every(list => list.length > shared + 1 && list[shared] === words[0][shared])) shared++
  return words.map(list => list.slice(shared).join(" "))
}

// Joining separate lists

export type SizeList = { item: MenuItem; group: Group }
/** `recipes` holds each different recipe with the positions of the products that use it. */
export type Difference = { key: string; label: string; missing: number[]; recipes: { text: string; sizes: number[] }[] }
/** The position of the product whose recipe is used, or null to leave the flavour out. */
export type Choices = ReadonlyMap<string, number | null>

const recipeKey = (option: Option) => JSON.stringify(option.parts.map(p => [normalize(p.name), p.unit, p.station, !!p.removable]).sort())
const recipeText = (option: Option, stationName: (id: Station) => string, stations: boolean) => option.parts.map(p =>
  p.name + (p.unit === "porção" ? "" : ` (${p.unit})`) + (p.removable ? " · pode retirar" : "") + (stations ? " · " + stationName(p.station) : "")).join(", ") || "Sem ingredientes"

const flavourKeys = (sizes: SizeList[]) => [...new Set(sizes.flatMap(({ group }) => group.options.map(flavourKey)))]
const found = (sizes: SizeList[], key: string) => sizes.map(({ group }) => group.options.find(o => flavourKey(o) === key))

/** Flavours that some products lack or make with other ingredients. Prices and quantities are expected to differ. */
export function flavourDifferences(sizes: SizeList[], stationName: (id: Station) => string): Difference[] {
  return flavourKeys(sizes).flatMap(key => {
    const options = found(sizes, key)
    const recipes = new Map<string, { option: Option; sizes: number[] }>()
    options.forEach((option, i) => {
      if (!option) return
      const same = recipes.get(recipeKey(option))
      if (same) same.sizes.push(i)
      else recipes.set(recipeKey(option), { option, sizes: [i] })
    })
    const missing = options.flatMap((option, i) => option ? [] : [i])
    if (!missing.length && recipes.size === 1) return []
    const list = [...recipes.values()]
    // Stations are named only when they are the difference.
    const stations = new Set(list.map(r => recipeText(r.option, stationName, false))).size < list.length
    return [{ key, label: options.find(o => o)!.label, missing, recipes: list.map(r => ({ text: recipeText(r.option, stationName, stations), sizes: r.sizes })) }]
  })
}

/** A flavour written twice in one product, which could not be told apart when joining. */
export function repeatedFlavour(sizes: SizeList[]) {
  for (const { item, group } of sizes) {
    const twice = group.options.find((o, i) => group.options.findIndex(p => flavourKey(p) === flavourKey(o)) !== i)
    if (twice) return `${twice.label} aparece duas vezes em ${item.name}. Deixe só um antes de unir.`
  }
  return null
}

/**
 * One list for all products, in the order of the first. Each keeps its price and the quantities it already has. What a
 * product lacks comes in proportion, and a price it never had stays empty (NaN) until someone types it.
 */
export function joinFlavours(sizes: SizeList[], choices: Choices): Lists {
  const all = sizes.map(s => s.group.options)
  const keys = flavourKeys(sizes).filter(key => choices.get(key) !== null)
  const list = keys.map(key => {
    const options = found(sizes, key), from = choices.get(key) ?? options.findIndex(o => o)
    const { id: _id, stockOut: _s, ...recipe } = options[from]!
    // The published product keeps its option IDs. Flavours it did not have get new ones.
    const id = options[0]?.id
    return { from, options, recipe: { ...recipe, label: options.find(o => o)!.label, ...(id ? { id } : {}) } }
  })
  return sizes.map((_, size) => list.map(({ from, options, recipe }) => ({ ...pricedAs(recipe, options[size] ?? { price: NaN }),
    parts: recipe.parts.map(p => ({ ...p, amount: options[size]?.parts.find(q => samePortion(q, p))?.amount
      ?? scaled(p.amount, sizeRatio(all[from], all[size], p) ?? 1) })) })))
}

// Editing every size at once. `start` is the list as it was opened, which gives the proportion between sizes.

const at = <T>(list: T[], index: number, change: (entry: T) => T) => list.map((entry, i) => i === index ? change(entry) : entry)
export const editOption = (lists: Lists, index: number, fields: Partial<Omit<Option, "price" | "prices" | "parts">>): Lists =>
  lists.map(list => at(list, index, o => ({ ...o, ...fields })))
export const editPrice = (lists: Lists, size: number, index: number, price: number, source?: OrderSource): Lists =>
  at(lists, size, list => at(list, index, o => withPrice(o, price, source)))

/** Typing a known name adopts its unit. Choosing another unit makes a new ingredient. */
export function namePortion<T extends Portion>(catalog: CatalogIngredient[], part: T, fields: Partial<Portion>): T {
  const next = { ...part, ...fields }
  const named = catalog.filter(i => normalize(i.name) === normalize(next.name))
  if (fields.name !== undefined && named.length && !named.some(i => i.unit === next.unit)) next.unit = named[0].unit
  next.ingredientId = named.find(i => i.unit === next.unit)?.id
  return next
}

/** One ingredient in every size: quantities nobody typed follow the first typed one. */
export function followSizes(parts: DraftPart[], start: Lists): DraftPart[] {
  const from = Math.max(0, parts.findIndex(p => !p.auto))
  if (!(parts[from].amount > 0)) return parts
  return parts.map((p, size) => p.auto && size !== from ? { ...p, amount: scaled(parts[from].amount, sizeRatio(start[from], start[size], p) ?? 1) } : p)
}
export const typeAmount = (parts: DraftPart[], size: number, amount: number, start: Lists) =>
  followSizes(at(parts, size, p => ({ ...p, amount, auto: false })), start)

/** Replaces one ingredient of one option in every size. Without `change` it is removed. */
export function editPart(lists: Lists, index: number, part: number, change?: (parts: DraftPart[]) => DraftPart[]): Lists {
  const next = change?.(lists.map(list => list[index].parts[part]))
  return lists.map((list, size) => at(list, index, o => ({ ...o, parts: next ? at(o.parts, part, () => next[size]) : o.parts.filter((_, i) => i !== part) })))
}
export const addPart = (lists: Lists, index: number, parts: DraftPart[]): Lists =>
  lists.map((list, size) => at(list, index, o => ({ ...o, parts: [...o.parts, parts[size]] })))
export const newPart = (lists: Lists, station: Station, start: Lists) =>
  followSizes(lists.map(() => ({ station, name: "", amount: 1, unit: lists[0].find(o => o.parts.length)?.parts[0].unit ?? "un", auto: true })), start)

export const optionStation = (option: Option, primary: Station) => option.station ?? option.parts[0]?.station ?? primary
/** Work at the option's own station moves with it. Work elsewhere stays. */
export function moveTo<T extends DraftOption>(option: T, station: Station, primary: Station): T {
  const from = optionStation(option, primary)
  return { ...option, station, parts: option.parts.map(p => p.station === from ? { ...p, station } : p) }
}

// Changing several options at once

/** `sizes` are the products whose prices change. `add` holds the new ingredient as each size takes it. */
export type OptionsEdit = { price?: Extract<PriceEdit, { kind: "fixed" }> | { kind: "percent" | "amount"; value: number } | { kind: "normal" }; sizes?: number[]
  /** The channel whose price changes, or the normal price when left out. `normal` gives a channel the normal price again. */ source?: OrderSource
  station?: Station; add?: DraftPart[]; remove?: string[] }

/**
 * Free options stay free under an adjustment, and an empty price stays empty. Only a fixed price reaches both. A channel
 * without its own price is adjusted from the normal one.
 */
export function changeOptions(lists: Lists, chosen: ReadonlySet<number>, edit: OptionsEdit, primary: Station): Lists {
  const { price, sizes, source, station, add, remove = [] } = edit
  const next = (value: number) => !price || price.kind === "normal" ? value : price.kind === "fixed" ? price.value : !value ? value
    : cents(price.kind === "percent" ? value * (1 + price.value / 100) : value + price.value)
  return lists.map((list, size) => list.map((option, index) => {
    if (!chosen.has(index)) return option
    const moved = station ? moveTo(option, station, primary) : option
    const parts = moved.parts.filter(p => !remove.includes(p.name))
    if (add && !parts.some(p => samePortion(p, add[size]))) parts.push(add[size])
    const changed = { ...moved, parts }
    if (!price || (sizes && !sizes.includes(size))) return changed
    if (!source) return withPrice(changed, next(moved.price))
    if (price.kind === "normal") return withPrice(changed, NaN, source)
    const current = moved.prices?.[source] ?? moved.price, value = next(current)
    // Nothing to adjust, so the channel goes on following the normal price.
    return value === current && price.kind !== "fixed" || Number.isNaN(value) ? changed : withPrice(changed, value, source)
  }))
}

/** Why the menu would refuse the result, or null. */
export function changeProblem(lists: Lists, chosen: ReadonlySet<number>) {
  for (const list of lists) for (const [index, option] of list.entries()) {
    if (!chosen.has(index)) continue
    const all = [option.price, ...Object.values(option.prices ?? {})]
    if (all.some(price => price < 0)) return `O preço de ${option.label} ficaria negativo.`
    if (all.some(price => price > 99999)) return `O preço de ${option.label} ficaria alto demais.`
  }
  return null
}
