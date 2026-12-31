import type { MenuItem, Option, Product } from "./catalog.ts"
import type { OrderSource } from "./domain.ts"
import { available, minimumCharge } from "./recipes.ts"
import { money, sourceLabels } from "./ticketLabels.ts"

export const channels = Object.keys(sourceLabels) as OrderSource[]
type Prices = Partial<Record<OrderSource, number>>
/** What an option costs in one product: its normal price and those of the channels that differ. */
export type OptionPrice = Pick<Option, "price" | "prices">

const optionIn = (option: Option, source: OrderSource): Option => {
  if (!option.prices) return option
  const { prices, ...rest } = option
  return { ...rest, price: prices[source] ?? option.price }
}

/**
 * A product as one channel sells it: its own price and those of its options and add-ons. The prices of the other
 * channels are left out. Every price of an order starts here, on the server and on the screens. A combo is priced
 * with its items, so pass them through `channelItems` too.
 */
export function inChannel<T extends Product | MenuItem>(item: T, source: OrderSource): T {
  return { ...item, ...("prices" in item ? { base: item.prices[source] ?? item.base, prices: {} } : {}),
    groups: item.groups.map(group => ({ ...group, options: group.options.map(option => optionIn(option, source)) })),
    extras: item.extras.map(option => optionIn(option, source)) }
}
export const channelItems = <T extends Product | MenuItem>(items: T[], source: OrderSource) => items.map(item => inChannel(item, source))

const selling = new WeakMap<MenuItem[], Map<OrderSource, MenuItem[]>>()
/** What a channel can sell now. The same list comes back until the menu changes, so a screen redraws only what did. */
export function saleItems(items: MenuItem[], source: OrderSource): MenuItem[] {
  const known = selling.get(items) ?? new Map<OrderSource, MenuItem[]>()
  selling.set(items, known)
  const list = known.get(source) ?? channelItems(items.filter(item => available(item, items)), source)
  known.set(source, list)
  return list
}

/** The least a product costs, as Cardápio lists it. */
export const startingPrice = (item: Product) => item.base + item.groups.reduce((sum, group) => sum + minimumCharge(group), 0)

/** The channels where a product, one of its options or an add-on has a price of its own, and what it costs there. */
export function ownPrices(item: MenuItem) {
  const options = [...item.groups.flatMap(group => group.options), ...item.extras], normal = startingPrice(item)
  return channels.flatMap(source => {
    if (item.prices[source] === undefined && !options.some(option => option.prices?.[source] !== undefined)) return []
    const price = startingPrice(inChannel(item, source))
    // Only dearer or cheaper choices: the price in the list is the same, so say where the difference is.
    return [{ source, price, text: sourceLabels[source] + (item.prices[source] === undefined && price === normal ? ": outro preço nas opções" : " " + money(price)) }]
  })
}

/** The prices with these changes, where null removes one, or undefined when none is left. */
export function changedPrices(prices: Prices | undefined, change: Partial<Record<OrderSource, number | null>>): Prices | undefined {
  const next = Object.entries({ ...prices, ...change }).filter((entry): entry is [string, number] => entry[1] != null)
  return next.length ? Object.fromEntries(next) : undefined
}

/** The option with every price of `from`. Linked lists share their options, and each product keeps its own prices. */
export function pricedAs<T extends OptionPrice>(option: T, { price, prices }: OptionPrice): T {
  const next = { ...option, price }
  delete next.prices
  return prices ? { ...next, prices } : next
}

/** One price typed in an editor: of a channel, or the normal one. NaN is an empty field, which gives a channel the normal price. */
export const withPrice = <T extends OptionPrice>(option: T, value: number, source?: OrderSource): T =>
  source ? pricedAs(option, { price: option.price, prices: changedPrices(option.prices, { [source]: Number.isNaN(value) ? null : value }) }) : { ...option, price: value }

/** Every price of an option, to compare. PostgreSQL returns the channels in its own order. */
export const priceKey = ({ price, prices }: OptionPrice) => JSON.stringify([price, ...channels.map(source => prices?.[source] ?? null)])
