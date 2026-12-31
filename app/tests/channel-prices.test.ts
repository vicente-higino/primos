import assert from "node:assert/strict"
import test from "node:test"
import { menuItems, type MenuItem, type Option } from "../src/catalog.ts"
import { channelItems, channels, inChannel, ownPrices, saleItems } from "../src/channelPrices.ts"
import { carryOptions, changeOptions, changeProblem, editPrice, joinFlavours, published, sizeValues } from "../src/flavours.ts"
import { applyChanges, bulkChanges, type PriceEdit } from "../src/menuChanges.ts"
import { copyOptions, confirmLinked, extrasShape, linkedShape, linkExtras, optionPrices, ownExtras } from "../src/menuGroups.ts"
import { draftTotal, initialChoices, prepare } from "../src/recipes.ts"
import { repeatOrder } from "../src/review.ts"
import { defaultConfig } from "../src/store/config.ts"
import { kioskMenu } from "../server/terminals.ts"
import type { NewRestaurantOrder, OrderSource } from "../src/domain.ts"

process.env.DATABASE_URL ??= "postgresql://none@127.0.0.1:1/none"
const { bare, pricedLines } = await import("../server/crm/pricing.ts")
const { priceOf } = await import("../server/messaging/live/prices.ts")
const { priceOrder } = await import("../server/orders.ts")
const { storeItems } = await import("../server/store/catalog.ts")

/** The seed menu without links and at one price for every channel, so each test sets the ones it is about. */
const plain = (): MenuItem[] => structuredClone(menuItems).map(({ extrasLinkId: _, ...product }, i) => {
  const ids = (options: Option[], kind: string) => options.map(({ prices: _, ...o }, n) => ({ ...o, id: `${i}${kind}${n}` }))
  return { ...product, id: "p" + i, availability: "active", minutes: null, prices: {}, extras: ids(product.extras, "e"), groups: product.groups.map(({ linkId: _, ...g }, n) => ({ ...g, options: ids(g.options, "g" + n + "-") })) }
})
const named = (items: MenuItem[], name: string) => items.find(i => i.name === name)!
const pizza = "Pizza Média 30cm", burger = "X-duplo"
/** The demonstration menu where a flavour, an add-on and a can cost something else in some channels, and a combo sells that can. */
function varied() {
  const items = plain(), can = named(items, "Lata")
  named(items, pizza).groups.find(g => g.halves)!.options.find(o => o.label === "Calabresa")!.prices = { iFood: 25, Online: 21 }
  named(items, burger).extras.find(o => o.label === "Bacon")!.prices = { iFood: 8, Kiosk: 5 }
  named(items, burger).prices = { iFood: 24 }
  can.groups[0].options.at(-1)!.prices = { iFood: can.groups[0].options.at(-1)!.price + 2 }
  items.push({ ...can, id: "combo", name: "Combo", base: 30, parts: [], groups: [], components: [{ productId: can.id, quantity: 2 }] })
  return items
}
const halfway = { "1ª metade": "Calabresa", "2ª metade": "Mussarela" }
const line = (items: MenuItem[], name: string, changes: Record<string, string>) => ({ id: "l", productId: named(items, name).id, name, quantity: 1, changes: { ...initialChoices(named(items, name), items), ...changes }, stations: [] })
const order = (source: OrderSource, lines: ReturnType<typeof line>[]) => ({ source, orderType: "Pickup", lines } as unknown as NewRestaurantOrder)
const total = (items: MenuItem[], source: OrderSource, lines: ReturnType<typeof line>[]) => priceOrder(order(source, lines), items).total

test("a menu without option prices sells for the same in every channel", () => {
  const items = plain()
  for (const source of channels) for (const [i, item] of channelItems(items, source).entries()) assert.deepEqual(item, items[i])
})

test("each half, add-on, size and combo item takes the price of the order's channel", () => {
  const items = varied(), can = named(items, "Lata"), last = can.groups[0].options.at(-1)!, key = can.groups[0].label
  const base = named(items, pizza).base, half = line(items, pizza, halfway)
  assert.equal(total(items, "Counter", [half]), base + 18 + 18)
  assert.equal(total(items, "iFood", [half]), base + 25 + 18)
  assert.equal(total(items, "Online", [half]), base + 21 + 18)
  const bacon = line(items, burger, { "+Bacon": "2" })
  assert.deepEqual((["Counter", "iFood", "Kiosk"] as const).map(source => total(items, source, [bacon])), [18 + 12, 24 + 16, 18 + 10])
  const standard = Math.min(...can.groups[0].options.map(o => o.price)), combo = line(items, "Combo", { [`@${can.id}:${key}`]: last.label })
  assert.equal(total(items, "Counter", [combo]), 30 + (last.price - standard) * 2)
  assert.equal(total(items, "iFood", [combo]), 30 + (last.price + 2 - Math.min(...can.groups[0].options.map(o => o.prices?.iFood ?? o.price))) * 2)
  // Offers read the same prices.
  for (const source of channels) for (const l of [half, bacon, combo])
    assert.equal(pricedLines([l], items, source)[0].unitCents, Math.round(total(items, source, [l]) * 100), source)
  assert.deepEqual(bare(pricedLines([bacon], items, "iFood"))[0].options, [{ label: "Hambúrguer", cents: 0 }, { label: "Bacon", cents: 1600 }])
  assert.equal(inChannel(items[0], "iFood").groups.some(g => g.options.some(o => o.prices)), false)
  assert.ok(named(items, burger).extras.some(o => o.prices), "the menu itself is not changed")
})

test("changing the channel reprices what is already in the order", () => {
  const items = varied(), draft = [line(items, pizza, halfway), line(items, burger, { "+Bacon": "1" })]
  const seen = (source: OrderSource) => draftTotal(draft, channelItems(items, source))
  assert.equal(seen("iFood") - seen("Counter"), (25 - 18) + (24 - 18) + 2)
  for (const source of channels) {
    assert.equal(seen(source), total(items, source, draft))
    assert.equal(repeatOrder({ lines: draft }, source, { version: 1, canEdit: false, items }, () => "n").subtotal, seen(source))
  }
})

test("customers see the price of their channel and never the others", () => {
  const items = varied(), secret = /"prices":\{"|iFood/
  const kiosk = kioskMenu(items), store = storeItems(items, defaultConfig), totem = storeItems(channelItems(items, "Kiosk"), defaultConfig)
  for (const list of [kiosk, store, totem]) assert.doesNotMatch(JSON.stringify(list), secret)
  const bacon = (list: Pick<MenuItem, "name" | "extras">[]) => list.find(i => i.name === burger)!.extras.find(o => o.label === "Bacon")!.price
  assert.deepEqual([bacon(kiosk), bacon(store), bacon(totem)], [5, 6, 5])
  const flavour = (list: Pick<MenuItem, "name" | "groups">[]) => list.find(i => i.name === pizza)!.groups.find(g => g.halves)!.options.find(o => o.label === "Calabresa")!.price
  assert.deepEqual([flavour(kiosk), flavour(store), flavour(totem)], [18, 21, 18])
  named(items, burger).extras.find(o => o.label === "Bacon")!.prices = { WhatsApp: 7 }
  assert.equal(priceOf(named(items, burger), items, { "+Bacon": "1" }).cents, 2500)
})

test("shared lists carry each product's own prices", () => {
  const items = varied(), big = structuredClone(named(items, "Pizza Gigante 45cm")), medium = named(items, pizza)
  const halves = (item: MenuItem) => item.groups.find(g => g.halves)!, calabresa = (list: Option[]) => list.find(o => o.label === "Calabresa")!
  const lists = joinFlavours([big, medium].map(item => ({ item, group: halves(item) })), new Map()).map(published)
  assert.equal(calabresa(lists[0]).prices, undefined)
  assert.deepEqual(calabresa(lists[1]).prices, { iFood: 25, Online: 21 })
  assert.deepEqual(sizeValues(lists[1]).filter(v => v.prices), [{ price: 18, prices: { iFood: 25, Online: 21 }, amounts: calabresa(lists[1]).parts.map(p => p.amount) }])
  // The other way round, the first size's prices do not reach the second.
  calabresa(lists[0]).prices = { iFood: 99 }
  assert.deepEqual(calabresa(carryOptions(lists[0], lists[0], lists[1])).prices, { iFood: 25, Online: 21 })
  assert.equal(calabresa(carryOptions(lists[1], lists[1], lists[0].map(o => { const { prices: _, ...rest } = o; return rest }))).prices, undefined)
  const other = named(items, "X-egg"), mine = named(items, burger), extra = (list: Option[]) => list.find(o => o.label === "Bacon")!
  assert.equal(extra(linkExtras(other, mine)).prices, undefined)
  assert.deepEqual(extra(linkExtras(mine, other)).prices, { iFood: 8, Kiosk: 5 })
  assert.deepEqual(extra(ownExtras(mine.extras, { ...other, extras: mine.extras.map(o => ({ ...o, prices: { Phone: 1 } })) })).prices, { Phone: 1 })
  assert.deepEqual(extra(copyOptions(mine.extras, "Grill", "Grill")).prices, { iFood: 8, Kiosk: 5 }, "a copy keeps every price")
  // They are prices, not part of what a link shares.
  const group = halves(medium), without = { ...group, options: group.options.map(o => { const { prices: _, ...rest } = o; return rest }) }
  assert.equal(linkedShape(group), linkedShape(without))
  assert.notEqual(optionPrices(group), optionPrices(without))
  assert.equal(extrasShape(mine), extrasShape({ ...mine, extras: mine.extras.map(o => ({ ...o, prices: undefined })) }))
  assert.equal(confirmLinked(mine, items), true)
})

test("several options change in one channel", () => {
  const list: Option[] = [{ label: "A", price: 10, parts: [] }, { label: "B", price: 20, prices: { iFood: 30, Phone: 1 }, parts: [] }, { label: "Grátis", price: 0, parts: [] }]
  const all = new Set([0, 1, 2]), run = (edit: Parameters<typeof changeOptions>[2]) => changeOptions([list], all, edit, "Grill")[0]
  assert.deepEqual(run({ source: "iFood", price: { kind: "percent", value: 10 } }).map(o => [o.price, o.prices]), [[10, { iFood: 11 }], [20, { iFood: 33, Phone: 1 }], [0, undefined]])
  assert.deepEqual(run({ price: { kind: "percent", value: 10 } }).map(o => [o.price, o.prices]), [[11, undefined], [22, { iFood: 30, Phone: 1 }], [0, undefined]], "the normal price leaves the channels alone")
  assert.deepEqual(run({ source: "iFood", price: { kind: "fixed", value: 5 } }).map(o => o.prices?.iFood), [5, 5, 5])
  assert.deepEqual(run({ source: "iFood", price: { kind: "normal" } }).map(o => o.prices), [undefined, { Phone: 1 }, undefined])
  assert.match(changeProblem([run({ source: "iFood", price: { kind: "amount", value: -11 } })], all)!, /A ficaria negativo/)
  assert.deepEqual(editPrice([list], 0, 0, 12, "Phone")[0][0], { label: "A", price: 10, prices: { Phone: 12 }, parts: [] })
  assert.ok(!("prices" in editPrice(editPrice([list], 0, 0, 12, "Phone"), 0, 0, NaN, "Phone")[0][0]), "an empty field goes back to the normal price")
})

test("a bulk edit reaches option prices by channel only when both were chosen", () => {
  const items = varied(), item = named(items, burger), bacon = item.extras.find(o => o.label === "Bacon")!
  const change = (targets: ("channels" | "extras")[]) => bulkChanges(items, [item.id], { price: { kind: "percent", value: 10, targets } })[0].options?.find(o => o.id === bacon.id)
  assert.deepEqual(change(["extras"]), { id: bacon.id, group: undefined, price: 6.6 })
  assert.equal(change(["channels"]), undefined)
  assert.deepEqual(change(["channels", "extras"])!.prices, { iFood: 8.8, Kiosk: 5.5 })
})

test("a bulk edit gives a channel its first prices, starting from the normal ones", () => {
  const items = plain(), item = named(items, burger), can = named(items, "Lata"), bacon = item.extras.find(o => o.label === "Bacon")!, picanha = item.groups[0].options.at(-1)!
  const run = (price: PriceEdit, list = items) => applyChanges(list, bulkChanges(list, [item.id, can.id, named(list, pizza).id], { price }), () => "new").items
  const all = ["base", "options", "extras"] as const, first = run({ kind: "percent", value: 10, targets: [...all], source: "iFood" }), made = named(first, burger)
  assert.deepEqual([made.base, made.prices, named(first, "Lata").prices], [item.base, { iFood: 19.8 }, { iFood: 8.25 }])
  assert.deepEqual(made.extras.find(o => o.id === bacon.id)!.prices, { iFood: 6.6 })
  assert.deepEqual(made.groups[0].options.map(o => o.prices), [undefined, undefined, { iFood: 5.5 }], "free meats stay free")
  assert.equal(picanha.price, 5)
  const calabresa = named(first, pizza).groups.find(g => g.halves)!.options.find(o => o.label === "Calabresa")!
  assert.deepEqual([calabresa.price, calabresa.prices, named(first, pizza).prices], [18, { iFood: 19.8 }, {}], "a pizza costs what its flavours cost")
  assert.equal(named(first, "X-egg"), named(items, "X-egg"), "the others are left alone")
  // A second edit starts from the channel's price, and another channel from the normal one.
  const second = run({ kind: "amount", value: -1, targets: ["base"], source: "iFood" }, run({ kind: "fixed", value: 30, source: "Kiosk" }, first))
  assert.deepEqual(named(second, burger).prices, { iFood: 18.8, Kiosk: 30 })
  const back = run({ kind: "normal", source: "iFood", targets: [...all] }, second)
  assert.deepEqual([named(back, burger).prices, named(back, burger).extras.some(o => o.prices), named(back, burger).base], [{ Kiosk: 30 }, false, item.base])
})

test("the list says which channels charge something else", () => {
  const items = plain(), item = named(items, burger), said = (name: string) => ownPrices(named(items, name)).map(o => o.text.replace(/\s/g, " "))
  assert.deepEqual(said(burger), [])
  item.prices = { iFood: 16 }
  item.extras[0].prices = { Kiosk: 9 }
  assert.deepEqual(said(burger), ["Totem: outro preço nas opções", "iFood R$ 16,00"])
  for (const o of named(items, pizza).groups.find(g => g.halves)!.options) o.prices = { iFood: o.price + 1 }
  assert.deepEqual(said(pizza), ["iFood R$ 38,00"])
})

test("a preview without choices uses the cheapest option of the channel", () => {
  const items = varied(), item = named(items, pizza)
  for (const o of item.groups.find(g => g.halves)!.options) o.prices = { iFood: o.price + 10 }
  assert.equal(prepare(inChannel(item, "iFood"), {}, true).price - prepare(inChannel(item, "Counter"), {}, true).price, 20)
})

test("the products of a channel are the same list until the menu changes", () => {
  const item = { id: "a", name: "A", base: 10, prices: { iFood: 12 }, category: "", station: "Grill", availability: "active" as const, minutes: null, parts: [], groups: [], extras: [], limit: 0, removable: [] }
  const items = [item, { ...item, id: "b", stockOut: true }]
  assert.equal(saleItems(items, "iFood"), saleItems(items, "iFood"))
  assert.deepEqual(saleItems(items, "iFood").map(i => [i.id, i.base]), [["a", 12]])
  assert.equal(saleItems(items, "Counter")[0].base, 10)
  assert.equal(saleItems([{ ...item, base: 11 }], "Counter")[0].base, 11)
})
