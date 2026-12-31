import { randomBytes, randomUUID } from "node:crypto"
import { Prisma, type WaStoreSession } from "../../../generated/prisma/client.ts"
import { db } from "../../db.ts"
import type { Tx } from "../../stock.ts"
import { digest } from "../../store/state.ts"
import type { MenuItem } from "../../../src/catalog.ts"
import type { LiveLine } from "./cart.ts"
import { brief } from "./second.ts"
import { openSecret, sealSecret } from "../../settings.ts"

/*
 * An invitation to put an order together in the online store, sent in a chat (owner request, 2026-12-31). The first browser
 * that opens it owns it, and no other sees anything of it. Secrets are kept only as hashes. It ends once: the items go back
 * to the chat, or the order is sent in the store. Whoever writes here holds the chat first (`lockChat`), then the session.
 */
/** The most an invitation lives. The database refuses more. */
export const sessionLife = 2 * 60 * 60_000
const openStates = { in: ["invited", "claimed"] } satisfies Prisma.EnumWaStoreSessionStateFilter
/** Nothing of an ended one opens anything or says what was in it. */
const emptied = { browserHash: null, cart: Prisma.DbNull }
const secret = () => randomBytes(32).toString("base64url")
const json = (lines: LiveLine[]) => lines as unknown as Prisma.InputJsonValue

/** What the items are, notes included, whatever their order or ids. Another value means that somebody changed them. */
export const cartRevision = (lines: LiveLine[]) => digest(JSON.stringify(lines.map(l => JSON.stringify([l.productId, l.quantity, Object.entries(l.changes).sort(([a], [b]) => a < b ? -1 : 1), l.notes ?? ""])).sort()))

/** Ends whatever invitation is open in the chat, for the browser that has it too. Call with the chat locked. */
export async function revokeSessions(tx: Tx, chatId: number, now: number) {
  return (await tx.waStoreSession.updateMany({ where: { chatId, state: openStates }, data: { state: "revoked", finishedAt: new Date(now), ...emptied } })).count
}
/** A new invitation, in place of any other of this chat. The secret is given only here. Call with the chat locked. */
export async function openSession(tx: Tx, chatId: number, lines: LiveLine[], now: number) {
  await revokeSessions(tx, chatId, now)
  const token = secret(), { id } = await tx.waStoreSession.create({ data: { id: randomUUID(), chatId, tokenHash: digest(token), cart: json(lines), cartRevision: cartRevision(lines), createdAt: new Date(now), expiresAt: new Date(now + sessionLife) } })
  return { id, token }
}

/** What the browser keeps. It has it before asking for an invitation, so an answer lost on the way locks nobody out. */
export const browserSecret = secret
/** The first browser gets the invitation, and gets it again whenever it asks. Any other gets null, as for one that never existed. */
export async function claimSession(token: string, browser: string, now = Date.now()): Promise<WaStoreSession | null> {
  const mine = { tokenHash: digest(token), expiresAt: { gt: new Date(now) } }, browserHash = digest(browser)
  // One statement, so the database picks a single winner.
  await db.waStoreSession.updateMany({ where: { ...mine, state: "invited" }, data: { state: "claimed", browserHash, claimedAt: new Date(now) } })
  return db.waStoreSession.findFirst({ where: { ...mine, state: "claimed", browserHash } })
}
/** The invitation this browser has open. */
export const claimedBy = (browser: string, now = Date.now()) =>
  db.waStoreSession.findFirst({ where: { browserHash: digest(browser), state: "claimed", expiresAt: { gt: new Date(now) } }, orderBy: { claimedAt: "desc" } })

/** A session of this browser, held until the end, also one it already finished: a repeat needs its answer. Call with the chat locked. */
export async function lockSession(tx: Tx, id: string, browser: string) {
  await tx.$queryRaw`SELECT id FROM "WaStoreSession" WHERE id = ${id} FOR UPDATE`
  return tx.waStoreSession.findFirst({ where: { id, browserHash: digest(browser) } })
}
const usable = (session: WaStoreSession, now: number) => session.state === "claimed" && +session.expiresAt > now

/**
 * Keeps the items chosen in the store and that the chat has to go on from them. The same key with the same content is the
 * same return. Null when it can no longer be done. Call with the session locked.
 */
export async function returnSession(tx: Tx, session: WaStoreSession, { key, content, lines }: { key: string; /** As the browser sent it. */ content: string; /** As the server understood it. */ lines: LiveLine[] }, now: number): Promise<"returned" | "repeated" | null> {
  const returnDigest = digest(content)
  if (session.state === "returned") return session.returnKey === key && session.returnDigest === returnDigest ? "repeated" : null
  if (!usable(session, now)) return null
  await tx.waStoreSession.update({ where: { id: session.id }, data: { state: "returned", returned: json(lines), returnKey: key, returnDigest, continueAt: new Date(now), finishedAt: new Date(now) } })
  return "returned"
}
/** The order was sent in the store, and this session never makes another. Call with the session locked. */
export async function submitSession(tx: Tx, session: WaStoreSession, onlineId: string, now: number): Promise<"submitted" | "repeated" | null> {
  if (session.state === "submitted") return session.onlineId === onlineId ? "repeated" : null
  if (!usable(session, now)) return null
  await tx.waStoreSession.update({ where: { id: session.id }, data: { state: "submitted", onlineId, finishedAt: new Date(now) } })
  return "submitted"
}

/** Every reading already refuses one that is late. This erases what it had. */
export async function expireSessions(now = Date.now()) {
  await db.waStoreSession.updateMany({ where: { state: openStates, expiresAt: { lte: new Date(now) } }, data: { state: "expired", finishedAt: new Date(now), ...emptied } })
  // Somebody of the team has the chat, or it waited so long that a question would come out of nowhere.
  await db.waStoreSession.updateMany({ where: { continueAt: { not: null }, OR: [{ continueAt: { lt: new Date(now - sessionLife) } }, { chat: { state: { not: "agent" } } }, { chat: { withdrawnAt: { not: null } } }] }, data: { continueAt: null } })
}

// The link of an invitation. Its secret goes after "#", which no browser sends to a server, and travels in the message only
// when it leaves: the outbox keeps it encrypted beside a text with a mark in its place.
const path = "/montar#", hidden = "•••", about = "whatsapp-invite"
export const inviteUrl = (origin: string) => origin + path + hidden
export const sealLink = (token: string) => sealSecret(about, token)
/** The text exactly as the customer gets it, the same at every try. Null when this computer cannot read the secret. */
export function withLink({ body, sealed }: { body: string; sealed: string | null }) {
  if (!sealed) return body
  const token = openSecret(about, sealed)
  return token === undefined ? null : body.replace(path + hidden, () => path + token)
}
/** A private link quoted or sent back in a message opens nothing for whoever reads the conversation. */
export const hideLinks = (text: string) => text.replace(/(\/montar#)[\w-]{20,}/g, (_, start: string) => start + hidden)
/** The invitation a message carries, also when somebody of the team sent it again. */
export const inviteId = (key: string) => /^primos:(?:again:\d+:)?invite:([\w-]{36})$/.exec(key)?.[1] ?? null
export const invitesOpen = async (tx: Tx, id: string, now: number) => await tx.waStoreSession.count({ where: { id, state: "invited", expiresAt: { gt: new Date(now) } } }) > 0

/** The items as the second reading gets them: all that was chosen, and never a note, a price or a name of a person. */
export function selectionText(lines: LiveLine[], products: MenuItem[]) {
  const said = lines.map(line => {
    const { changes } = line, own = Object.fromEntries(Object.entries(changes).filter(([k]) => !k.startsWith("+") && !k.startsWith("@")))
    const extras = Object.entries(changes).filter(([k]) => k.startsWith("+")).map(([k, v]) => "com " + (/^\d+$/.test(v) && v !== "1" ? v + " " : "") + k.slice(1).toLowerCase() + (/^\d+$/.test(v) ? "" : " em " + v.toLowerCase()))
    // What is chosen inside each item of a combo.
    const inner = Object.entries(changes).flatMap(([full, v]) => {
      const [, id, key] = /^@([^:]+):(.*)$/.exec(full) ?? [], part = products.find(p => p.id === id)
      if (!part) return []
      const option = part.groups.flatMap(g => g.options).find(o => "#" + o.id === key)
      return [part.name + " " + (key.startsWith("-") ? "sem " + key.slice(1).toLowerCase() : key.startsWith("+") ? "com " + (v === "1" ? "" : v + " ") + key.slice(1).toLowerCase() : option ? "com " + (v === "1" ? "" : v + " ") + option.label : "com " + v)]
    })
    return [brief({ ...line, changes: own }, products).replace("× ", " "), ...extras, ...inner].join(", ")
  })
  return "Pedido escolhido pelo cliente na loja: " + said.join("; ") + "."
}

/** Chats where the items came back and the next question is still to be asked. A message of the customer is answered first. */
export async function returnedChats(account: string, now: number) {
  const rows = await db.waStoreSession.findMany({ where: { continueAt: { not: null }, chat: { account, state: "agent", withdrawnAt: null, mutedAt: null, OR: [{ leaseUntil: null }, { leaseUntil: { lt: new Date(now) } }],
    messages: { none: { handledAt: null, origin: "customer" } }, outbound: { none: { kind: "agent", state: { in: ["queued", "sending"] } } } } }, orderBy: { continueAt: "asc" }, take: 10, select: { chatId: true } })
  return [...new Set(rows.map(r => r.chatId))]
}
/** Nothing is left to go on from. Call with the chat locked. */
export const wentOn = (tx: Tx, chatId: number) => tx.waStoreSession.updateMany({ where: { chatId, continueAt: { not: null } }, data: { continueAt: null } })
/** Orders of a chat, wherever the customer finished them. */
export const ordersOf = (chatId: number) => ({ OR: [{ waQuote: { chatId } }, { online: { storeSession: { chatId } } }] }) satisfies Prisma.OrderWhereInput
/** The request sent in the store from this chat and still without an answer. */
export const pendingOnline = (chatId: number, tx: Tx | typeof db = db) =>
  tx.onlineOrder.findFirst({ where: { storeSession: { chatId }, state: { in: ["paying", "submitted"] } }, orderBy: { createdAt: "desc" }, select: { id: true, state: true } })
