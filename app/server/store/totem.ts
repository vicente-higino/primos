import { createHash, randomInt } from "node:crypto"
import type { Prisma } from "../../generated/prisma/client.ts"
import type { MenuItem } from "../../src/catalog.ts"
import { channelItems } from "../../src/channelPrices.ts"
import type { NewRestaurantOrder } from "../../src/domain.ts"
import { noAsk } from "../../src/crm/quoteBody.ts"
import { ticketStations } from "../../src/kitchen.ts"
import { prepare, prepMinutes } from "../../src/recipes.ts"
import { cardProblem } from "../../src/store/card.ts"
import { defaultConfig, type StoreConfig } from "../../src/store/config.ts"
import { dayOf } from "../../src/store/hours.ts"
import { codeLetters, type CheckedLine, type Details, type KindState, type StoreMethod, type StoreView } from "../../src/store/model.ts"
import { pixProblem } from "../../src/store/pix.ts"
import { kitchenDelay } from "../../src/times.ts"
import { cleanName, recentMinutes, type TotemPayInput, type TotemPayment, type TotemRecent, type TotemService } from "../../src/totem/model.ts"
import { pricedLines, priceSale } from "../crm/pricing.ts"
import { db } from "../db.ts"
import { ordersChanged } from "../live.ts"
import { kitchenLoad, readyLoad } from "../load.ts"
import { createOrder } from "../orders.ts"
import { stockMenu, unavailableIngredients } from "../stock.ts"
import { cardsReady, pixReady } from "./ahead.ts"
import { announced, rankings, shelves, storeItems, withSuggestions } from "./catalog.ts"
import { cameBack, hurry, openCharge, payNow, pixSoon, pixStep } from "./charges.ts"
import { imageFile, picturesOf } from "./images.ts"
import { detailsOf, lockRow, shortages, totem } from "./orders.ts"
import { publicOrigin } from "./origin.ts"
import { check, digest, offered, publishedConfig, readState, StoreError } from "./state.ts"

/*
 * The Totem shows the online store's menu, with its photos and drawings, and takes its Pix and card through a QR code on
 * the screen (owner request, 2026-12-26). It works whether or not the store takes orders. Paying there follows the store's
 * rules in charges.ts: the order exists only when the money is there, and what cannot be made goes back by itself.
 */
const minute = 60_000
/** Someone stands in front of it and others wait, so the time is shorter than on a phone. */
const patience = { pix: 5, card: 10 }

/** The store's presentation. What it hides, limits by hour or does not deliver is a rule of the internet, not of the counter. */
async function shownConfig(): Promise<{ version: number; config: StoreConfig }> {
  const { version, config } = await publishedConfig(await readState()) ?? { version: 0, config: defaultConfig }
  return { version, config: { ...config, categories: config.categories.map(({ hidden: _, ...c }) => c), products: Object.fromEntries(Object.entries(config.products).map(([id, { hidden: _h, hours: _t, not: _n, ...show }]) => [id, show])) } }
}
/** With the prices of the Totem. */
const priced = (items: MenuItem[]) => channelItems(items, "Kiosk")

/** The store's own ways to pay ahead, where Pagamentos accepts them at the Totem. Without a provider nobody could confirm them. */
function methodsAt(type: TotemService, config: StoreConfig, methods: Awaited<ReturnType<typeof offered>>): StoreMethod[] {
  const fits = (id: string) => methods.some(m => m.id === id && m.kiosk && (type === "Pickup" ? m.pickup : m.dineIn))
  const ahead = { cash: false, prepay: true, first: true }
  return [...(config.pix.on && pixReady() && !pixProblem(config.pix, methods) && fits(config.pix.method) ? [{ id: config.pix.method, name: "Pix", ...ahead }] : []),
    ...(config.card.on && cardsReady() && !cardProblem(config.card, methods) && fits(config.card.method) ? [{ id: config.card.method, name: "Cartão", ...ahead, card: true }] : [])]
}

export async function totemView(): Promise<StoreView> {
  const { version, config } = await shownConfig(), now = Date.now(), menu = await stockMenu(), methods = await offered(), ranks = await rankings()
  const items = storeItems(priced(menu.items), config), visible = new Set(items.filter(i => !i.inside).map(i => i.id))
  const open: KindState = { now: true, later: false, reason: "", opensAt: null, closesAt: null, until: null }, hours = { periods: [], special: [] }
  return { version, menuVersion: menu.version, name: config.name, description: config.description, legalName: "", document: "", phone: "", whatsapp: "", email: "", address: "", instagram: "", facebook: "",
    color: config.color, logo: config.logo, cover: config.cover, announcement: "", banners: [], texts: defaultConfig.texts, faq: [], accepting: true,
    kinds: { pickup: open, table: open }, hours: { delivery: hours, pickup: hours }, estimate: { pickup: 0, delivery: null }, schedule: false, minimumCents: 0, feeCents: null,
    methods: { pickup: methodsAt("Pickup", config, methods), table: methodsAt("Dine in", config, methods) },
    offers: await announced(dayOf(now), "Kiosk"), categories: shelves(config, items), popular: ranks.popular.filter(id => visible.has(id)), items: withSuggestions(config, items, ranks),
    feedback: false, accounts: false, emailCodes: false, at: new Date(now).toISOString() }
}
/** Only a photo of the published store. */
export async function totemImage(id: string, width: number) {
  return picturesOf((await shownConfig()).config).includes(id) ? imageFile(id, width) : null
}

/** Only the Totem that asked for a payment sees it. */
const tokenOf = (id: string, deviceId: string) => createHash("sha256").update(`totem:${deviceId}:${id}`).digest("base64url"), keyOf = (id: string, deviceId: string) => digest(tokenOf(id, deviceId))
/** The store's page of one order, or null while the store is not on the internet. The secret is after the #, which no server receives. */
const followAt = (id: string, deviceId: string) => { const origin = publicOrigin(); return origin && origin + "/pedido#" + tokenOf(id, deviceId) || null }
const mine = async (id: string, deviceId: string) => {
  const row = await db.onlineOrder.findUnique({ where: { id }, include: { charges: { orderBy: { createdAt: "desc" } }, order: { select: { number: true } } } })
  check(row?.totem && row.tokenHash === keyOf(id, deviceId), "Pagamento não encontrado.", "missing")
  return row
}
type Row = Awaited<ReturnType<typeof mine>>
function shown(row: Row, deviceId: string, now: number): TotemPayment {
  const card = !!detailsOf(row).method?.card, about = { card, cents: row.totalCents, left: Math.max(0, +(row.payBy ?? 0) - now), number: row.order?.number ?? null, message: row.message ?? "", code: null, follow: null }
  if (row.state === "accepted") return { ...about, state: "paid", follow: followAt(row.id, deviceId) }
  if (row.state === "submitted") return { ...about, state: "confirming" }
  if (row.state !== "paying") return { ...about, state: row.charges.some(c => c.state === "confirmed") ? "returned" : "canceled" }
  const pay = payNow(row, now)
  if (!pay.card) return { ...about, state: pay.code ? "open" : pay.preparing ? "preparing" : "failed", code: pay.code }
  return { ...about, state: pay.card.state === "over" ? "failed" : pay.card.state, code: pay.card.url }
}
const newCode = () => Array.from({ length: 5 }, () => codeLetters[randomInt(codeLetters.length)]).join("")
const step = async () => { if (await pixStep()) ordersChanged() }

/** Writes down what is being paid and asks for its code. The same id always answers about the same payment. */
export async function startPayment(input: TotemPayInput, deviceId: string, now = Date.now()): Promise<TotemPayment> {
  const tokenHash = keyOf(input.id, deviceId), content = digest(JSON.stringify(input))
  await readyLoad()
  await db.$transaction(async tx => {
    // Two copies of the same request wait for each other here.
    await tx.$queryRaw`SELECT id FROM "Device" WHERE id = ${deviceId} FOR UPDATE`
    const saved = await tx.onlineOrder.findUnique({ where: { id: input.id } })
    if (saved) return check(saved.tokenHash === tokenHash && saved.digest === content, "Este pagamento já foi usado. Comece outro.", "used")
    const { version, config } = await shownConfig(), method = methodsAt(input.orderType, config, await offered(tx)).find(m => !!m.card === input.card)
    check(method, "Esta forma de pagamento não está disponível agora.")
    const menu = await stockMenu(tx), kind = input.orderType === "Pickup" ? "pickup" as const : "table" as const, changed = "O cardápio mudou. Confira o pedido."
    check(menu.version === input.menuVersion, changed, "changed")
    const items = priced(menu.items), stations: { stations: string[] }[] = []
    const lines = input.lines.map((line): CheckedLine => {
      const item = items.find(i => i.id === line.productId)
      check(item, changed, "changed")
      try { const made = prepare(item, line.changes, false, items); stations.push({ stations: made.stations }); return { ...line, notes: line.notes.trim(), name: item.name, unitCents: Math.round(made.price * 100), without: [] } }
      catch { throw new StoreError("Confira as opções de " + item.name + ".") }
    })
    const short = shortages(lines, menu.items, await unavailableIngredients(tx), kind)
    check(!short.length, short.map(s => s.text).join(" · ") + ".")
    // As the Totem's own quote: automatic promotions, without a customer or a method.
    const costed = pricedLines(lines.map(({ id, productId, name, quantity, changes }) => ({ id, productId, name, quantity, changes })), menu.items, "Kiosk")
    const { pricing: { priced: sum } } = await priceSale(tx, { source: "Kiosk", orderType: input.orderType, method: null, areaId: null, feeCents: 0 }, costed, null, noAsk, { at: now })
    check(sum.totalCents === input.expectedCents && sum.totalCents > 0, "O valor mudou. Confira o pedido.", "changed")
    const prep = prepMinutes(lines, menu.items) + kitchenDelay(await kitchenLoad(tx), ticketStations(stations as Parameters<typeof ticketStations>[0]))
    const details: Details = { name: cleanName(input.name) || "Totem", phone: "", kind, notes: "", lines, place: null, area: null, method, tenderedCents: null, itemsCents: sum.itemsCents, discountCents: sum.discountCents, feeCents: 0, feeDiscountCents: 0, cashbackCents: 0, totalCents: sum.totalCents,
      offers: sum.applied.map(a => ({ name: a.name, cents: a.itemCents })), asked: { codes: [], rewards: [], cashback: 0 }, prep, travel: 0, table: null }
    const payBy = new Date(now + (method.card ? Math.min(patience.card, config.card.minutes) : Math.min(patience.pix, config.pix.minutes)) * minute)
    const made = await tx.onlineOrder.create({ data: { id: input.id, totem: true, state: "paying", payBy, deadline: payBy, tokenHash, digest: content, code: newCode(),
      orderType: input.orderType, details: details as unknown as Prisma.InputJsonValue, totalCents: sum.totalCents, menuVersion: menu.version, storeVersion: version, promisedAt: new Date(now + prep * minute), createdAt: new Date(now),
      events: { create: { action: "Enviado", actor: totem.actor, deviceId } } } })
    await openCharge(tx, { ...made, payBy }, !!method.card, now)
  }, { timeout: 20_000, maxWait: 15_000 })
  await step()
  return shown(await mine(input.id, deviceId), deviceId, now)
}

export async function paymentState(id: string, deviceId: string, now = Date.now()) {
  const row = await mine(id, deviceId)
  if (row.state === "paying") await hurry(id, now)
  return shown(row, deviceId, now)
}

/** The customer goes back, or the time ended. The provider is asked once more first, so money already sent still becomes the order. */
export async function cancelPayment(id: string, deviceId: string, now = Date.now()) {
  if ((await mine(id, deviceId)).state === "paying" && await cameBack(id)) ordersChanged()
  await db.$transaction(async tx => {
    const row = await lockRow(tx, id)
    if (row.state !== "paying") return
    await tx.onlineOrder.update({ where: { id }, data: { state: "canceled", decidedAt: new Date(now), decidedBy: totem.actor } })
    await tx.onlineEvent.create({ data: { onlineId: id, actor: totem.actor, deviceId, action: "Cancelado no Totem" } })
  })
  // The code stops working. Whoever pays it even so gets the money back.
  pixSoon()
  return shown(await mine(id, deviceId), deviceId, now)
}

/**
 * An order to be paid at the counter. While the store is on the internet it also gets the store's page to follow it by, in
 * the same transaction. The page is never how the order came in: the kitchen has it already.
 */
export async function saveTotemOrder(sale: NewRestaurantOrder, audit: { actor?: string; deviceId: string }) {
  const follow = followAt(sale.id, audit.deviceId)
  return db.$transaction(async tx => {
    const order = await createOrder(tx, sale, audit, true, undefined, undefined, "Kiosk")
    // A repeat of the same request finds both.
    if (!follow || await tx.onlineOrder.count({ where: { id: sale.id } })) return { ...order, follow }
    const { version } = await shownConfig(), menu = await tx.menuRevision.findUniqueOrThrow({ where: { version: order.menuVersion! } }), totalCents = Math.round(order.total * 100)
    const units = pricedLines(order.lines.map(l => ({ id: l.id, productId: l.productId!, name: l.name, quantity: l.quantity, changes: l.changes ?? {} })), menu.items as unknown as MenuItem[], "Kiosk")
    const lines = order.lines.map((l): CheckedLine => ({ id: l.id, productId: l.productId!, quantity: l.quantity, changes: l.changes ?? {}, notes: l.notes ?? "", name: l.name, unitCents: units.find(u => u.id === l.id)?.unitCents ?? 0, without: [] }))
    const itemsCents = lines.reduce((sum, l) => sum + l.unitCents * l.quantity, 0), discountCents = Math.max(0, itemsCents - totalCents)
    const details: Details = { name: order.customer, phone: "", kind: order.orderType === "Pickup" ? "pickup" : "table", notes: "", lines, place: null, area: null, method: null, tenderedCents: null, itemsCents, discountCents, feeCents: 0, feeDiscountCents: 0, cashbackCents: 0, totalCents,
      offers: discountCents ? [{ name: "Desconto", cents: discountCents }] : [], asked: { codes: [], rewards: [], cashback: 0 }, prep: 0, travel: 0, table: null }
    const now = new Date(), promisedAt = new Date(order.promisedAt)
    await tx.onlineOrder.create({ data: { id: sale.id, totem: true, state: "accepted", orderId: order.id, tokenHash: keyOf(sale.id, audit.deviceId), digest: "", code: newCode(), orderType: order.orderType, details: details as unknown as Prisma.InputJsonValue, totalCents, menuVersion: order.menuVersion!, storeVersion: version,
      promisedAt, deadline: promisedAt, decidedAt: now, decidedBy: totem.actor, createdAt: now, events: { create: { action: "Aceito", actor: totem.actor, deviceId: audit.deviceId } } } })
    return { ...order, follow }
  }, { timeout: 20_000, maxWait: 15_000 })
}

/** What was ordered at the Totems lately. */
export async function recentOrders(now = Date.now()): Promise<TotemRecent[]> {
  const rows = await db.order.findMany({ where: { source: "Kiosk", canceledAt: null, createdAt: { gte: new Date(now - recentMinutes * minute) } }, orderBy: { createdAt: "desc" }, take: 20, select: { number: true, customer: true, createdAt: true, lines: { orderBy: { position: "asc" }, select: { name: true, quantity: true } } } })
  return rows.map(({ number, customer, createdAt, lines: [first, ...more] }) => ({ number, name: customer === "Totem" ? "" : customer.trim().split(/\s+/)[0] ?? "", items: first ? first.quantity + "× " + first.name + (more.length ? " e mais " + more.length : "") : "", at: createdAt.toISOString() }))
}
