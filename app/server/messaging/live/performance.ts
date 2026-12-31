import type { Prisma, WaChat } from "../../../generated/prisma/client.ts"
import { shiftDay } from "../../../src/analysis.ts"
import { normalize } from "../../../src/search.ts"
import { kindOf, mistakeKinds, noFigures, orderKinds, replyLimits, teamLimits, type MistakeKind, type MoreFigures, type Correction, type DayFigures, type Performance, type Snapshot, type Verdict } from "../../../src/whatsapp/model.ts"
import { db } from "../../db.ts"
import { InputError } from "../../http/context.ts"
import { financialDate } from "../../../src/finance.ts"
import type { Tx } from "../../stock.ts"
import { cartOf, type LiveCart } from "./cart.ts"
import { conflict, corrected, left, lockChat, note, reasons } from "./inbox.ts"
import { agentActor } from "./payments.ts"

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

export async function performance(days: number, now = Date.now()): Promise<Performance> {
  await closeDays(now)
  const today = financialDate(now), from = shiftDay(today, 1 - days), since = range(from).from
  const saved = await db.waDay.findMany({ where: { day: { gte: from, lt: today } }, orderBy: { day: "asc" } })
  const rows = await db.waCorrection.findMany({ where: { sentAt: { gte: since } }, orderBy: { sentAt: "desc" }, take: 200 })
  return { days: [...saved.map(d => ({ day: d.day, ...noFigures, ...d.figures as Partial<DayFigures> })), { day: today, ...await figuresOf(today) }],
    corrections: rows.map((r): Correction => ({ id: r.id, chatId: r.chatId, at: r.sentAt!.toISOString(), actor: r.actor, sent: r.sent === "kitchen" || r.sent === "marked" ? r.sent : "customer", before: r.before as Snapshot, after: r.after as Snapshot, changed: r.changed, verdict: (r.verdict || null) as Verdict | null, kind: r.kind in mistakeKinds ? r.kind as MistakeKind : kindOf(r.before as Snapshot, r.after as Snapshot, r.changed), example: r.example })),
    examples: await db.waCorrection.count({ where: usable }) }
}
/** A mistake of the order itself, with a request somebody rewrote. A question or a handoff has no order to compare. */
const usable = { verdict: "agent", example: { not: "" }, sent: { not: "marked" }, kind: { in: ["", ...orderKinds] } } satisfies Prisma.WaCorrectionWhereInput

/** What of a draft may be kept: never a name, an address or what was written by hand. */
async function snapshot(tx: Tx, cart: LiveCart): Promise<Snapshot> {
  const id = cart.method, named = id && !id.startsWith("now:") ? (await tx.paymentMethod.findUnique({ where: { id }, select: { name: true } }))?.name : undefined
  return { lines: cart.lines.map(({ name, quantity, changes }) => ({ name, quantity, changes })), type: cart.type ?? null, method: !id ? null : id === "now:pix" ? "Pix agora" : id === "now:card" ? "Cartão agora" : named ?? id }
}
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

/**
 * What the team changed in what the agent had taken down, in the transaction that changes it. Several drafts of the same
 * order are one correction, against what the agent wrote. An order the team puts together from nothing is none.
 */
export async function noteCorrection(tx: Tx, chat: Pick<WaChat, "id" | "cart">, next: LiveCart, send: "customer" | "kitchen" | "draft", actor: string, now: number) {
  const old = cartOf(chat), current = await snapshot(tx, old), after = await snapshot(tx, next), pending = await tx.waCorrection.findFirst({ where: { chatId: chat.id, sentAt: null }, orderBy: { id: "desc" } })
  // The agent or the customer moved on since that draft, so this is another correction.
  const same = !!pending && alike(pending.after as Snapshot, current), before = same ? pending.before as Snapshot : current
  if (pending && !same) await tx.waCorrection.delete({ where: { id: pending.id } })
  if (!before.lines.length) return
  const notes = (cart: LiveCart) => cart.lines.map(l => normalize(l.notes ?? "")).filter(Boolean).sort().join("|")
  const now_ = [...(next.type === "Delivery" && place(old) !== place(next) ? ["address"] : []), ...((old.name ?? "") !== (next.name ?? "") && next.name ? ["name"] : []), ...(notes(old) !== notes(next) ? ["notes"] : [])]
  const changed = [...new Set([...(itemsOf(before) !== itemsOf(after) ? ["items"] : []), ...(before.type !== after.type ? ["type"] : []), ...(before.method !== after.method ? ["method"] : []), ...(same ? pending.changed.filter(c => byHand.includes(c)) : []), ...now_])]
  const data = { actor, before: before as unknown as Prisma.InputJsonValue, after: after as unknown as Prisma.InputJsonValue, changed, sent: send === "draft" ? "" : send, sentAt: send === "draft" ? null : new Date(now) }
  // Opened and sent as it was.
  if (!changed.length) { if (same) await tx.waCorrection.delete({ where: { id: pending.id } }); return }
  if (same) await tx.waCorrection.update({ where: { id: pending.id }, data })
  else await tx.waCorrection.create({ data: { ...data, chatId: chat.id, createdAt: new Date(now) } })
}

/** An example goes into the project's tests, so it may say nothing of anybody. A person rewrites it, and this catches a slip. */
export function personal(text: string, chat: Pick<WaChat, "name" | "phone" | "cart"> | null): boolean {
  const said = normalize(text), words = new Set(said.split(/[^a-z0-9]+/)), telling = (value: string) => normalize(value).split(/[^a-z0-9]+/).filter(w => w.length > 2 && !/^(rua|avenida|travessa|estrada|dos|das|casa|teste|centro)$/.test(w))
  if (/@|https?:|www\./.test(said) || /\d{7,}/.test(said.replace(/[\s().+-]/g, ""))) return true
  if (/\b(rua|r|av|avenida|travessa|estrada)\b\.? +(?!teste\b)[a-z0-9]/.test(said)) return true
  if (!chat) return false
  const { address } = cartOf(chat)
  return [...telling(chat.name), ...telling(address?.street ?? "")].some(w => words.has(w))
}

export async function reviewCorrection({ id, verdict, kind, example }: { id: number; verdict: Verdict; kind?: MistakeKind; example: string }, actor: string) {
  const row = await db.waCorrection.findFirst({ where: { id, sentAt: { not: null } }, include: { chat: { select: { name: true, phone: true, cart: true } } } }) ?? conflict("Esta correção não existe mais.")
  const text = verdict === "agent" ? example.trim() : ""
  if (text && personal(text, row.chat)) throw new InputError("Tire nome, telefone e endereço do exemplo. Se precisar de um endereço, use Rua Teste.", 409)
  const said = verdict === "agent" ? kind ?? kindOf(row.before as Snapshot, row.after as Snapshot, row.changed) : ""
  await db.waCorrection.update({ where: { id }, data: { verdict, kind: said, example: text, reviewedBy: actor } })
}

/** A mistake that left no correction behind, such as a question for nothing or a person called for nothing. Said by a manager, looking at the conversation. */
export async function markMistake({ chatId, kind, example }: { chatId: number; kind: MistakeKind; example: string }, actor: string, now = Date.now()) {
  await db.$transaction(async tx => {
    const chat = await lockChat(tx, chatId) ?? conflict()
    if (chat.mutedAt) conflict("O atendente nunca responde este contato.")
    const text = example.trim()
    if (text && personal(text, chat)) throw new InputError("Tire nome, telefone e endereço do exemplo. Se precisar de um endereço, use Rua Teste.", 409)
    // The same thing said twice is one mistake.
    if (await tx.waCorrection.count({ where: { chatId, sent: "marked", kind, sentAt: { gt: new Date(now - 3_600_000) } } })) conflict("Este erro já foi apontado nesta conversa.")
    const seen = await snapshot(tx, cartOf(chat)) as unknown as Prisma.InputJsonValue
    await tx.waCorrection.create({ data: { chatId, actor, before: seen, after: seen, changed: [], sent: "marked", sentAt: new Date(now), createdAt: new Date(now), verdict: "agent", kind, example: text, reviewedBy: actor } })
    await note(tx, chatId, actor, "Apontou um erro do atendente · " + mistakeKinds[kind])
  })
}

const lineOf = (l: Snapshot["lines"][number]) => [l.quantity + " " + l.name, ...Object.entries(l.changes).map(([k, v]) => k.startsWith("-") ? k : k + "=" + v)].join(" ")
/** For tests/whatsapp-learned.json. Only what a manager rewrote and called a mistake of the agent. */
export async function examples() {
  const rows = await db.waCorrection.findMany({ where: usable, orderBy: { id: "asc" } })
  return rows.map(r => { const after = r.after as Snapshot, before = r.before as Snapshot; return { id: r.id, say: r.example, items: after.lines.map(lineOf), type: after.type, was: before.lines.map(lineOf) } })
}
