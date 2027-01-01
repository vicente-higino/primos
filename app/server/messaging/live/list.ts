import { Prisma } from "../../../generated/prisma/client.ts"
import { phoneKey } from "../../../src/customers.ts"
import { searchTerms } from "../../../src/search.ts"
import { allergyReason, type ChatCounts, type ChatFilter, type ChatRow, type ChatState, type WhatsappSummary } from "../../../src/whatsapp/model.ts"
import { listed } from "../../customers.ts"
import { db } from "../../db.ts"

const { sql } = Prisma
/** Conversations in one page of the list. */
export const listPage = 50
/** Looked at once a day has passed, a failure is history. */
export const recent = () => new Date(Date.now() - 24 * 3_600_000)

/**
 * What each word of the list means, once for the filters, their counts and the alert of the other screens. `p` is what the
 * team has to look at in the outbox of each chat, `c` the chat.
 */
const pending = () => sql`p AS (SELECT "chatId", count(*) FILTER (WHERE state = 'approval')::int AS approvals, min("createdAt") FILTER (WHERE state = 'approval') AS "approvalAt",
    count(*) FILTER (WHERE state <> 'approval')::int AS problems, min("createdAt") FILTER (WHERE state <> 'approval') AS "problemAt"
  FROM "WaOutbound" WHERE state = 'approval' OR (state IN ('uncertain', 'failed') AND due IS NULL AND "createdAt" > ${recent()}) GROUP BY "chatId")`
const said = sql`EXISTS (SELECT FROM "WaMessage" m WHERE m."chatId" = c.id)`
/** Erased, a chat of somebody who refused the agent keeps a bare row. It asks nothing of anybody. */
const waiting = sql`(c."mutedAt" IS NULL AND c.state = 'waiting' AND ${said})`
/** Somebody has the chat, and the customer wrote after their last answer. */
const unanswered = sql`(c."mutedAt" IS NULL AND c.state = 'human' AND c."waitingSince" IS NOT NULL AND ${said})`
const approval = sql`(c."mutedAt" IS NULL AND COALESCE(p.approvals, 0) > 0)`
/** Also of a contact never answered: the message may have arrived, and somebody says so. */
const problem = sql`(COALESCE(p.problems, 0) > 0)`
const needs = sql`(${waiting} OR ${unanswered} OR ${approval} OR ${problem})`
const mine = (actor: string) => sql`(c."mutedAt" IS NULL AND c.state = 'human' AND c.assignee = ${actor})`
const visible = sql`(c."mutedAt" IS NOT NULL OR ${problem} OR ${approval} OR ${said})`
const where = (filter: ChatFilter, actor: string) => ({ needs, approval, problems: problem, mine: mine(actor), all: visible })[filter]

/** Since when the team is needed. Chats from before it was recorded count from the customer's last message. */
const since = sql`CASE WHEN c."mutedAt" IS NOT NULL THEN NULL WHEN c.state = 'waiting' THEN COALESCE(c."waitingSince", c."inboundAt", c."createdAt")
  WHEN p.approvals > 0 THEN COALESCE(c."waitingSince", p."approvalAt") WHEN c.state = 'human' THEN c."waitingSince" END`
/** Allergies and then who waits longest come first where the team has work, and the latest message everywhere else. */
const queued = (filter: ChatFilter) => filter === "needs" || filter === "approval" || filter === "problems"
/** An allergy nobody has answered comes before every wait: it goes to the head of the same order, so pages still follow one another. */
const urgent = sql`CASE WHEN c.reason = ${allergyReason} AND c.state <> 'agent' AND c."mutedAt" IS NULL AND ${since} IS NOT NULL THEN interval '40 years' ELSE interval '0' END`
const place = (filter: ChatFilter) => queued(filter) ? sql`(COALESCE(${since}, p."problemAt", c."createdAt") - ${urgent})` : sql`COALESCE(c."inboundAt", c."createdAt")`

type Found = { id: number; phone: string; name: string; state: ChatState; reason: string; assignee: string | null; version: number; withdrawn: boolean; muted: boolean; since: Date | null; approvals: number; problems: number; place: Date
  theirs: string | null; origin: string | null; theirsAt: Date | null; ours: string | null; oursAt: Date | null }
/** One page, with the last thing said in each. The database sorts and cuts, so nothing else is read. */
async function read(condition: Prisma.Sql, filter: ChatFilter, after: Cursor | undefined, take: number) {
  const order = queued(filter) ? sql`ASC` : sql`DESC`, past = queued(filter) ? sql`>` : sql`<`
  return db.$queryRaw<Found[]>`WITH ${pending()}, page AS (SELECT * FROM (
      SELECT c.id, c.phone, c.name, c.state::text AS state, c.reason, c.assignee, c.version, c."withdrawnAt" IS NOT NULL AS withdrawn, c."mutedAt" IS NOT NULL AS muted,
        ${since} AS since, COALESCE(p.approvals, 0) AS approvals, COALESCE(p.problems, 0) AS problems, ${place(filter)} AS place
      FROM "WaChat" c LEFT JOIN p ON p."chatId" = c.id WHERE ${condition}) r
    ${after ? sql`WHERE (r.place, r.id) ${past} (${after.at}::timestamptz, ${after.id}::int)` : Prisma.empty} ORDER BY r.place ${order}, r.id ${order} LIMIT ${take})
    SELECT page.*, m.body AS theirs, m.origin, m."createdAt" AS "theirsAt", o.body AS ours, o."createdAt" AS "oursAt" FROM page
    LEFT JOIN LATERAL (SELECT left(body, 140) AS body, origin, "createdAt" FROM "WaMessage" WHERE "chatId" = page.id ORDER BY id DESC LIMIT 1) m ON true
    LEFT JOIN LATERAL (SELECT left(body, 140) AS body, "createdAt" FROM "WaOutbound" WHERE "chatId" = page.id AND state <> 'canceled' ORDER BY id DESC LIMIT 1) o ON true
    ORDER BY page.place ${order}, page.id ${order}`
}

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
async function shape(found: Found[], mayMatch: boolean): Promise<ChatRow[]> {
  const names = mayMatch ? await savedNames(found.filter(c => !c.muted).map(c => c.phone)) : new Map<string, string>()
  return found.map(({ theirs, origin, theirsAt, ours, oursAt, ...c }) => {
    const own = !!oursAt && (!theirsAt || oursAt > theirsAt), at = own ? oursAt : theirsAt
    return { id: c.id, phone: c.phone, name: c.name, customer: c.muted ? "" : names.get(phoneKey(c.phone)) ?? "", state: c.state, reason: c.reason, assignee: c.assignee, version: c.version, withdrawn: c.withdrawn, muted: c.muted,
      since: c.since?.toISOString() ?? null, approvals: c.approvals, problems: c.problems, last: at ? { text: (own ? ours : theirs) ?? "", mine: own || origin === "phone", at: at.toISOString() } : null }
  })
}

/** Where a page ended: the moment it was sorted by, and the chat. New messages never move what comes after it. */
export type Cursor = { at: Date; id: number }
type Page = { chats: ChatRow[]; next: string | null }
async function page(condition: Prisma.Sql, filter: ChatFilter, mayMatch: boolean, after?: Cursor): Promise<Page> {
  const found = await read(condition, filter, after, listPage + 1), shown = found.slice(0, listPage), last = shown.at(-1)
  return { chats: await shape(shown, mayMatch), next: found.length > listPage && last ? +last.place + "." + last.id : null }
}
export const chatPage = (filter: ChatFilter, actor: string, mayMatch: boolean, after?: Cursor) => page(where(filter, actor), filter, mayMatch, after)
/** Who waits longest and nobody else has. Two, since one may be the chat already open. */
export const upNext = async (actor: string, mayMatch: boolean): Promise<ChatRow[]> => shape(await read(sql`(c."mutedAt" IS NULL AND ${needs} AND (c.assignee IS NULL OR c.assignee = ${actor}))`, "needs", undefined, 2), mayMatch)
export const chatRow = async (id: number, mayMatch: boolean): Promise<ChatRow | undefined> => (await shape(await read(sql`c.id = ${id}`, "all", undefined, 1), mayMatch))[0]

export async function chatCounts(actor: string): Promise<ChatCounts> {
  const [counts] = await db.$queryRaw<ChatCounts[]>`WITH ${pending()} SELECT count(*) FILTER (WHERE ${needs})::int AS needs, count(*) FILTER (WHERE ${mine(actor)})::int AS mine,
      count(*) FILTER (WHERE ${approval})::int AS approval, count(*) FILTER (WHERE ${problem})::int AS problems, count(*) FILTER (WHERE ${visible})::int AS "all"
    FROM "WaChat" c LEFT JOIN p ON p."chatId" = c.id`
  return counts
}
type AlertCounts = Pick<WhatsappSummary, "needs" | "waiting" | "approvals" | "problems">
/**
 * The bar counts each chat in Precisam da equipe once, even if several things need attention.
 * The alert only rings for waits of the last 24 hours, while WhatsApp still takes an answer from Primos.
 * Whoever answers on the phone hears it ring there, so an unassigned reply stays in the list and the bar only.
 */
export async function alertCounts(): Promise<AlertCounts> {
  const [counts] = await db.$queryRaw<AlertCounts[]>`WITH ${pending()} SELECT count(*) FILTER (WHERE ${needs})::int AS needs,
      count(*) FILTER (WHERE (${waiting} OR (${unanswered} AND c.assignee IS NOT NULL)) AND c."inboundAt" > ${recent()})::int AS waiting,
      count(*) FILTER (WHERE ${approval})::int AS approvals, count(*) FILTER (WHERE ${problem})::int AS problems
    FROM "WaChat" c LEFT JOIN p ON p."chatId" = c.id WHERE c.state = 'waiting' OR (c.state = 'human' AND c."waitingSince" IS NOT NULL) OR p."chatId" IS NOT NULL`
  return counts
}

const plain = (column: Prisma.Sql) => sql`lower(regexp_replace(normalize(${column}, NFD), '[\u0300-\u036f]', '', 'g'))`
const like = (text: string) => "%" + text.replace(/[\\%_]/g, "\\$&") + "%"
/** As `phoneKey` does. */
const numberOf = sql`regexp_replace(regexp_replace(c.phone, '\\D', '', 'g'), '^55(\\d{10,11})$', '\\1')`
/** The name in Clientes is found only by whoever may see it, and only where the list shows it: never for a shared number. */
function savedName(patterns: string[]) {
  const live = sql`u."mergedIntoId" IS NULL AND u."anonymizedAt" IS NULL AND u.status <> 'archived'`
  // One pass over the numbers: a number of two people is left out in the same step.
  return sql`(c."mutedAt" IS NULL AND ${numberOf} IN (
    SELECT n.phone FROM (SELECT u.id, u.shared, u."searchName", u.phone FROM "Customer" u WHERE ${live}
      UNION SELECT u.id, u.shared, u."searchName", n.phone FROM "CustomerPhone" n JOIN "Customer" u ON u.id = n."customerId" WHERE ${live}) n
    WHERE n.phone ~ '^\\d{10,11}$' GROUP BY n.phone HAVING count(*) = 1 AND NOT bool_or(n.shared) AND bool_and(n."searchName" LIKE ALL(${patterns}::text[]))))`
}
/** By the name of the customer, by phone or by the number of an order of the chat. */
export function searchChats(text: string, mayMatch: boolean, after?: Cursor) {
  const digits = text.replace(/\D/g, ""), number = /^#?\d+$/.test(text.trim()) ? text.trim().replace("#", "") : ""
  let found: Prisma.Sql
  if (digits && /^[\d\s()+#./-]+$/.test(text)) {
    const order = number ? sql`c.id IN (SELECT q."chatId" FROM "WaQuote" q JOIN "Order" o ON o.id = q."orderId" WHERE o.number = ${number} UNION SELECT s."chatId" FROM "WaStoreSession" s JOIN "OnlineOrder" w ON w.id = s."onlineId" JOIN "Order" o ON o.id = w."orderId" WHERE o.number = ${number})` : sql`false`
    // Two digits are in almost every phone.
    found = digits.length < 3 || text.includes("#") ? order : sql`(${order} OR regexp_replace(c.phone, '\\D', '', 'g') LIKE ${like(digits)})`
  } else {
    const patterns = searchTerms(text).map(like)
    found = !patterns.length ? sql`false` : sql`(${plain(sql`c.name`)} LIKE ALL(${patterns}::text[]) ${mayMatch ? sql`OR ${savedName(patterns)}` : Prisma.empty})`
  }
  return page(sql`${visible} AND ${found}`, "all", mayMatch, after)
}
