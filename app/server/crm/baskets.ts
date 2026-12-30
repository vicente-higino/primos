import { Prisma } from "../../generated/prisma/client.ts"
import type { MenuItem } from "../../src/catalog.ts"
import { awayShare, comboIdeas, extraRules, findPairs, isCategory, missedOnce, offers, pairRules, quietDays, type Basket, type CategoryExtras, type ExtraUse, type Opportunities, type Pair } from "../../src/crm/baskets.ts"
import { startingPrice } from "../../src/channelPrices.ts"
import type { Preference } from "../../src/crm/model.ts"
import { noSuggestions, type Avoid, type SuggestionRules } from "../../src/crm/suggest.ts"
import { optionMargins } from "../../src/financial/profitability.ts"
import type { Access } from "../../src/permissions.ts"
import type { Choices } from "../../src/recipes.ts"
import { normalize } from "../../src/search.ts"
import { estimateCost, standardChoices } from "../../src/stock.ts"
import { db } from "../db.ts"
import { costItems } from "../financial/prices.ts"
import { currentMenu } from "../menu.ts"
import { config, inSnapshot, plusDays, rootOf, today, type Tx } from "./common.ts"

type Taken = { product: string; choices: Choices | null; lines: number }
type Read = { from: string; to: string; baskets: Basket[]; taken: Taken[]; days: { weekday: number; orders: number }[] }
/** Finished orders that were paid, identified or not. Cancellations, whole refunds and whole gifts are no demand. No customer is read. */
const read = () => inSnapshot(async (tx): Promise<Read> => {
  const to = today(), from = plusDays(to, 1 - pairRules.days)
  const sold = Prisma.sql`sold AS (SELECT o.id, o.source::text AS source, o."orderType" AS type, (o."createdAt" AT TIME ZONE 'America/Sao_Paulo')::date AS day FROM "Order" o
    LEFT JOIN (SELECT p."orderId", sum(p.amount - coalesce(r.refund, 0)) AS net FROM "Payment" p LEFT JOIN (SELECT "paymentId", sum(refund) AS refund FROM "OrderCorrection" WHERE "paymentId" IS NOT NULL GROUP BY 1) r ON r."paymentId" = p.id
      WHERE p."reversedAt" IS NULL AND p."orderId" IS NOT NULL GROUP BY 1) m ON m."orderId" = o.id
    WHERE o.status = 'completed' AND o."canceledAt" IS NULL AND (m.net > 0 OR o."onlinePaid") AND o."createdAt" >= ${from}::date::timestamp AT TIME ZONE 'America/Sao_Paulo')`
  // A line that a promotion or a reward gave away whole says nothing about what people choose to buy.
  const rows = await tx.$queryRaw<(Omit<Basket, "covered"> & { gifts: string[] | null })[]>`WITH ${sold}, gifts AS (SELECT l->>'id' AS id FROM sold JOIN "OrderPricing" x ON x."orderId" = sold.id CROSS JOIN LATERAL jsonb_array_elements(x.data->'priced'->'lines') l WHERE (l->>'gross')::int > 0 AND (l->>'discount')::int >= (l->>'gross')::int),
      each AS (SELECT s.id, s.source, s.type, array_agg(DISTINCT l."productId") FILTER (WHERE g.id IS NULL) AS products, array_agg(DISTINCT l."productId") FILTER (WHERE g.id IS NOT NULL) AS gifts FROM sold s JOIN "OrderLine" l ON l."orderId" = s.id LEFT JOIN gifts g ON g.id = l.id WHERE l."productId" IS NOT NULL GROUP BY 1, 2, 3)
    SELECT products, gifts, source, type, count(*)::int AS orders FROM each WHERE products IS NOT NULL GROUP BY 1, 2, 3, 4`
  const taken = await tx.$queryRaw<Taken[]>`WITH ${sold} SELECT l."productId" AS product, l.choices, count(*)::int AS lines FROM sold s JOIN "OrderLine" l ON l."orderId" = s.id WHERE l."productId" IS NOT NULL GROUP BY 1, 2`
  const days = await tx.$queryRaw<Read["days"]>`WITH ${sold} SELECT extract(isodow FROM day)::int AS weekday, count(*)::int AS orders FROM sold WHERE day < ${to}::date GROUP BY day, 1`
  const components = new Map((await currentMenu(tx)).items.flatMap(i => i.components?.length ? [[i.id, i.components.map(c => c.productId)] as const] : []))
  return { from, to, taken, days, baskets: rows.map(({ gifts, ...b }) => ({ ...b, covered: [...gifts ?? [], ...b.products.flatMap(id => components.get(id) ?? [])] })) }
})

type Kept = { at: number; day: string; version: number; read: Read; pairs: Pair[]; /** Those of them to offer. */ worth: Pair[] }
const keepFor = 60 * 60_000
let kept: Promise<Kept> | undefined
/** Counted at most once an hour, or again when the menu changes. Several screens asking together wait for the same reading. */
async function latest(): Promise<Kept> {
  const { version, items } = await currentMenu(), seen = kept, old = await seen?.catch(() => undefined)
  if (old && old.version === version && old.day === today() && Date.now() - old.at < keepFor) return old
  if (kept && kept !== seen) return kept
  const fresh = (async () => { const found = await read(); const pairs = findPairs(found.baskets, items); return { at: Date.now(), day: today(), version, read: found, pairs, worth: offers(pairs, items.map(i => ({ ...i, price: startingPrice(i) }))) } })()
  kept = fresh
  fresh.catch(() => { if (kept === fresh) kept = undefined })
  return fresh
}
export const forgetBaskets = () => { kept = undefined }

/** Today's normal price and cost of one usual unit, in centavos. `away` is the share that leaves with packaging. */
function unitOf(item: MenuItem, items: MenuItem[], stock: Parameters<typeof estimateCost>[2], away: number) {
  try {
    const choices = standardChoices(item, items), here = estimateCost(item, items, stock, choices, false), packed = estimateCost(item, items, stock, choices)
    const missing = here.missing.length > 0 || (away > 0 && packed.missing.length > 0)
    return { price: Math.round(here.price * 100), cost: missing ? null : Math.round((here.cost + (packed.cost - here.cost) * away) * 100) }
  } catch { return null }
}

/** How many the screen lists, and so how many Gestão counts. */
const listed = { pairs: 12, combos: 8 }
/** One idea for each product and category, the most likely one, where at least ten orders lacked it. */
function distinct(pairs: Pair[], items: MenuItem[]) {
  const seen = new Set<string>(), category = new Map(items.map(i => [i.id, i.category]))
  return pairs.filter(p => { const key = p.from + "|" + category.get(p.to); if (isCategory(p.from) || p.missing < 10 || seen.has(key)) return false; seen.add(key); return true })
}
export async function opportunities(access: Access): Promise<Opportunities> {
  const { read: { baskets, from, to, taken, days }, pairs, worth: good } = await latest(), { items } = await currentMenu(), { stock } = await costItems(db as unknown as Tx), sees = access["finance.costs"]
  const byId = new Map(items.map(i => [i.id, i])), named = (p: Pair) => ({ ...p, fromName: byId.get(p.from)!.name, toName: byId.get(p.to)!.name })
  const products = pairs.filter(p => !isCategory(p.from)), hide = <T extends { cost: number | null }>(row: T): T => sees ? row : { ...row, cost: null }
  const worth = distinct(good, items).flatMap(p => {
    const category = byId.get(p.to)!.category, unit = unitOf(byId.get(p.to)!, items, stock, awayShare(baskets, b => b.products.includes(p.from) && !b.products.includes(p.to)))
    return unit && unit.price > 0 ? [{ ...named(p), category, ...unit }] : []
  }).sort((a, b) => b.missing * b.confidence * b.price - a.missing * a.confidence * a.price).slice(0, listed.pairs)
  const once = missedOnce(baskets, worth, items)
  const combos = comboIdeas(baskets, pairs, items).slice(0, listed.combos).flatMap(idea => {
    const away = awayShare(baskets, b => idea.products.every(id => b.products.includes(id))), parts = idea.products.map(id => ({ id, unit: unitOf(byId.get(id)!, items, stock, away) })).sort((a, b) => (b.unit?.price ?? 0) - (a.unit?.price ?? 0)), units = parts.map(p => p.unit)
    if (units.some(u => !u)) return []
    return [hide({ ...idea, products: parts.map(p => p.id), names: parts.map(({ id }) => byId.get(id)!.name), separate: units.reduce((sum, u) => sum + u!.price, 0), cost: units.some(u => u!.cost === null) ? null : units.reduce((sum, u) => sum + u!.cost!, 0) })]
  })

  // Only what the customer may leave out: a required choice is not an extra sale.
  const extras: ExtraUse[] = [], byCategory = new Map<string, { lines: number; taken: number }>()
  for (const item of items) {
    const optional = item.groups.filter(g => g.min === 0 && !g.halves)
    if (item.availability !== "active" || (!item.extras.length && !optional.length)) continue
    const mine = taken.filter(t => t.product === item.id), lines = mine.reduce((sum, t) => sum + t.lines, 0), chose = (choices: Choices | null, key: string, label?: string) => !!choices && (label === undefined ? key in choices : choices[key] === label)
    const any = (choices: Choices | null) => item.extras.some(e => chose(choices, "+" + e.label)) || optional.some(g => g.options.some(o => chose(choices, "#" + o.id) || chose(choices, g.label, o.label)))
    const sum = byCategory.get(item.category) ?? { lines: 0, taken: 0 }
    byCategory.set(item.category, { lines: sum.lines + lines, taken: sum.taken + mine.filter(t => any(t.choices)).reduce((n, t) => n + t.lines, 0) })
    if (lines < extraRules.lines) continue
    const margins = sees ? optionMargins(item, items, stock) : []
    for (const { extra, key, label } of [...item.extras.map(extra => ({ extra, key: "+" + extra.label, label: undefined })), ...optional.flatMap(g => g.options.map(o => (g.max ?? 1) > 1 ? { extra: o, key: "#" + o.id, label: undefined } : { extra: o, key: g.label, label: o.label }))]) {
      const count = mine.filter(t => chose(t.choices, key, label)).reduce((n, t) => n + t.lines, 0), margin = margins.find(m => m.key === (label === undefined ? key : key + "=" + label))
      if (extra.price > 0 && count >= extraRules.taken && count / lines >= extraRules.share) extras.push({ product: item.id, name: item.name, extra: extra.label, lines, taken: count, price: Math.round(extra.price * 100), contribution: margin && !margin.missing.length ? Math.round(margin.contribution) : null })
    }
  }
  const enough = [...byCategory].filter(([, c]) => c.lines >= extraRules.lines), all = enough.reduce((sum, [, c]) => ({ lines: sum.lines + c.lines, taken: sum.taken + c.taken }), { lines: 0, taken: 0 })
  const categories: CategoryExtras[] = enough.map(([category, c]) => ({ category, ...c, low: enough.length > 1 && c.taken / c.lines < all.taken / all.lines / 2 })).sort((a, b) => a.taken / a.lines - b.taken / b.lines || a.category.localeCompare(b.category, "pt-BR"))
  return { from, to, orders: baskets.reduce((sum, b) => sum + b.orders, 0), costs: sees, opportunities: worth.map((o, i) => hide({ ...o, once: once[i] })), pairs: products.slice(0, 30).map(named), combos,
    extras: extras.sort((a, b) => b.taken / b.lines - a.taken / a.lines || b.taken - a.taken).slice(0, 12), categories, weekdays: quietDays(days) }
}
/** How many pairs and combos are worth a look, for Gestão. */
export async function ideas() {
  const { read: { baskets }, pairs, worth } = await latest(), { items } = await currentMenu()
  return { pairs: Math.min(listed.pairs, distinct(worth, items).length), combos: Math.min(listed.combos, comboIdeas(baskets, pairs, items).length) }
}

/** What goes with what, for Novo pedido. Off until a manager turns it on. Ids only: no count, share, cost or customer. */
export async function suggestionRules(): Promise<SuggestionRules> {
  if (!(await config()).suggest) return noSuggestions
  const { worth } = await latest(), rules: SuggestionRules = { on: true, products: {}, categories: {} }
  for (const p of worth) {
    const [list, key] = isCategory(p.from) ? [rules.categories, p.from.slice(9)] : [rules.products, p.from]
    if ((list[key] ??= []).length < 6) list[key].push(p.to)
  }
  return rules
}
/** What the record of an identified customer rules out. An allergy ends every suggestion: a recipe cannot promise to be free of something. */
export async function avoidFor(customerId: number): Promise<Avoid> {
  const id = await rootOf(db, customerId), row = id === null ? null : await db.customer.findUnique({ where: { id }, select: { preferences: true } }), wishes = (row?.preferences ?? []) as Preference[]
  if (wishes.some(w => w.kind === "allergy")) return { all: true, products: [] }
  const without = wishes.flatMap(w => w.kind === "remove" ? normalize(w.text).replace(/^sem /, "").trim() || [] : [])
  if (!without.length) return { all: false, products: [] }
  const { items } = await currentMenu(), names = (item: MenuItem) => [item.name, ...item.parts.map(p => p.name)].map(normalize)
  const has = (item: MenuItem) => names(item).some(name => without.some(word => name.includes(word) || word.includes(name)))
  return { all: false, products: items.filter(i => has(i) || i.components?.some(c => { const part = items.find(x => x.id === c.productId); return part && has(part) })).map(i => i.id) }
}
