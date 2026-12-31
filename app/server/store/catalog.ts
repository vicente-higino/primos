import type { MenuItem, Option } from "../../src/catalog.ts"
import { inChannel } from "../../src/channelPrices.ts"
import { conditionsOf, type Promotion } from "../../src/crm/offers.ts"
import { available, prepMinutes, takesPackaging } from "../../src/recipes.ts"
import { kitchenDelay } from "../../src/times.ts"
import { hoursOf, inDates, kindType, orderKinds, type OrderKind, type StoreConfig } from "../../src/store/config.ts"
import { dayOf } from "../../src/store/hours.ts"
import { stateOf } from "../../src/store/status.ts"
import { centimetres, drawingOf, shownLook, toppedLook, type Drawable } from "../../src/store/drawing.ts"
import { cardProblem } from "../../src/store/card.ts"
import { pixProblem } from "../../src/store/pix.ts"
import { cardsReady, pixReady } from "./ahead.ts"
import type { DrawnOption, KindState, StoreItem, StoreMethod, StoreView } from "../../src/store/model.ts"
import type { StoreState } from "../../generated/prisma/client.ts"
import { deliveryPlan } from "../areas.ts"
import { inPeriod, liveOffers } from "../crm/common.ts"
import { db } from "../db.ts"
import { kitchenLoad } from "../load.ts"
import { activeStations } from "../stations.ts"
import { stockMenu } from "../stock.ts"
import { busyNow } from "./capacity.ts"
import { mailReady } from "./mail.ts"
import { draftOf, offered, pausedNow, publishedConfig, readState, todayOf, type Tx } from "./state.ts"

const cleanOption = ({ id, label, price, stockOut, parts }: Option, drawings?: StoreConfig["drawings"], pizza = false): DrawnOption => ({ id, label, price, ...(stockOut ? { stockOut } : {}),
  // Only what may be left out has a name here. Amounts, stations and ingredient ids stay inside.
  parts: parts.filter(p => p.removable).map(p => ({ name: p.name, amount: 0, unit: "un" as const, station: "", removable: true })),
  ...(drawings?.on && parts.length ? { look: parts.map(p => ({ ...(pizza ? toppedLook : shownLook)(p, drawings), ...(p.removable ? { name: p.name } : {}) })).filter(l => l.as !== "none").slice(0, pizza ? 16 : 8) } : {}) })

export const drawable = (item: MenuItem): Drawable => ({ id: item.id, name: item.name, category: item.category, removable: item.removable, halves: item.groups.some(g => g.halves), ...(item.components?.length ? { combo: true as const } : {}),
  parts: item.parts.map(({ name, amount, unit, ingredientId }) => ({ name, amount, unit, ingredientId })),
  choices: item.groups.filter(g => !g.halves).map(g => { const usual = g.options.find(o => o.label === g.defaultLabel) ?? g.options.find(o => !o.stockOut) ?? g.options[0]; return { label: g.label, units: (g.max ?? 1) > 1 ? g.min ?? 1 : 1, parts: (usual?.parts ?? []).map(({ name, amount, unit, ingredientId }) => ({ name, amount, unit, ingredientId })) } }),
  ...(item.groups.some(g => g.halves) ? { sample: item.groups.find(g => g.halves)!.options.toSorted((a, b) => b.parts.length - a.parts.length)[0]?.parts.map(({ name, amount, unit, ingredientId }) => ({ name, amount, unit, ingredientId })) } : {}) })

/** The product without recipe, stock, station, preparation time or the prices of other channels. */
export function storeItem(listed: MenuItem, config: StoreConfig, inside = false, largest = 0): StoreItem {
  const item = inChannel(listed, "Online")
  const { hidden: _h, position: _p, drawing: own, layers, ...show } = config.products[item.id] ?? {}, drawing = drawingOf(drawable(item), config.drawings, own ?? config.categories.find(c => c.name === item.category)?.drawing, largest, layers)
  // Without packaging it is served only at the table.
  const not = item.packagingOut ? orderKinds.filter(k => show.not?.includes(k) || takesPackaging(kindType[k])) : show.not
  return { ...show, ...(not ? { not } : {}), id: item.id, name: item.name, category: item.category, availability: item.availability, base: item.base, prices: {}, minutes: null, station: "",
    parts: item.parts.filter(p => item.removable.includes(p.name)).map(p => ({ name: p.name, amount: 0, unit: "un" as const, station: "" })), removable: item.removable, limit: item.limit,
    groups: item.groups.map(({ min, max, label, options, defaultLabel, extraPrice, halves }) => ({ label, options: options.map(o => cleanOption(o, config.drawings, drawing?.figure === "disc")),
      ...(min === undefined ? {} : { min }), ...(max === undefined ? {} : { max }), ...(defaultLabel === undefined ? {} : { defaultLabel }), ...(extraPrice === undefined ? {} : { extraPrice }), ...(halves ? { halves } : {}) })),
    extras: item.extras.map(o => cleanOption(o, config.drawings, drawing?.figure === "disc")), ...(item.halfExtras === undefined ? {} : { halfExtras: item.halfExtras }), ...(item.components?.length ? { components: item.components } : {}),
    ...(item.stockOut ? { stockOut: true } : {}), ...(item.missing?.length ? { missing: item.missing } : {}), ...(inside ? { inside: true } : {}), ...(drawing ? { drawing } : {}) }
}
export const hiddenOnline = (item: Pick<MenuItem, "id" | "category" | "availability">, config: StoreConfig) =>
  item.availability === "archived" || !!config.products[item.id]?.hidden || !!config.categories.find(c => c.name === item.category)?.hidden

/** Products on display, in the managers' order, then the parts of their combos. */
export function storeItems(items: MenuItem[], config: StoreConfig): StoreItem[] {
  const rank = new Map(config.categories.map((c, i) => [c.name, i])), place = (i: MenuItem) => config.products[i.id]?.position ?? 10_000
  const shown = items.filter(i => !hiddenOnline(i, config))
    .sort((a, b) => (rank.get(a.category) ?? 999) - (rank.get(b.category) ?? 999) || place(a) - place(b))
  const seen = new Set(shown.map(i => i.id)), parts = new Set(shown.flatMap(i => (i.components ?? []).map(c => c.productId)))
  // Pizzas keep their sizes against each other.
  const largest = Math.max(0, ...shown.filter(i => i.groups.some(g => g.halves)).map(i => centimetres(i.name)))
  return [...shown.map(i => storeItem(i, config, false, i.groups.some(g => g.halves) ? largest : 0)), ...items.filter(i => parts.has(i.id) && !seen.has(i.id)).map(i => storeItem(i, config, true))]
    .map(i => ({ ...i, ...(available(i, items) || i.stockOut ? {} : { stockOut: true }) }))
}

const popularDays = 60, minimumOrders = 5
type Ranking = { at: number; popular: string[]; pairs: Map<string, string[]> }
let ranking: Ranking | undefined
/** From real finished orders only. A product appears after a few orders, and no number is ever shown. */
export async function rankings(): Promise<Ranking> {
  if (ranking && Date.now() - ranking.at < 60 * 60_000) return ranking
  const since = new Date(Date.now() - popularDays * 86_400_000)
  const popular = await db.$queryRaw<{ id: string }[]>`SELECT l."productId" AS id FROM "OrderLine" l JOIN "Order" o ON o.id = l."orderId"
    WHERE l."productId" IS NOT NULL AND o."canceledAt" IS NULL AND o.status = 'completed' AND o."createdAt" >= ${since}
    GROUP BY 1 HAVING count(DISTINCT o.id) >= ${minimumOrders} ORDER BY count(DISTINCT o.id) DESC, 1 LIMIT 12`
  const pairs = await db.$queryRaw<{ a: string; b: string }[]>`SELECT a."productId" AS a, b."productId" AS b FROM "OrderLine" a JOIN "OrderLine" b ON b."orderId" = a."orderId" AND b."productId" <> a."productId"
    JOIN "Order" o ON o.id = a."orderId" WHERE o."canceledAt" IS NULL AND o.status = 'completed' AND o."createdAt" >= ${since}
    GROUP BY 1, 2 HAVING count(DISTINCT o.id) >= ${minimumOrders} ORDER BY a."productId", count(DISTINCT o.id) DESC, b."productId"`
  const found = new Map<string, string[]>()
  for (const { a, b } of pairs) if ((found.get(a)?.length ?? 0) < 4) found.set(a, [...found.get(a) ?? [], b])
  return ranking = { at: Date.now(), popular: popular.map(p => p.id), pairs: found }
}
export const forgetRankings = () => { ranking = undefined }

/** Promotions anyone can see. Those for certain customers, or by code, are never announced. */
export async function announced(day: string, source: "Online" | "Kiosk" | "WhatsApp" = "Online") {
  // The Totem applies nothing that depends on how the customer pays, and delivers nothing.
  const here = source === "Kiosk", never = (def: Promotion) => here && (def.benefits.every(b => b.kind === "delivery") || conditionsOf(def.rules).some(c => c.kind === "type" && !c.not && !c.in.some(t => t !== "Delivery")))
  const personal = new Set([...here ? ["method"] : [], "identified", "tag", "segment", "tier", "first", "purchases", "spent", "away", "birthday", "anniversary"])
  return (await liveOffers(db, ["promotion"])).filter(o => { const def = o.definition as Promotion, rules = conditionsOf(def.rules)
    return def.trigger === "auto" && !never(def) && !!def.text.trim() && inPeriod(def, day) && !rules.some(c => personal.has(c.kind) || (c.kind === "source" && c.in.includes(source) === !!c.not)) })
    .map(o => ({ name: o.name, text: (o.definition as Promotion).text }))
}

export function kindState(config: StoreConfig, state: StoreState, kind: OrderKind, at: number, busy: Partial<Record<OrderKind, boolean>> = {}): KindState {
  return stateOf({ hours: hoursOf(config, kind, todayOf(state)), cutoffMinutes: config.cutoffMinutes, scheduled: config.schedule.on, busy: busy[kind] },
    { accepting: state.accepting, pause: pausedNow(state, at), pausedUntil: state.pausedUntil?.toISOString() ?? null }, kind, at)
}

/** Minutes of preparation promised to a new order, before any travel. */
export async function preparation(tx: Tx | typeof db, config: StoreConfig, state: StoreState, lines: { productId?: string }[], items: MenuItem[], stations: string[] = []) {
  const load = kitchenDelay(await kitchenLoad(tx as Tx), stations)
  return (config.prepMinutes ?? prepMinutes(lines, items)) + load + state.extraPrep
}

/** Categories on display, in the managers' order, then the ones they have not placed yet. */
export const shelves = (config: StoreConfig, items: StoreItem[]) => [...config.categories.filter(c => !c.hidden), ...[...new Set(items.filter(i => !i.inside).map(i => i.category))].filter(name => !config.categories.some(c => c.name === name)).map(name => ({ name }))]
  .filter(c => items.some(i => !i.inside && i.category === c.name))
export function withSuggestions(config: StoreConfig, items: StoreItem[], ranks: Ranking) {
  const visible = new Set(items.filter(i => !i.inside).map(i => i.id))
  return items.map(i => config.recommend.on && !i.inside ? { ...i, suggest: [...new Set([...i.suggest ?? [], ...config.recommend.history ? ranks.pairs.get(i.id) ?? [] : []])].filter(id => visible.has(id) && id !== i.id).slice(0, 4) } : { ...i, suggest: undefined })
}

let kept: { ahead: string; key: string; at: number; view: StoreView } | undefined
/** What the store shows now. Kept a few seconds, so a busy evening does not rebuild it for every visitor. */
export async function storeView(preview = false): Promise<StoreView | null> {
  const state = await readState(), key = [state.published, state.revision, preview].join()
  if (!preview && kept && kept.ahead === [cardsReady(), pixReady()].join() && kept.key === key && Date.now() - kept.at < 3_000) return kept.view
  const source = preview ? { version: state.published ?? 0, config: await draftOf(state) } : await publishedConfig(state)
  if (!source) return null
  const { config, version } = source, now = Date.now(), day = dayOf(now), menu = await stockMenu(), plan = await deliveryPlan(), methods = await offered(), ranks = await rankings()
  const items = storeItems(menu.items, config), visible = new Set(items.filter(i => !i.inside).map(i => i.id)), busy = await busyNow(db, config, now)
  const prep = await preparation(db, config, state, [], menu.items, [...await activeStations(db as unknown as Tx)])
  const areas = plan.areas.filter(a => a.active && !config.areas[a.id]?.off), flat = !plan.areas.some(a => a.active) && !config.areas.default?.off
  const fees = areas.length ? areas.map(a => a.feeCents ?? plan.feeCents) : flat ? [plan.feeCents] : [], travel = areas.length ? areas.map(a => a.minutes ?? plan.minutes) : flat ? [plan.minutes] : []
  const range = (list: number[], more = 0): [number, number] | null => list.length ? [Math.min(...list) + more, Math.max(...list) + more] : null
  const view: StoreView = { version, menuVersion: menu.version, ...(preview ? { preview: true } : {}),
    name: config.name, description: config.description, legalName: config.legalName, document: config.document, phone: config.phone, whatsapp: config.whatsapp, email: config.email, address: config.address, instagram: config.instagram, facebook: config.facebook,
    color: config.color, logo: config.logo, cover: config.cover, announcement: config.announcement && inDates(config.announcement, day) ? config.announcement.text : "", banners: config.banners.filter(b => inDates(b, day)),
    texts: config.texts, faq: config.faq, accepting: state.accepting,
    kinds: Object.fromEntries(orderKinds.filter(k => config.kinds[k] && (k !== "delivery" || areas.length || flat)).map(k => [k, kindState(config, state, k, now, busy)])),
    hours: { delivery: hoursOf(config, "delivery", todayOf(state)), pickup: hoursOf(config, "pickup", todayOf(state)) },
    estimate: { pickup: prep, delivery: range(travel, prep + state.extraTravel) }, schedule: config.schedule.on, minimumCents: config.minimumCents, feeCents: range(fees),
    methods: Object.fromEntries(orderKinds.filter(k => config.kinds[k]).map(k => [k, methodsFor(config, k, methods)])),
    offers: await announced(day), categories: shelves(config, items), popular: ranks.popular.filter(id => visible.has(id)),
    items: withSuggestions(config, items, ranks),
    feedback: config.feedback, accounts: true, emailCodes: await mailReady(), at: new Date(now).toISOString() }
  if (!preview) kept = { ahead: [cardsReady(), pixReady()].join(), key, at: Date.now(), view }
  return view
}

export function methodsFor(config: StoreConfig, kind: OrderKind, methods: Awaited<ReturnType<typeof offered>>): StoreMethod[] {
  const place = { delivery: "delivery", pickup: "pickup", table: "dineIn" } as const
  const now = kind !== "table" && config.pix.on && !pixProblem(config.pix, methods) ? methods.filter(m => m.id === config.pix.method && m[place[kind]]).map(m => ({ id: m.id, name: "Pix agora", cash: false, prepay: true, ...(pixReady() ? { first: true } : {}) })) : []
  // Without a provider there is no page to type a card on, and nothing else to fall back to.
  const card = kind !== "table" && config.card.on && cardsReady() && !cardProblem(config.card, methods) ? methods.filter(m => m.id === config.card.method && m[place[kind]]).map(m => ({ id: m.id, name: "Cartão agora", cash: false, prepay: true, first: true, card: true })) : []
  return [...now, ...card, ...methods.filter(m => config.payments[kind].includes(m.id) && m[place[kind]]).map(m => ({ id: m.id, name: m.name, cash: m.category === "cash" }))]
}
