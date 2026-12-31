import { randomBytes, randomUUID } from "node:crypto"
import { Prisma, type WaStoreSession } from "../../../generated/prisma/client.ts"
import { db } from "../../db.ts"
import type { Tx } from "../../stock.ts"
import { digest } from "../../store/state.ts"
import type { LiveLine } from "./cart.ts"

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
}
