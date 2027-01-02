import { Prisma, type WaChat } from "../../../generated/prisma/client.ts"
import { shiftDay } from "../../../src/analysis.ts"
import type { MenuItem } from "../../../src/catalog.ts"
import { componentChoices } from "../../../src/recipes.ts"
import { normalize } from "../../../src/search.ts"
import { agentLine, publicMenu, renamed, type ExampleFile, type Replay } from "../../../src/whatsapp/examples.ts"
import { type CorrectionSource, kindOf, mistakeKinds, noFigures, replyLimits, teamLimits, type MistakeKind, type MoreFigures, type Correction, type DayFigures, type Performance, type Snapshot, type Verdict } from "../../../src/whatsapp/model.ts"
import { fixedIn } from "../../../src/whatsapp/fixed.ts"
import { differences, shownText, summaryOf, type Shown } from "../../../src/whatsapp/corrections.ts"
import { db } from "../../db.ts"
import { currentMenu } from "../../menu.ts"
import { InputError } from "../../http/context.ts"
import { financialDate } from "../../../src/finance.ts"
import type { Tx } from "../../stock.ts"
import { cartOf, type LiveCart, type LiveLine } from "./cart.ts"
import { conflict, corrected, left, lockChat, note, reasons } from "./inbox.ts"
import { agentActor } from "./payments.ts"
import { personal, replayNamed, replayOf, snapshot, talkOf, turnsOf, type Known, type Turn, type Written } from "./replay.ts"
import { whole } from "./second.ts"

/** The day of the restaurant, which starts three hours after the one of UTC. */
const range = (day: string) => ({ from: new Date(day + "T03:00:00.000Z"), to: new Date(shiftDay(day, 1) + "T03:00:00.000Z") })
/** Somebody of the team stepped in by themselves, or the customer left. Nobody was handed over. */
const notHanded: string[] = [reasons.takeover, corrected, reasons.withdrawn, "Número fora dos atendidos"]
/** What the team does without touching what the agent understood. */
const harmless = ["Apontou um erro", "Aprovou a resposta", "Conferiu no celular", "Enviou de novo"]

const sent = left.in
/** Figures added on 2026-12-31. Each is counted from what was recorded, and never from what the agent thinks of itself. */
async function moreOf(from: Date, to: Date, seconds: number[]): Promise<MoreFigures> {
  const agent = agentActor.actor
  // From being handed over to the first thing the team did: an answer, also on the phone, or taking, passing on or settling it.
  const waits = await db.$queryRaw<{ chatId: number; action: string; start: Date; end: Date | null }[]>`SELECT a."chatId", a.action, a."createdAt" AS start, n.at AS "end" FROM "WaAudit" a
    LEFT JOIN LATERAL (SELECT min(x.at) AS at FROM (
      SELECT m."createdAt" AS at FROM "WaMessage" m WHERE m."chatId" = a."chatId" AND m.origin = 'phone' AND m."createdAt" > a."createdAt"
      UNION ALL SELECT o."createdAt" FROM "WaOutbound" o WHERE o."chatId" = a."chatId" AND o.kind = 'staff' AND o."createdAt" > a."createdAt"
      UNION ALL SELECT t."createdAt" FROM "WaAudit" t WHERE t."chatId" = a."chatId" AND t.actor NOT IN (${agent}, 'Cliente') AND t."createdAt" > a."createdAt") x) n ON true
    WHERE a.actor = ${agent} AND a.action LIKE 'Pausado · %' AND a."createdAt" >= ${from} AND a."createdAt" < ${to} ORDER BY a.id`
  const teamWaits = [...teamLimits.map(() => 0), 0], counted = new Set<string>()
  let teamSeconds = 0, untouched = 0
  for (const { chatId, action, start, end } of waits) {
    // Another reason while they already waited is the same wait.
    const key = chatId + "." + (end ? +end : "")
    if (notHanded.includes(action.slice(10)) || counted.has(key)) continue
    counted.add(key)
    if (!end) { untouched++; continue }
    const took = (+end - +start) / 1000, at = teamLimits.findIndex(limit => took <= limit * 60)
    teamSeconds += took; teamWaits[at < 0 ? teamLimits.length : at]++
  }
  // Every question but the summary, since the order before or in the three hours before this one.
  const [{ questions }] = await db.$queryRaw<{ questions: number }[]>`SELECT count(*)::int AS questions FROM "Order" o JOIN "WaQuote" q ON q."orderId" = o.id JOIN "WaOutbound" s ON s."chatId" = q."chatId"
    WHERE o."createdAt" >= ${from} AND o."createdAt" < ${to} AND s.kind = 'agent' AND s.state = ANY(${sent}) AND s.body LIKE '%?%' AND s.key NOT LIKE 'primos:quote:%' AND s."createdAt" < o."createdAt" AND s."createdAt" > o."createdAt" - interval '3 hours'
      AND s."createdAt" > COALESCE((SELECT max(b."createdAt") FROM "Order" b JOIN "WaQuote" p ON p."orderId" = b.id WHERE p."chatId" = q."chatId" AND b."createdAt" < o."createdAt"), '-infinity')`
  const [{ repeated }] = await db.$queryRaw<{ repeated: number }[]>`SELECT count(*)::int AS repeated FROM (SELECT body, "createdAt", lag(body) OVER w AS before, lag("createdAt") OVER w AS "beforeAt" FROM "WaOutbound"
      WHERE kind = 'agent' AND state = ANY(${sent}) AND "createdAt" >= ${new Date(+from - 1_800_000)} AND "createdAt" < ${to} WINDOW w AS (PARTITION BY "chatId" ORDER BY id)) s
    WHERE body = before AND body LIKE '%?%' AND "createdAt" - "beforeAt" < interval '30 minutes' AND "createdAt" >= ${from}`
  // Nobody knows why they stopped, so this is never called a lost sale.
  const [{ unconfirmed }] = await db.$queryRaw<{ unconfirmed: number }[]>`SELECT count(DISTINCT q."chatId")::int AS unconfirmed FROM "WaQuote" q WHERE q."createdAt" >= ${from} AND q."createdAt" < ${to} AND q."expiresAt" < now()
    AND NOT EXISTS (SELECT FROM "Order" o JOIN "WaQuote" p ON p."orderId" = o.id WHERE p."chatId" = q."chatId" AND o."createdAt" BETWEEN q."createdAt" AND q."createdAt" + interval '3 hours')
    AND NOT EXISTS (SELECT FROM "WaAudit" a WHERE a."chatId" = q."chatId" AND a."createdAt" BETWEEN q."createdAt" AND q."createdAt" + interval '3 hours' AND (a.actor NOT IN (${agent}, 'Cliente') AND NOT a.action LIKE ANY(${harmless.map(h => h + "%")}) OR a.action LIKE 'Pausado · %'))`
  return { replySeconds: Math.round(seconds.reduce((a, b) => a + b, 0)), teamWaits, teamSeconds: Math.round(teamSeconds), untouched, questions, repeated, unconfirmed,
    unsure: await db.waOutbound.count({ where: { state: { in: ["uncertain", "failed"] }, createdAt: { gte: from, lt: to } } }) }
}

/** What happened on one day, by the time each thing happened. */
async function figuresOf(day: string): Promise<DayFigures> {
  const { from, to } = range(day), agent = agentActor.actor
  const [{ chats }] = await db.$queryRaw<{ chats: number }[]>`SELECT count(DISTINCT "chatId")::int AS chats FROM "WaMessage" WHERE origin = 'customer' AND "createdAt" >= ${from} AND "createdAt" < ${to}`
  const [made] = await db.$queryRaw<{ orders: number; alone: number }[]>`SELECT count(*)::int AS orders, count(*) FILTER (WHERE NOT EXISTS (SELECT FROM "WaAudit" a WHERE a."chatId" = q."chatId"
      AND a."createdAt" BETWEEN o."createdAt" - interval '3 hours' AND o."createdAt" + interval '1 minute' AND a.actor NOT IN (${agent}, 'Cliente') AND NOT a.action LIKE ANY(${harmless.map(h => h + "%")})))::int AS alone
    FROM "Order" o JOIN "WaQuote" q ON q."orderId" = o.id WHERE o."createdAt" >= ${from} AND o."createdAt" < ${to}`
  const canceled = await db.order.count({ where: { waQuote: { isNot: null }, canceledAt: { gte: from, lt: to } } })
  const paused = await db.waAudit.findMany({ where: { actor: agent, action: { startsWith: "Pausado · " }, createdAt: { gte: from, lt: to } }, select: { chatId: true, action: true } })
  const handoffs: Record<string, number> = {}, seen = new Set<string>()
  for (const { chatId, action } of paused) {
    // "Alteração do pedido #1057" and "Pedido recusado: …" are one reason each.
    const reason = action.slice(10).replace(/ #\w+/g, "").replace(/:.*$/s, "").trim(), key = chatId + reason
    if (notHanded.includes(reason) || seen.has(key)) continue
    seen.add(key)
    handoffs[reason] = (handoffs[reason] ?? 0) + 1
  }
  // From the customer's last message to the moment the answer left. What waited for an approval has an actor and does not count.
  const waits = await db.$queryRaw<{ seconds: number }[]>`SELECT EXTRACT(EPOCH FROM s."firstTryAt" - m."createdAt")::float8 AS seconds FROM "WaOutbound" s
    JOIN LATERAL (SELECT "createdAt" FROM "WaMessage" WHERE "chatId" = s."chatId" AND origin = 'customer' AND "createdAt" <= s."createdAt" ORDER BY id DESC LIMIT 1) m ON true
    WHERE s.kind IN ('agent', 'handoff') AND s.actor = '' AND s."firstTryAt" IS NOT NULL AND s."createdAt" >= ${from} AND s."createdAt" < ${to}`
  const replies = [...replyLimits.map(() => 0), 0]
  for (const { seconds } of waits) { const at = replyLimits.findIndex(limit => seconds <= limit); replies[at < 0 ? replyLimits.length : at]++ }
  const spent = await db.waUsage.aggregate({ where: { createdAt: { gte: from, lt: to } }, _count: true, _sum: { microUsd: true } })
  return { chats, orders: made.orders, alone: made.alone, canceled, handoffs, corrected: await db.waCorrection.count({ where: { sent: { not: "marked" }, sentAt: { gte: from, lt: to } } }), more: await moreOf(from, to, waits.map(w => w.seconds)), replies, calls: spent._count, microUsd: spent._sum.microUsd ?? 0 }
}

/**
 * Closes the days that ended, before their conversations are erased. A closed day is never counted again, since from then
 * on there is less to count.
 */
export async function closeDays(now = Date.now()) {
  const today = financialDate(now), last = await db.waDay.findFirst({ orderBy: { day: "desc" } })
  const first = last ? null : await db.waMessage.findFirst({ orderBy: { createdAt: "asc" }, select: { createdAt: true } })
  if (!last && !first) return
  for (let day = last ? shiftDay(last.day, 1) : financialDate(+first!.createdAt); day < today; day = shiftDay(day, 1))
    await db.waDay.createMany({ data: [{ day, figures: await figuresOf(day) }], skipDuplicates: true })
  // A draft nobody sent is no correction, and one of a year ago teaches nothing.
  await db.waCorrection.deleteMany({ where: { OR: [{ sentAt: null, createdAt: { lt: new Date(now - 2 * 86_400_000) } }, { sentAt: { lt: new Date(now - 365 * 86_400_000) } }] } })
}

const reviewFields = { id: true, sentAt: true, sent: true, before: true, after: true, changed: true, verdict: true, kind: true } satisfies Prisma.WaCorrectionSelect
function compared(r: Prisma.WaCorrectionGetPayload<{ select: typeof reviewFields }>, items: MenuItem[]): Omit<Correction, "actor" | "chatId" | "source" | "example"> {
  const [before, after] = [r.before, r.after].map(s => filled(s as Snapshot, items)), changed = itemsOf(before) === itemsOf(after) ? r.changed.filter(c => c !== "items") : r.changed
  const at = r.sentAt!.toISOString(), fixed = r.verdict === "agent" ? fixedIn(r.id, at) : undefined
  return { id: r.id, at, ...(fixed ? { fixed } : {}), sent: r.sent === "kitchen" || r.sent === "marked" ? r.sent : "customer", before: shown(before, items), after: shown(after, items), changed, verdict: (r.verdict || null) as Verdict | null, kind: r.kind in mistakeKinds ? r.kind as MistakeKind : kindOf(before, after, changed) }
}

/** Never open a draft or a case outside the longest report, even by id. */
export async function correction(id: number): Promise<Correction | null> {
  const today = financialDate(Date.now())
  const row = await db.waCorrection.findFirst({ where: { id, sentAt: { gte: range(shiftDay(today, -89)).from, lt: range(today).to } }, select: { ...reviewFields, chatId: true, actor: true, example: true } })
  if (!row) return null
  const { chatId, actor, example } = row, { items } = await currentMenu()
  return { ...compared(row, items), chatId, actor, example, source: chatId === null ? null : (await sourcesOf([id])).get(id) ?? null }
}

export async function performance(days: number, now = Date.now()): Promise<Performance> {
  await closeDays(now)
  const today = financialDate(now), from = shiftDay(today, 1 - days), since = range(from).from
  const saved = await db.waDay.findMany({ where: { day: { gte: from, lt: today } }, orderBy: { day: "asc" } })
  // Count and rank the whole period. Never load a transcript, example or replay to build the list.
  const rows = await db.waCorrection.findMany({ where: { sentAt: { gte: since, lt: range(today).to } }, orderBy: [{ sentAt: "desc" }, { id: "desc" }], select: reviewFields })
  const items = rows.length ? (await currentMenu()).items : []
  return { days: [...saved.map(d => ({ day: d.day, ...noFigures, ...d.figures as Partial<DayFigures> })), { day: today, ...await figuresOf(today) }],
    corrections: rows.map(r => summaryOf(compared(r, items))),
    examples: await db.waCorrection.count({ where: usable }), fresh: (await freshIds()).length }
}
/** A mistake with the conversation somebody read and cleaned. */
const usable = { verdict: "agent", example: { not: "" }, sentAt: { not: null } } satisfies Prisma.WaCorrectionWhereInput
/** Those nobody downloaded since their last review, without the ones this version already fixed. */
const freshIds = async () => (await db.waCorrection.findMany({ where: { ...usable, takenAt: null }, select: { id: true, sentAt: true } })).filter(r => !fixedIn(r.id, r.sentAt!.toISOString())).map(r => r.id)
/** Said by the screen once it has the file, so a download that failed comes again. */
export async function takeExamples(ids: number[], now = Date.now()) {
  await db.waCorrection.updateMany({ where: { ...usable, id: { in: ids } }, data: { takenAt: new Date(now) } })
}

/** With the options that come by themselves written out. The agent leaves them unsaid and the editor of the team does not, and it is the same order. */
function filled(s: Snapshot, items: MenuItem[]): Snapshot {
  return { ...s, lines: s.lines.map(line => {
    const product = items.find(p => p.name === line.name)
    if (!product) return line
    const changes = whole(product, line.changes)
    for (const { productId } of product.components ?? []) {
      const child = items.find(p => p.id === productId)
      if (child) for (const [key, value] of Object.entries(whole(child, componentChoices(changes, productId)))) changes["@" + productId + ":" + key] = value
    }
    return { ...line, changes }
  }) }
}
/** Every choice by its name. An option counted by unit is kept by its id, which says nothing to anybody. */
function partsOf(changes: Record<string, string>, product: MenuItem | undefined, items: MenuItem[]): string[] {
  const own = Object.entries(changes).filter(([k]) => !k.startsWith("@")), times = (n: string) => n === "1" ? "" : n + "× "
  const parts = own.map(([k, v]) => k.startsWith("-") ? "sem " + k.slice(1).toLowerCase() : k.startsWith("+") ? "+ " + times(v) + k.slice(1)
    : k.startsWith("#") ? times(v) + (product?.groups.flatMap(g => g.options).find(o => o.id === k.slice(1))?.label ?? "opção fora do cardápio") : v)
  return [...new Set(parts), ...(product?.components ?? []).flatMap(({ productId }) => { const child = items.find(p => p.id === productId); return partsOf(componentChoices(changes, productId), child, items).map(p => (child?.name ?? "Item") + ": " + p) })]
}
/** The lines of a draft as the team reads them, with every choice by its name. */
export async function lineTexts(lines: LiveLine[]): Promise<string[]> {
  if (!lines.length) return []
  const { items } = await currentMenu()
  return lines.map(l => shownText({ name: l.name, quantity: l.quantity, parts: [...partsOf(l.changes, items.find(p => p.id === l.productId), items), ...(l.notes ? [l.notes] : [])] }))
}
const shown = (s: Snapshot, items: MenuItem[]): Shown => ({ ...s, lines: s.lines.map(({ name, quantity, changes }) => ({ name, quantity, parts: partsOf(changes, items.find(p => p.name === name), items) })) })
const sorted = (changes: Record<string, string>) => JSON.stringify(Object.entries(changes).sort(([a], [b]) => a.localeCompare(b)))
/** The same items in another order, or split in two lines, are the same. */
function itemsOf({ lines }: Snapshot) {
  const units = new Map<string, number>()
  for (const l of lines) { const key = l.name + sorted(l.changes); units.set(key, (units.get(key) ?? 0) + l.quantity) }
  return JSON.stringify([...units].sort(([a], [b]) => a.localeCompare(b)))
}
const alike = (a: Snapshot, b: Snapshot) => itemsOf(a) === itemsOf(b) && a.type === b.type && a.method === b.method
const place = ({ address, area }: LiveCart) => JSON.stringify([address?.street ?? "", address?.number ?? "", address?.complement ?? "", address?.district ?? "", address?.reference ?? "", area ?? ""].map(normalize))
const byHand = ["address", "name", "notes"]
const json = (value: object) => value as Prisma.InputJsonValue
const moved = (a: Snapshot, b: Snapshot) => [...(itemsOf(a) !== itemsOf(b) ? ["items"] : []), ...(a.type !== b.type ? ["type"] : []), ...(a.method !== b.method ? ["method"] : [])]
/** What is only said to have changed, never what it was. */
function movedByHand(old: LiveCart, next: LiveCart) {
  const notes = (cart: LiveCart) => cart.lines.map(l => normalize(l.notes ?? "")).filter(Boolean).sort().join("|")
  return [...(next.type === "Delivery" && place(old) !== place(next) ? ["address"] : []), ...((old.name ?? "") !== (next.name ?? "") && next.name ? ["name"] : []), ...(notes(old) !== notes(next) ? ["notes"] : [])]
}

/**
 * What the team changed in what the agent had taken down, in the transaction that changes it. Several drafts of the same
 * order are one correction, against what the agent wrote. An order the team puts together from nothing is none.
 */
export async function noteCorrection(tx: Tx, chat: Pick<WaChat, "id" | "cart">, next: LiveCart, send: "customer" | "kitchen" | "draft", actor: string, now: number) {
  const { items } = await currentMenu(tx), old = cartOf(chat), current = await snapshot(tx, old), after = await snapshot(tx, next), full = (s: unknown) => filled(s as Snapshot, items), pending = await tx.waCorrection.findFirst({ where: { chatId: chat.id, sentAt: null }, orderBy: { id: "desc" } })
  // The agent or the customer moved on since that draft, so this is another correction.
  const same = !!pending && alike(full(pending.after), full(current)), before = same ? pending.before as Snapshot : current, was = full(before), now_ = full(after)
  if (pending && !same) await tx.waCorrection.delete({ where: { id: pending.id } })
  if (!before.lines.length) return
  const changed = [...new Set([...moved(was, now_), ...(same ? pending.changed.filter(c => byHand.includes(c)) : []), ...movedByHand(old, next)])]
  const data = { actor, before: json(before), after: json(after), changed, sent: send === "draft" ? "" : send, sentAt: send === "draft" ? null : new Date(now) }
  // Opened and sent as it was.
  if (!changed.length) { if (same) await tx.waCorrection.delete({ where: { id: pending.id } }); return }
  // Worked out once, before the team's own changes get in the way.
  const causes = await causesOf(tx, chat.id, was, changed, items, [...new Set(differences(shown(was, items), shown(now_, items)).filter(d => d.aspect !== "type" && d.aspect !== "method").map(d => d.subject))])
  if (same) await tx.waCorrection.update({ where: { id: pending.id }, data: { ...data, causes } })
  else await tx.waCorrection.create({ data: { ...data, causes, chatId: chat.id, createdAt: new Date(now) } })
}

type Read = Snapshot & { changed: string[] }
/** What the agent had written after reading these messages, when they changed it, so a correction can say where a mistake came from. It goes with the message. */
export async function noteRead(tx: Tx, chat: Pick<WaChat, "id" | "cart">, messages: number[]) {
  if (!messages.length) return
  const { cart } = await tx.waChat.findUniqueOrThrow({ where: { id: chat.id }, select: { cart: true } })
  // An order was made of it, or nothing was written yet.
  if (!cart || JSON.stringify(cart) === JSON.stringify(chat.cart)) return
  const old = cartOf(chat), next = cartOf({ cart }), before = await snapshot(tx, old), after = await snapshot(tx, next), changed = [...moved(before, after), ...movedByHand(old, next)]
  if (changed.length) await tx.waMessage.updateMany({ where: { id: { in: messages } }, data: { draft: json({ ...after, changed }) } })
}

/**
 * The messages on which the agent wrote what the team changed: the last time each thing became what it was. An item it
 * never wrote is looked for by its name. Empty when nobody can tell, such as for what came from the store.
 */
async function causesOf(tx: Tx, chatId: number, before: Snapshot, changed: string[], items: MenuItem[], names: string[]): Promise<number[]> {
  const last = await tx.waQuote.findFirst({ where: { chatId, state: "used" }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }), found = new Set<number>()
  const said = await tx.waMessage.findMany({ where: { chatId, origin: "customer", handledAt: { not: null }, ...(last ? { createdAt: { gt: last.createdAt } } : {}) }, orderBy: { id: "asc" }, select: { id: true, body: true, draft: true, handledAt: true } })
  const steps: { ids: number[]; read: Read }[] = []
  for (const { id, draft, handledAt } of said) {
    if (!draft) continue
    const turn = said.filter(m => +m.handledAt! === +handledAt!)
    if (turn[0].id === id) steps.push({ ids: turn.map(m => m.id), read: { ...filled(draft as Snapshot, items), changed: (draft as Read).changed } })
  }
  const became = (aspect: string, value: (s: Snapshot) => string | null) => {
    let at = steps.length
    while (at > 0 && value(steps[at - 1].read) === value(before)) at--
    // Something else changed it in between, such as the store or the team.
    if (!steps[at]?.read.changed.includes(aspect)) return false
    for (const id of steps[at].ids) found.add(id)
    return true
  }
  if (changed.includes("items")) for (const name of names) {
    const only = (s: Snapshot) => itemsOf({ ...s, lines: s.lines.filter(l => l.name === name) })
    if (before.lines.some(l => l.name === name) && became("items", only)) continue
    const words = normalize(name).split(/[^a-z0-9]+/).filter(w => w.length > 3), heard = said.findLast(m => { const text = normalize(m.body).split(/[^a-z0-9]+/); return words.some(w => text.includes(w)) })
    if (heard) found.add(heard.id)
  }
  if (changed.includes("type") && before.type) became("type", s => s.type)
  if (changed.includes("method") && before.method) became("method", s => s.method)
  if (changed.includes("address")) for (const id of steps.findLast(s => s.read.changed.includes("address"))?.ids ?? []) found.add(id)
  return [...found].sort((a, b) => a - b)
}
/** For a mistake pointed at in a conversation: what was read before the last question, before the team was called, or when that part of the order was last written. */
async function markedCauses(tx: Tx, chatId: number, kind: MistakeKind): Promise<number[]> {
  const read = { chatId, origin: "customer", handledAt: { not: null } } satisfies Prisma.WaMessageWhereInput, last = (until?: Date) => tx.waMessage.findFirst({ where: { ...read, ...(until ? { createdAt: { lte: until } } : {}) }, orderBy: { id: "desc" }, select: { id: true } })
  if (kind === "other") return []
  if (kind === "question" || kind === "handoff") {
    const at = kind === "question" ? await tx.waOutbound.findFirst({ where: { chatId, kind: "agent", body: { contains: "?" } }, orderBy: { id: "desc" }, select: { createdAt: true } })
      : await tx.waAudit.findFirst({ where: { chatId, actor: agentActor.actor, action: { startsWith: "Pausado · " } }, orderBy: { id: "desc" }, select: { createdAt: true } })
    const found = at && await last(at.createdAt)
    return found ? [found.id] : []
  }
  const aspect = kind === "type" || kind === "method" || kind === "address" ? kind : "items", wrote = await tx.waMessage.findFirst({ where: { ...read, draft: { path: ["changed"], array_contains: [aspect] } }, orderBy: { id: "desc" }, select: { handledAt: true } })
  return wrote ? (await tx.waMessage.findMany({ where: { ...read, handledAt: wrote.handledAt }, orderBy: { id: "asc" }, select: { id: true } })).map(m => m.id) : []
}

/** The whole order until the mistake: since the order before, and for one pointed at no further than what led to it. */
async function conversationsOf(ids: number[]): Promise<Map<number, Turn[]>> {
  const rows = await db.waCorrection.findMany({ where: { id: { in: ids }, chatId: { not: null } }, select: { id: true, chat: { select: { id: true, name: true, cart: true, quotes: { select: { cart: true } } } } } })
  const talks = await db.$queryRaw<(Written & { correction: number })[]>`SELECT c.id AS correction, m.body, m.kind, m.choice, m.draft, m.trace, m."handledAt" FROM "WaCorrection" c JOIN "WaMessage" m ON m."chatId" = c."chatId" AND m.origin = 'customer'
    AND m."createdAt" <= c."createdAt" AND m."createdAt" > c."createdAt" - interval '12 hours' AND (c.sent <> 'marked' OR cardinality(c.causes) = 0 OR m.id <= (SELECT max(x) FROM unnest(c.causes) x))
    AND m."createdAt" > COALESCE((SELECT max(q."createdAt") FROM "WaQuote" q WHERE q."chatId" = c."chatId" AND q.state = 'used' AND q."createdAt" < c."createdAt"), '-infinity')
    WHERE c.id = ANY(${ids}) ORDER BY m.id`
  const replies = await db.$queryRaw<{ correction: number; body: string; at: Date }[]>`SELECT c.id AS correction, o.body, o."createdAt" AS at FROM "WaCorrection" c JOIN "WaOutbound" o ON o."chatId" = c."chatId" AND o.kind IN ('agent', 'handoff') AND o.state = ANY(${sent})
    AND o."createdAt" <= c."createdAt" AND o."createdAt" > c."createdAt" - interval '12 hours' WHERE c.id = ANY(${ids}) ORDER BY o.id`
  const of = <T extends { correction: number }>(all: T[]) => { const found = new Map<number, T[]>(); for (const x of all) found.set(x.correction, [...found.get(x.correction) ?? [], x]); return found }, said = of(talks), told = of(replies)
  return new Map(rows.map(({ id, chat }) => [id, turnsOf(said.get(id) ?? [], told.get(id) ?? [], { name: chat!.name, carts: [cartOf(chat!), ...chat!.quotes.map(q => cartOf(q))] })]))
}

/** The words behind each correction, read from the conversation every time and never kept with it. */
async function sourcesOf(ids: number[]): Promise<Map<number, CorrectionSource>> {
  const found = new Map<number, CorrectionSource>(), said = await db.$queryRaw<{ correction: number; sure: boolean; id: number; body: string; at: Date }[]>`SELECT c.id AS correction, cardinality(c.causes) > 0 AS sure, m.id, left(m.body, 400) AS body, m."createdAt" AS at FROM "WaCorrection" c
    JOIN LATERAL (SELECT * FROM "WaMessage" x WHERE x."chatId" = c."chatId" AND x.origin = 'customer' AND (x.id = ANY(c.causes) OR cardinality(c.causes) = 0 AND x."createdAt" <= c."createdAt" AND x."createdAt" > c."createdAt" - interval '3 hours') ORDER BY x.id DESC LIMIT 5) m ON true
    WHERE c.id = ANY(${ids}) ORDER BY m.id`
  const last = new Map(said.map(m => [m.correction, m.id]))
  const replies = new Map((await db.$queryRaw<{ id: number; body: string }[]>`SELECT m.id, left(o.body, 400) AS body FROM "WaMessage" m JOIN LATERAL (SELECT body FROM "WaOutbound" x WHERE x."chatId" = m."chatId" AND x.kind IN ('agent', 'handoff') AND x.state = ANY(${sent})
    AND x."createdAt" >= m."handledAt" AND x."createdAt" < m."handledAt" + interval '1 minute' ORDER BY x.id LIMIT 1) o ON true WHERE m.id = ANY(${[...last.values()]})`).map(r => [r.id, r.body]))
  const talks = await conversationsOf([...last.keys()])
  for (const { correction, sure, body, at } of said) {
    const source = found.get(correction) ?? { sure, said: [], reply: replies.get(last.get(correction)!) ?? null, talk: talkOf(talks.get(correction) ?? []) }
    source.said.push({ at: at.toISOString(), text: body }); found.set(correction, source)
  }
  return found
}

async function knownOf(tx: Pick<Tx, "waQuote">, chat: Pick<WaChat, "id" | "name" | "cart"> | null): Promise<Known | null> {
  return chat && { name: chat.name, carts: [cartOf(chat), ...(await tx.waQuote.findMany({ where: { chatId: chat.id }, select: { cart: true } })).map(q => cartOf(q))] }
}
/** What goes with the example is taken from the conversation when it is saved. Once that is gone, what was saved with the same words stays. */
async function withReplay(id: number, example: string, old: { example: string; replay: Prisma.JsonValue }): Promise<Prisma.InputJsonValue | typeof Prisma.DbNull> {
  const turns = example ? (await conversationsOf([id])).get(id) ?? [] : []
  const found = turns.length ? replayOf(example, turns, (await currentMenu()).items) : example === old.example ? old.replay : null
  return found as Prisma.InputJsonValue | null ?? Prisma.DbNull
}
export async function reviewCorrection({ id, verdict, kind, example }: { id: number; verdict: Verdict; kind?: MistakeKind; example: string }, actor: string) {
  const row = await db.waCorrection.findFirst({ where: { id, sentAt: { not: null } }, include: { chat: { select: { id: true, name: true, cart: true } } } }) ?? conflict("Esta correção não existe mais.")
  const text = verdict === "agent" ? example.trim() : ""
  if (text && personal(text, await knownOf(db, row.chat))) throw new InputError("Tire nome, telefone e endereço do exemplo. Se precisar de um endereço, use Rua Teste.", 409)
  const said = verdict === "agent" ? kind ?? kindOf(row.before as Snapshot, row.after as Snapshot, row.changed) : ""
  await db.waCorrection.update({ where: { id }, data: { verdict, kind: said, example: text, replay: await withReplay(id, text, row), reviewedBy: actor, ...(verdict === row.verdict && said === row.kind && text === row.example ? {} : { takenAt: null }) } })
}

/** A mistake that left no correction behind, such as a question for nothing or a person called for nothing. Said by a manager, looking at the conversation. */
export async function markMistake({ chatId, kind, example }: { chatId: number; kind: MistakeKind; example: string }, actor: string, now = Date.now()) {
  await db.$transaction(async tx => {
    const chat = await lockChat(tx, chatId) ?? conflict()
    if (chat.mutedAt) conflict("O atendente nunca responde este contato.")
    const text = example.trim()
    if (text && personal(text, await knownOf(tx, chat))) throw new InputError("Tire nome, telefone e endereço do exemplo. Se precisar de um endereço, use Rua Teste.", 409)
    // The same thing said twice is one mistake.
    if (await tx.waCorrection.count({ where: { chatId, sent: "marked", kind, sentAt: { gt: new Date(now - 3_600_000) } } })) conflict("Este erro já foi apontado nesta conversa.")
    const seen = json(await snapshot(tx, cartOf(chat)))
    await tx.waCorrection.create({ data: { chatId, actor, before: seen, after: seen, changed: [], sent: "marked", sentAt: new Date(now), createdAt: new Date(now), verdict: "agent", kind, example: text, reviewedBy: actor, causes: await markedCauses(tx, chatId, kind) } })
    await note(tx, chatId, actor, "Apontou um erro do atendente · " + mistakeKinds[kind])
  })
}

/** For whoever looks into the mistakes. Only what a manager called a mistake of the agent and cleaned of anybody's data. */
export async function examples(all = true): Promise<ExampleFile> {
  const rows = await db.waCorrection.findMany({ where: { ...usable, ...(all ? {} : { id: { in: await freshIds() } }) }, orderBy: { id: "asc" } }), { items, version } = await currentMenu()
  const named = (s: Snapshot): Snapshot => ({ ...s, lines: s.lines.map(l => ({ ...l, changes: renamed(l.changes, items.find(p => p.name === l.name), items) })) })
  const found = rows.map(r => {
    const before = r.before as Snapshot, after = r.after as Snapshot
    return { id: r.id, at: r.sentAt!.toISOString(), kind: r.kind in mistakeKinds ? r.kind as MistakeKind : kindOf(filled(before, items), filled(after, items), r.changed), marked: r.sent === "marked", say: r.example.split("\n").map(l => l.trim()).filter(l => l && !agentLine.test(l)), order: named(after), was: named(before), ...(r.replay ? replayNamed(r.replay as unknown as Replay, items) : {}) }
  })
  return { ...(found.length ? { revision: version } : {}), menu: found.length ? publicMenu(items) : [], examples: found }
}
