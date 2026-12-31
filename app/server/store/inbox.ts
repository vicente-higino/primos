import type { Prisma, StoreState } from "../../generated/prisma/client.ts"
import type { MenuItem } from "../../src/catalog.ts"
import type { OnlineInbox, OnlineRow, OnlineSummary, StoreAdmin } from "../../src/store/admin.ts"
import { hoursOf, orderKinds, type StoreConfig } from "../../src/store/config.ts"
import type { StoreNow } from "../../src/store/status.ts"
import { neverPaid } from "./reports.ts"
import { deliveryPlan } from "../areas.ts"
import { listed } from "../customers.ts"
import { db } from "../db.ts"
import { currentMenu } from "../menu.ts"
import { stockMenu, unavailableIngredients } from "../stock.ts"
import { busyNow } from "./capacity.ts"
import { cardsReady, pixReady } from "./ahead.ts"
import { drawable } from "./catalog.ts"
import { pixReturnCount, pixReturns } from "./charges.ts"
import { storeDoor } from "./door.ts"
import { storeTunnelStatus } from "./tunnel.ts"
import { detailsOf, shortages } from "./orders.ts"
import { draftOf, offered, openProblems, presentSwitches, publishedConfig, readState, todayOf } from "./state.ts"
import { openCalls } from "./tables.ts"
import { choicesText } from "./track.ts"

const ran = (list: ReturnType<typeof shortages>) => ({ short: list.map(x => x.text), without: list.length > 0 && list.every(x => x.without) })
const include = { charges: { where: { state: "confirmed" as const, problem: null }, select: { refunds: { select: { state: true } } } }, events: { orderBy: { id: "asc" as const } }, account: { select: { customerId: true } }, order: { select: { id: true, number: true, status: true, canceledAt: true, heldUntil: true, awaitingPix: true, revision: true } } } satisfies Prisma.OnlineOrderInclude

async function storeNow(config: StoreConfig, state: StoreState, now: number): Promise<StoreNow> {
  return { hours: Object.fromEntries(orderKinds.filter(k => config.kinds[k]).map(k => [k, hoursOf(config, k, todayOf(state))])), cutoffMinutes: config.cutoffMinutes, scheduled: config.schedule.on, busy: await busyNow(db, config, now) }
}
/** Requests waiting, whatever needs someone, and what was answered in the last day or is still booked. */
export async function inbox(older = false, refunds = false): Promise<OnlineInbox> {
  const state = await readState(), published = await publishedConfig(state), now = Date.now()
  // What nobody paid never reached the restaurant.
  const unpaid = (await db.$queryRaw<{ id: string }[]>`SELECT o.id FROM "OnlineOrder" o WHERE o."createdAt" >= ${new Date(now - 30 * 86_400_000)} AND ${neverPaid}`).map(r => r.id)
  const rows = await db.onlineOrder.findMany({ orderBy: { createdAt: "desc" }, take: older ? 300 : 120, include,
    where: { totem: false, id: { notIn: unpaid }, state: { not: "paying" }, ...(older ? { createdAt: { gte: new Date(now - 30 * 86_400_000) } } : { OR: [{ state: "submitted" }, { createdAt: { gte: new Date(now - 86_400_000) } }, { cancelAskedAt: { not: null }, order: { canceledAt: null, status: { not: "completed" } } }, { order: { heldUntil: { not: null }, canceledAt: null } }] }) } })
  const waiting = rows.filter(r => r.state === "submitted"), today = waiting.length ? await stockMenu() : null, out = waiting.length ? await unavailableIngredients() : new Set<number>()
  const phones = [...new Set(waiting.map(r => detailsOf(r).phone).filter(Boolean))], people = phones.length ? await db.customer.findMany({ where: { ...listed, phone: { in: phones } }, select: { id: true, name: true, phone: true }, orderBy: { id: "asc" } }) : []
  const names = new Map<number, Map<string, string>>()
  for (const version of new Set(rows.map(r => r.menuVersion))) {
    const menu = await db.menuRevision.findUnique({ where: { version }, select: { items: true } }), map = new Map<string, string>()
    for (const item of (menu?.items ?? []) as unknown as MenuItem[]) { map.set(item.id, item.name); for (const g of item.groups) for (const o of g.options) if (o.id) map.set("#" + o.id, o.label) }
    names.set(version, map)
  }
  return { returns: refunds ? await pixReturns(now) : [], switches: presentSwitches(state), automatic: { store: !!published?.config.acceptance.automatic, whatsapp: !!published?.config.acceptance.fromWhatsApp }, at: new Date(now).toISOString(), store: published && await storeNow(published.config, state, now),
    rows: rows.map((r): OnlineRow => { const details = detailsOf(r), person = people.find(p => p.phone === details.phone); return { id: r.id, code: r.code, state: r.state as OnlineRow["state"], ahead: r.charges.length ? r.charges.some(c => c.refunds.some(x => x.state === "confirmed" || x.state === "manual")) ? "returned" : r.charges.some(c => c.refunds.length) ? "returning" : "paid" : null, details, slot: r.slot?.toISOString() ?? null, promisedAt: r.promisedAt.toISOString(), deadline: r.deadline.toISOString(), createdAt: r.createdAt.toISOString(),
      decidedAt: r.decidedAt?.toISOString() ?? null, decidedBy: r.decidedBy, issue: r.issue, reason: r.reason, message: r.message, note: r.note, cancelAsked: !!r.cancelAskedAt, about: Object.fromEntries(details.lines.map(l => [l.id, choicesText(l.changes, names.get(r.menuVersion)!)])),
      ...ran(r.state === "submitted" && today ? shortages(details.lines, today.items, out, details.kind) : []), known: person ? { id: person.id, name: person.name } : null, linked: !!r.account?.customerId, startedInWhatsApp: r.startedInWhatsApp,
      order: r.order && { id: r.order.id, number: r.order.number, status: r.order.status, canceled: !!r.order.canceledAt, heldUntil: r.order.heldUntil?.toISOString() ?? null, revision: r.order.revision, pix: r.order.awaitingPix && !r.order.canceledAt && r.payBy ? { payBy: r.payBy.toISOString(), saidAt: r.pixSaidAt?.toISOString() ?? null } : null }, events: r.events.map(e => ({ action: e.action, detail: e.detail, actor: e.actor, at: e.createdAt.toISOString() })) } }) }
}
export async function onlineSummary(): Promise<OnlineSummary> {
  const waiting = await db.onlineOrder.aggregate({ where: { totem: false, state: "submitted", deadline: { gt: new Date() } }, _count: true, _min: { deadline: true } })
  const issues = await db.onlineOrder.count({ where: { cancelAskedAt: { not: null }, order: { canceledAt: null, status: { not: "completed" } } } })
  return { on: (await readState()).published !== null, waiting: waiting._count, deadline: waiting._min.deadline?.toISOString() ?? null, issues, calls: await openCalls(), returns: await pixReturnCount() }
}
/** Every ingredient of the recipes on sale, with the options and add-ons, once each. */
function usedIn(items: MenuItem[]) {
  const found = new Map<number, string>()
  for (const i of items) for (const p of [...i.parts, ...[...i.groups.flatMap(g => g.options), ...i.extras].flatMap(o => o.parts)]) if (p.ingredientId) found.set(p.ingredientId, p.name)
  return [...found].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, "pt-BR"))
}
export async function admin(): Promise<StoreAdmin> {
  const state = await readState(), draft = await draftOf(state), { items } = await currentMenu(), plan = await deliveryPlan(), methods = await offered()
  const versions = await db.storeVersion.findMany({ orderBy: { version: "desc" }, take: 30, omit: { config: true } }), sold = items.filter(i => i.availability !== "archived")
  return { draft, draftVersion: state.draftVersion, published: await publishedConfig(state), versions: versions.map(v => ({ version: v.version, note: v.note, actor: v.actor, at: v.createdAt.toISOString() })), switches: presentSwitches(state), due: state.dueAt && { at: state.dueAt.toISOString(), note: state.dueNote, actor: state.dueActor }, dueProblem: state.dueProblem, problems: await openProblems(draft), door: { ...await storeDoor(), tunnel: storeTunnelStatus() }, pixOnline: pixReady(), cardsReady: cardsReady(),
    products: sold.map(item => ({ ...drawable(item), availability: item.availability })), ingredients: usedIn(sold), categories: [...new Set(sold.map(i => i.category))],
    methods: methods.map(({ id, name, category, delivery, pickup, dineIn }) => ({ id, name, category, delivery, pickup, dineIn })), areasPublished: plan.version > 0,
    areas: plan.areas.some(a => a.active) ? plan.areas.filter(a => a.active).map(a => ({ id: a.id, name: a.name, feeCents: a.feeCents ?? plan.feeCents, minutes: a.minutes ?? plan.minutes })) : plan.version ? [{ id: "default", name: "Taxa padrão", feeCents: plan.feeCents, minutes: plan.minutes }] : [] }
}
