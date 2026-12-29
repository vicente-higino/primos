import type { Prisma } from "../../../generated/prisma/client.ts"
import { phoneKey, type Address } from "../../../src/customers.ts"
import type { ChatProfile } from "../../../src/whatsapp/model.ts"
import { chatPlaces } from "../../../src/whatsapp/places.ts"
import { listed } from "../../customers.ts"
import { addressParts } from "../../entrances.ts"
import { recentOrdersFor } from "../../orders.ts"
import { settingField } from "../../../src/settings.ts"
import { lineText, outboundOf, whatsappWarnings, type AgentHours, type ChatRow, type ChatView, type OrderDraft, type OrderMethod, type Entry, type Mode, type WhatsappHealth, type WhatsappSummary, type WhatsappView } from "../../../src/whatsapp/model.ts"
import { db } from "../../db.ts"
import { settingValues } from "../../settings.ts"
import { localMonth } from "../ai/provider.ts"
import { drawerOpen, serviceHours } from "./agent.ts"
import { cartOf, type LiveCart } from "./cart.ts"
import { webhookStatus } from "./connect.ts"
import { liveProblem } from "./config.ts"
import { payingOf, payOptions } from "./payments.ts"
import type { Choice } from "./words.ts"
import { eligible, windowMs } from "./inbox.ts"
import { whatsappTunnelStatus } from "./tunnel.ts"

const iso = (at: Date | null) => at?.toISOString() ?? null
const attention = ["uncertain", "failed"]
const open = { state: { in: attention }, due: null } satisfies Prisma.WaOutboundWhereInput
/** Looked at once a day has passed, a failure is history. */
const recent = () => new Date(Date.now() - 24 * 3_600_000)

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

const shape = { id: true, phone: true, name: true, state: true, reason: true, assignee: true, version: true, withdrawnAt: true, mutedAt: true, inboundAt: true } satisfies Prisma.WaChatSelect
type Row = Prisma.WaChatGetPayload<{ select: typeof shape }>
/** Names in Clientes by phone. A number of more than one person has none. */
async function savedNames(phones: string[]): Promise<Map<string, string>> {
  const keys = [...new Set(phones.map(phoneKey).filter(p => /^\d{10,11}$/.test(p)))], found = new Map<string, string>(), many = new Set<string>()
  if (!keys.length) return found
  const rows = await db.customer.findMany({ where: { ...listed, status: { not: "archived" }, OR: [{ phone: { in: keys } }, { phones: { some: { phone: { in: keys } } } }] }, select: { name: true, phone: true, shared: true, phones: { select: { phone: true } } } })
  for (const row of rows) for (const phone of new Set([row.phone, ...row.phones.map(p => p.phone)])) {
    if (row.shared || found.has(phone)) many.add(phone)
    found.set(phone, row.name)
  }
  for (const phone of many) found.delete(phone)
  return found
}
async function rowsOf(chats: Row[], mayMatch: boolean): Promise<ChatRow[]> {
  const ids = chats.map(c => c.id), names = mayMatch ? await savedNames(chats.filter(c => !c.mutedAt).map(c => c.phone)) : new Map<string, string>()
  const said = await db.waMessage.findMany({ where: { chatId: { in: ids } }, distinct: ["chatId"], orderBy: { id: "desc" }, select: { chatId: true, body: true, origin: true, createdAt: true } })
  const sent = await db.waOutbound.findMany({ where: { chatId: { in: ids }, state: { not: "canceled" } }, distinct: ["chatId"], orderBy: { id: "desc" }, select: { chatId: true, body: true, createdAt: true } })
  const problems = await db.waOutbound.groupBy({ by: ["chatId"], where: { chatId: { in: ids }, createdAt: { gt: recent() }, ...open }, _count: true })
  const approvals = await db.waOutbound.groupBy({ by: ["chatId"], where: { chatId: { in: ids }, state: "approval" }, _count: true })
  const count = (list: { chatId: number; _count: number }[], id: number) => list.find(p => p.chatId === id)?._count ?? 0
  return chats.map(({ withdrawnAt, mutedAt, inboundAt: _, ...chat }) => {
    const theirs = said.find(m => m.chatId === chat.id), ours = sent.find(m => m.chatId === chat.id), mine = !!ours && (!theirs || ours.createdAt > theirs.createdAt), last = mine ? ours : theirs
    return { ...chat, customer: mutedAt ? "" : names.get(phoneKey(chat.phone)) ?? "", withdrawn: !!withdrawnAt, muted: !!mutedAt, last: last ? { text: last.body.slice(0, 140), mine: mine || theirs?.origin === "phone", at: last.createdAt.toISOString() } : null,
      problems: count(problems, chat.id), approvals: count(approvals, chat.id) }
  })
}

export async function inbox(demo: boolean, assign: boolean, mayMatch: boolean): Promise<WhatsappView> {
  const chats = await db.waChat.findMany({ where: { OR: [{ messages: { some: {} } }, { mutedAt: { not: null } }] }, orderBy: [{ inboundAt: { sort: "desc", nulls: "last" } }], take: 150, select: shape })
  const agents = assign ? (await db.staff.findMany({ where: eligible, select: { login: true }, orderBy: { login: "asc" } })).map(s => s.login) : []
  return { health: await health(demo), chats: await rowsOf(chats, mayMatch), agents }
}

const page = 60
function draftOf(cart: LiveCart): OrderDraft {
  const { address, tender } = cart
  return { lines: cart.lines, type: cart.type ?? null, address: address ? { street: address.street, number: address.number, complement: address.complement, district: address.district, reference: address.reference, city: address.city } : null, point: cart.point ?? null,
    area: cart.area ?? null, method: cart.method ?? null, tender: typeof tender === "number" ? (tender / 100).toFixed(2).replace(".", ",") : "", name: cart.name ?? "" }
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
  const chat = await db.waChat.findUnique({ where: { id }, select: { ...shape, cart: true } })
  if (!chat) return null
  const { cart, ...row } = chat, until = +(chat.inboundAt ?? 0) + windowMs, where = { chatId: id, ...(before ? { createdAt: { lt: before } } : {}) }
  const said = await db.waMessage.findMany({ where, orderBy: { createdAt: "desc" }, take: page + 1 })
  const sent = await db.waOutbound.findMany({ where, orderBy: { createdAt: "desc" }, take: page + 1 })
  const entries: Entry[] = [
    ...said.map(m => ({ id: "m" + m.id, at: m.createdAt.toISOString(), body: m.body, from: m.origin === "phone" ? "phone" as const : "customer" as const, ...(m.latitude !== null && m.longitude !== null ? { location: { lat: m.latitude, lng: m.longitude } } : {}) })),
    ...sent.map(m => ({ id: "s" + m.id, at: m.createdAt.toISOString(), body: m.body, from: m.kind === "staff" ? "staff" as const : "agent" as const, outboundId: m.id, state: outboundOf(m.state), problem: m.problem, actor: m.actor, canResolve: attention.includes(m.state) && m.due === null, ...(m.choices ? { buttons: (m.choices as Choice[]).map(c => c.title) } : {}) })),
  ].sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id))
  const quote = await db.waQuote.findFirst({ where: { chatId: id, state: "open", expiresAt: { gt: new Date() } } })
  const order = await db.order.findFirst({ where: { waQuote: { chatId: id } }, orderBy: { createdAt: "desc" }, select: { id: true, number: true } })
  const [summary] = await rowsOf([row], mayMatch), paying = await payingOf(id)
  return { ...summary, draft: draftOf(cartOf({ cart })), methods: await methodsOf(), openUntil: !chat.mutedAt && until > Date.now() ? new Date(until).toISOString() : null,
    cart: ((cart as LiveCart | null)?.lines ?? []).map(l => lineText(l, l.notes)),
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
    { waQuote: { chatId: id } },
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
  if (mode === "off") return { on: chats > 0, waiting: 0, approvals: 0, problems: 0, alert: "" }
  const h = await health(false)
  return { on: true, waiting: await db.waChat.count({ where: { state: "waiting", mutedAt: null, assignee: null, inboundAt: { gt: recent() } } }), approvals: await db.waOutbound.count({ where: { state: "approval", expiresAt: { gt: new Date() } } }),
    problems: await db.waOutbound.count({ where: { createdAt: { gt: recent() }, ...open } }), alert: h.stopped ? "Atendente parado por " + h.stopped.by : whatsappWarnings(h)[0] ?? "" }
}
