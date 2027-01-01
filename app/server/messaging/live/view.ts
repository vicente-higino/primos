import type { Prisma } from "../../../generated/prisma/client.ts"
import { phoneKey, type Address } from "../../../src/customers.ts"
import type { ChatProfile } from "../../../src/whatsapp/model.ts"
import { chatPlaces } from "../../../src/whatsapp/places.ts"
import { listed } from "../../customers.ts"
import { addressParts } from "../../entrances.ts"
import { recentOrdersFor } from "../../orders.ts"
import { settingField } from "../../../src/settings.ts"
import { lineText, outboundOf, whatsappWarnings, type AgentHours, type ChatFilter, type ChatView, type OrderDraft, type OrderMethod, type Reading, type Entry, type Mode, type WhatsappHealth, type WhatsappSummary, type WhatsappView } from "../../../src/whatsapp/model.ts"
import { db } from "../../db.ts"
import { settingValues } from "../../settings.ts"
import { localMonth } from "../ai/provider.ts"
import { chatAlerts } from "./alerts.ts"
import { drawerOpen, serviceHours } from "./agent.ts"
import { cartOf, type LiveCart, type LiveLine } from "./cart.ts"
import { cartRevision, ordersOf } from "./storeSession.ts"
import { brief } from "./second.ts"
import { sellable } from "./model.ts"
import { stockMenu } from "../../stock.ts"
import { webhookStatus } from "./connect.ts"
import { liveProblem } from "./config.ts"
import { payingOf, payOptions } from "./payments.ts"
import type { Choice } from "./words.ts"
import { eligible, mayRewrite, unreadSince, windowMs } from "./inbox.ts"
import { alertCounts, chatCounts, chatPage, chatRow, recent, searchChats, upNext, type Cursor } from "./list.ts"
import { whatsappTunnelStatus } from "./tunnel.ts"

const iso = (at: Date | null) => at?.toISOString() ?? null
const attention = ["uncertain", "failed"]

/** The tunnel first: without it, nothing about the webhook can be told. */
async function link() {
  const { phase, problem } = whatsappTunnelStatus()
  if (phase !== "ready" || problem) return { phase, problem }
  const hook = await webhookStatus()
  return hook.phase === "failed" ? { phase: hook.phase, problem: hook.problem } : { phase, problem }
}

export async function health(demo: boolean): Promise<WhatsappHealth> {
  const values = await settingValues(), state = await db.waState.findUniqueOrThrow({ where: { id: 1 } }), mode = (values.WA_LIVE_MODE || "off") as Mode
  const limit = (name: "WA_LIVE_BUDGET_USD" | "WA_LIVE_DAILY_SENDS") => Number((values[name] ?? settingField(name).initial ?? "0").replace(",", ".")) || 0
  return { mode: demo ? "off" : mode, demo, everyone: values.WA_LIVE_PHONES === "todos", problem: mode === "off" ? null : liveProblem(values),
    stopped: state.stopped ? { by: state.stoppedBy, at: iso(state.stoppedAt)! } : null,
    link: await link(), heardAt: iso(state.heardAt), sendProblem: state.sendProblem, aiProblem: state.aiProblem, account: state.account, quality: state.quality,
    spentMicroUsd: (await db.waUsage.aggregate({ where: { month: localMonth(new Date()) }, _sum: { microUsd: true } }))._sum.microUsd ?? 0, budgetMicroUsd: Math.round(limit("WA_LIVE_BUDGET_USD") * 1_000_000),
    sends: await db.waOutbound.count({ where: { firstTryAt: { gt: recent() } } }), sendLimit: limit("WA_LIVE_DAILY_SENDS") }
}

/** `after`: where the page before it ended. `find`: a search, which looks at every conversation. */
export async function inbox(demo: boolean, { actor, assign, mayMatch, filter = "all", find, after }: { actor: string; assign: boolean; mayMatch: boolean; filter?: ChatFilter; find?: string; after?: Cursor }): Promise<WhatsappView> {
  const agents = assign ? (await db.staff.findMany({ where: eligible, select: { login: true }, orderBy: { login: "asc" } })).map(s => s.login) : []
  return { health: await health(demo), ...await (find ? searchChats(find, mayMatch, after) : chatPage(filter, actor, mayMatch, after)), counts: await chatCounts(actor), upNext: await upNext(actor, mayMatch), agents }
}

/** What came back from the store and nobody has used yet. It ends with an order, or with the day. */
async function returnedOf(chatId: number, state: string, cart: LiveCart): Promise<ChatView["returned"]> {
  if (state === "agent") return null
  const session = await db.waStoreSession.findFirst({ where: { chatId, state: "returned", finishedAt: { gt: recent() } }, orderBy: { finishedAt: "desc" }, select: { returned: true, finishedAt: true } }), lines = session?.returned as unknown as LiveLine[] | undefined
  if (!lines || cartRevision(lines) === cartRevision(cart.lines) || await db.order.count({ where: { ...ordersOf(chatId), createdAt: { gt: session!.finishedAt! } } })) return null
  return { at: session!.finishedAt!.toISOString(), lines, text: lines.map(l => lineText(l, l.notes)) }
}
const page = 60
function draftOf(cart: LiveCart): OrderDraft {
  const { address, tender } = cart
  return { lines: cart.lines, type: cart.type ?? null, address: address ? { street: address.street, number: address.number, complement: address.complement, district: address.district, reference: address.reference, city: address.city } : null, point: cart.point ?? null,
    area: cart.area ?? null, method: cart.method ?? null, tender: typeof tender === "number" ? (tender / 100).toFixed(2).replace(".", ",") : "", name: cart.name ?? "" }
}
/** What whoever supervises needs to know of the draft besides the draft: what the last message changed, what is still missing and what is in doubt. */
async function readingOf(cart: LiveCart): Promise<Reading> {
  const name = async (lines: LiveCart["lines"]) => { const products = sellable((await db.$transaction(tx => stockMenu(tx))).items); return lines.map(l => brief(l, products)) }
  const now = cart.was || cart.pair ? await name(cart.lines) : [], was = cart.was ? await name(cart.was) : [], left = [...was], added = now.filter(line => { const at = left.indexOf(line); if (at >= 0) left.splice(at, 1); return at < 0 })
  const check = cart.review?.checks[0]
  return { added: cart.was ? added : [], gone: left,
    missing: cart.lines.length ? [...(!cart.type ? ["entrega ou retirada"] : cart.type === "Delivery" && !(cart.address?.street && cart.address.number) ? ["endereço"] : []), ...(!cart.method ? ["pagamento"] : [])] : [],
    doubt: check ? check.name + ": " + ("label" in check ? check.label.toLowerCase() : check.kind === "flavour" ? "sabor" : "quantidade") : cart.pick ? "Em qual item: " + cart.pick.titles.filter(t => t !== "Todos").join(" ou ") : cart.before ? "“" + cart.before.replace(/\s+/g, " ").slice(0, 120) + "”" : null,
    pair: cart.pair && !cart.pair.guess ? [now, await name(cart.pair.lines)] : null, alone: !!cart.alone }
}
async function methodsOf(): Promise<OrderMethod[]> {
  const found = new Map<string, OrderMethod>()
  for (const type of ["Delivery", "Pickup"] as const) for (const m of await db.$transaction(tx => payOptions(tx, type))) {
    const known = found.get(m.id) ?? { id: m.id, name: m.name, cash: m.category === "cash", ahead: !!m.ahead, types: [] }
    known.types.push(type); found.set(m.id, known)
  }
  return [...found.values()]
}
export async function conversation(id: number, mayMatch: boolean, before?: Date): Promise<ChatView | null> {
  const chat = await db.waChat.findUnique({ where: { id }, select: { mutedAt: true, inboundAt: true, cart: true } }), summary = await chatRow(id, mayMatch)
  if (!chat || !summary) return null
  const { cart } = chat, until = +(chat.inboundAt ?? 0) + windowMs, where = { chatId: id, ...(before ? { createdAt: { lt: before } } : {}) }
  const said = await db.waMessage.findMany({ where, orderBy: { createdAt: "desc" }, take: page + 1 })
  const sent = await db.waOutbound.findMany({ where, orderBy: { createdAt: "desc" }, take: page + 1 })
  const held = sent.find(m => m.state === "approval"), late = !!held && await unreadSince(db, id, held.createdAt)
  const entries: Entry[] = [
    ...said.map(m => ({ id: "m" + m.id, at: m.createdAt.toISOString(), body: m.body, from: m.origin === "phone" ? "phone" as const : "customer" as const, ...(m.latitude !== null && m.longitude !== null ? { location: { lat: m.latitude, lng: m.longitude } } : {}) })),
    ...sent.map(m => ({ id: "s" + m.id, at: m.createdAt.toISOString(), body: m.body, from: m.kind === "staff" ? "staff" as const : "agent" as const, outboundId: m.id, state: outboundOf(m.state), problem: m.problem, actor: m.actor, canResolve: attention.includes(m.state) && m.due === null, ...(m.state === "approval" && mayRewrite(m) ? { mayEdit: true } : {}), ...(m.state === "approval" && late ? { late: true } : {}), ...(m.choices ? { buttons: (m.choices as Choice[]).map(c => c.title) } : {}) })),
  ].sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id))
  const quote = await db.waQuote.findFirst({ where: { chatId: id, state: "open", expiresAt: { gt: new Date() } } })
  const order = await db.order.findFirst({ where: ordersOf(id), orderBy: { createdAt: "desc" }, select: { id: true, number: true } })
  const paying = await payingOf(id), online = await db.onlineOrder.findFirst({ where: { storeSession: { chatId: id }, state: { in: ["paying", "submitted"] } }, orderBy: { createdAt: "desc" }, select: { code: true, state: true, totalCents: true } })
  return { ...summary, alerts: chat.mutedAt ? [] : await chatAlerts(id, summary.reason), draft: draftOf(cartOf({ cart })), methods: await methodsOf(), openUntil: !chat.mutedAt && until > Date.now() ? new Date(until).toISOString() : null,
    reading: await readingOf(cartOf({ cart })), returned: await returnedOf(id, summary.state, cartOf({ cart })),
    cart: ((cart as LiveCart | null)?.lines ?? []).map(l => lineText(l, l.notes)),
    online: online && { code: online.code, paying: online.state === "paying", cents: online.totalCents },
    paying: paying?.payBy ? { cents: paying.totalCents, until: paying.payBy.toISOString() } : null,
    quote: quote && { text: quote.summary, expiresAt: quote.expiresAt.toISOString(), totalCents: quote.totalCents }, order, entries: entries.slice(-page), more: entries.length > page,
    audit: (await db.waAudit.findMany({ where: { chatId: id }, orderBy: { id: "desc" }, take: 30 })).map(a => ({ id: a.id, actor: a.actor, action: a.action, at: a.createdAt.toISOString() })) }
}

/** Match the same numbers as the counter. A shared number never joins separate people's histories. */
export async function chatProfile(id: number, offset: number, mayMatch: boolean, amounts: boolean): Promise<ChatProfile | null> {
  const chat = await db.waChat.findUnique({ where: { id }, select: { phone: true, name: true, mutedAt: true } })
  if (!chat || chat.mutedAt) return null
  const phone = phoneKey(chat.phone)
  const matches = mayMatch && /^\d{10,11}$/.test(phone) ? await db.customer.findMany({
    where: { ...listed, status: { not: "archived" }, OR: [{ phone }, { phones: { some: { phone } } }] },
    select: { id: true, name: true, registeredAt: true, shared: true, addresses: true }, take: 2,
  }) : []
  const shared = matches.length > 1 || !!matches[0]?.shared
  const profile = shared ? undefined : matches[0]
  const where: Prisma.OrderWhereInput = { OR: [
    ...ordersOf(id).OR,
    ...(profile ? [{ profile: { OR: [{ id: profile.id }, { mergedIntoId: profile.id }] } }] : []),
  ] }
  const completed: Prisma.OrderWhereInput = { ...where, status: "completed", canceledAt: null }
  const [orders, stats, last, sent] = await Promise.all([
    recentOrdersFor(where, offset, 11),
    db.order.aggregate({ where: completed, _count: true, _sum: { total: true } }),
    db.order.findFirst({ where: { ...completed, delivery: { isNot: null } }, orderBy: { createdAt: "desc" },
      select: { createdAt: true, delivery: { select: { address: true } } } }),
    db.order.findMany({ where: { ...where, canceledAt: null, delivery: { isNot: null } }, orderBy: { createdAt: "desc" }, take: 60,
      select: { createdAt: true, delivery: { select: { address: true, reference: true, addressParts: true, latitude: true, longitude: true, areaId: true } } } }),
  ])
  return { name: profile?.name || chat.name, since: iso(profile?.registeredAt ?? null), shared,
    lastDelivery: last?.delivery ? { address: last.delivery.address, at: last.createdAt.toISOString() } : null,
    places: chatPlaces(sent.flatMap(({ delivery, createdAt }) => delivery ? [{ at: createdAt.toISOString(), delivery: { ...delivery, draft: addressParts.safeParse(delivery.addressParts).data } }] : []),
      ((profile?.addresses ?? []) as Address[]).filter(a => !a.archived)),
    completed: stats._count, total: amounts ? stats._sum.total?.toNumber() ?? 0 : null, orders: orders.slice(0, 10), more: orders.length > 10 }
}

/** Whoever opens the drawer sees this too, without seeing any conversation. */
export async function agentHours(values?: Awaited<ReturnType<typeof settingValues>>): Promise<AgentHours | undefined> {
  if (((values ?? await settingValues()).WA_LIVE_MODE || "off") === "off" || (await db.waState.findUniqueOrThrow({ where: { id: 1 } })).stopped) return
  const { hours, open, change } = await serviceHours(db, Date.now())
  return { drawer: await drawerOpen(db), hours, open, change: change === null ? null : new Date(change).toISOString() }
}

/** Read with every refresh of the queue, so it is a few counts and nothing about anybody. */
export async function whatsappSummary(): Promise<WhatsappSummary> {
  const mode = (await settingValues()).WA_LIVE_MODE ?? "off", chats = await db.waChat.count()
  if (mode === "off") return { on: chats > 0, needs: 0, waiting: 0, approvals: 0, problems: 0, alert: "" }
  const h = await health(false)
  return { on: true, ...await alertCounts(), alert: h.stopped ? "Atendente parado por " + h.stopped.by : whatsappWarnings(h)[0] ?? "" }
}
