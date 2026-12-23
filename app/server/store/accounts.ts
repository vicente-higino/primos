import { randomBytes, randomInt } from "node:crypto"
import { generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse } from "@simplewebauthn/server"
import type { Prisma } from "../../generated/prisma/client.ts"
import { phoneKey } from "../../src/customers.ts"
import { codeLetters, type Favorite, type StoreAccountView } from "../../src/store/model.ts"
import { family, rootOf } from "../crm/common.ts"
import { db } from "../db.ts"
import { benefitsOf } from "./benefits.ts"
import { mailReady } from "./mail.ts"
import { forgetCodes } from "./personal.ts"
import { check, digest, record, StoreError, type By } from "./state.ts"

/*
 * Optional customer accounts. A passkey proves the person, or a code sent to their e-mail (emailCodes.ts), so there is no
 * password to leak.
 * Nothing here reads or writes staff accounts. A phone typed by a customer is only contact information: an account sees a
 * customer profile only after staff hand over a code at the counter.
 */
export const sessionDays = 60, codeMinutes = 30
type Site = { origin: string; host: string }
type Pending = { challenge: string; until: number; accountId?: number; name?: string; phone?: string }
/** Challenges live a few minutes in memory. After a restart the customer just taps again. */
const pending = new Map<string, Pending>()
function hold(value: Omit<Pending, "until">) {
  const now = Date.now()
  for (const [key, p] of pending) if (p.until < now) pending.delete(key)
  check(pending.size < 2_000, "Tente de novo em instantes.")
  const id = randomBytes(24).toString("base64url")
  pending.set(id, { ...value, until: now + 5 * 60_000 })
  return id
}
function take(id: string) {
  const found = pending.get(id)
  pending.delete(id)
  check(found && found.until > Date.now(), "O tempo acabou. Tente de novo.")
  return found
}

export async function startPasskey(site: Site, input: { name: string; phone: string }, accountId?: number) {
  const account = accountId === undefined ? null : await db.storeAccount.findUnique({ where: { id: accountId }, include: { passkeys: true } })
  const name = account?.name ?? input.name.trim()
  check(name.length >= 2, "Informe seu nome.")
  check((account?.passkeys.length ?? 0) < 10, "Remova uma chave antes de criar outra.")
  const options = await generateRegistrationOptions({ rpName: "Primos", rpID: site.host, userName: name, userDisplayName: name, attestationType: "none",
    excludeCredentials: account?.passkeys.map(p => ({ id: p.id })) ?? [], authenticatorSelection: { residentKey: "required", userVerification: "required" } })
  return { options, attempt: hold({ challenge: options.challenge, accountId, name, phone: phoneKey(input.phone) }) }
}
export async function finishPasskey(site: Site, attempt: string, response: unknown) {
  const held = take(attempt)
  const result = await verifyRegistrationResponse({ response: response as never, expectedChallenge: held.challenge, expectedOrigin: site.origin, expectedRPID: site.host, requireUserVerification: true }).catch(() => null)
  check(result?.verified && result.registrationInfo, "Não foi possível confirmar a chave. Tente de novo.")
  const { credential } = result.registrationInfo, key = { id: credential.id, publicKey: new Uint8Array(credential.publicKey), counter: credential.counter, transports: credential.transports ?? [] }
  if (held.accountId !== undefined) { await db.storePasskey.create({ data: { ...key, accountId: held.accountId } }); return held.accountId }
  return (await db.storeAccount.create({ data: { name: held.name!, phone: held.phone ?? "", passkeys: { create: key } } })).id
}
export async function startSignIn(site: Site) {
  const options = await generateAuthenticationOptions({ rpID: site.host, userVerification: "required" })
  return { options, attempt: hold({ challenge: options.challenge }) }
}
export async function finishSignIn(site: Site, attempt: string, response: { id?: unknown }) {
  const held = take(attempt), refused = "Não encontramos uma conta com esta chave."
  const key = typeof response.id === "string" ? await db.storePasskey.findUnique({ where: { id: response.id }, include: { account: { select: { closedAt: true } } } }) : null
  check(key && !key.account.closedAt, refused)
  const result = await verifyAuthenticationResponse({ response: response as never, expectedChallenge: held.challenge, expectedOrigin: site.origin, expectedRPID: site.host, requireUserVerification: true,
    credential: { id: key.id, publicKey: new Uint8Array(key.publicKey), counter: key.counter } }).catch(() => null)
  check(result?.verified, refused)
  await db.storePasskey.update({ where: { id: key.id }, data: { counter: result.authenticationInfo.newCounter, usedAt: new Date() } })
  return key.accountId
}

export async function openSession(accountId: number, agent: string) {
  const token = randomBytes(32).toString("base64url")
  await db.storeSession.deleteMany({ where: { OR: [{ expiresAt: { lt: new Date() } }] } })
  await db.storeSession.create({ data: { hash: digest(token), accountId, agent: browserName(agent), expiresAt: new Date(Date.now() + sessionDays * 86_400_000) } })
  return token
}
const browserName = (agent: string) => [/iPhone|iPad/.test(agent) ? "iPhone ou iPad" : /Android/.test(agent) ? "Android" : /Windows/.test(agent) ? "Windows" : /Mac/.test(agent) ? "Mac" : "Outro aparelho",
  /Edg\//.test(agent) ? "Edge" : /Firefox\//.test(agent) ? "Firefox" : /Chrome\//.test(agent) ? "Chrome" : /Safari\//.test(agent) ? "Safari" : ""].filter(Boolean).join(" · ")
/** `renewed`: this visit moved the end of the session, so the cookie has to follow. */
export type Session = { hash: string; accountId: number; customerId: number | null; renewed: boolean }
/** The days count from the last visit. Written at most once a day for each session, and only while it is still open. */
export async function sessionOf(token: string | undefined, renew = false): Promise<Session | null> {
  if (!token || !/^[\w-]{43}$/.test(token)) return null
  const row = await db.storeSession.findUnique({ where: { hash: digest(token) }, include: { account: { select: { customerId: true, closedAt: true } } } })
  if (!row || +row.expiresAt <= Date.now() || row.account.closedAt) return null
  const end = Date.now() + sessionDays * 86_400_000
  const renewed = renew && end - +row.expiresAt >= 86_400_000 && (await db.storeSession.updateMany({ where: { hash: row.hash, AND: [{ expiresAt: row.expiresAt }, { expiresAt: { gt: new Date() } }] }, data: { expiresAt: new Date(end) } })).count === 1
  return { hash: row.hash, renewed, accountId: row.accountId, customerId: row.account.customerId === null ? null : await rootOf(db, row.account.customerId) }
}
export const closeSession = (accountId: number, id: string | null, hash: string) => id === null ? db.storeSession.deleteMany({ where: { hash } })
  : db.storeSession.deleteMany({ where: { accountId, hash: { startsWith: id } } })

type Saved = StoreAccountView["addresses"]
export async function accountView({ accountId, hash, customerId }: Omit<Session, "renewed">): Promise<StoreAccountView> {
  const row = await db.storeAccount.findUniqueOrThrow({ where: { id: accountId }, include: { passkeys: { orderBy: { createdAt: "asc" } }, sessions: { where: { expiresAt: { gt: new Date() } }, orderBy: { createdAt: "desc" } } } })
  const consent = customerId === null ? null : await db.consent.findFirst({ where: { customerId, channel: "marketing" }, orderBy: { id: "desc" } })
  return { name: row.name, phone: row.phone, email: row.email, linked: customerId !== null, addresses: row.addresses as unknown as Saved, favorites: row.favorites as unknown as Favorite[],
    passkeys: row.passkeys.map(p => ({ id: p.id, createdAt: p.createdAt.toISOString(), usedAt: p.usedAt?.toISOString() ?? null })),
    sessions: row.sessions.map(s => ({ id: s.hash.slice(0, 16), agent: s.agent, createdAt: s.createdAt.toISOString(), current: s.hash === hash })),
    benefits: customerId === null ? null : await benefitsOf(db, customerId), marketing: customerId === null ? null : !!consent?.granted }
}
export async function saveAccount(accountId: number, change: { name?: string; phone?: string; addresses?: Saved; favorites?: Favorite[] }) {
  await db.storeAccount.update({ where: { id: accountId }, data: { ...(change.name === undefined ? {} : { name: change.name.trim() }), ...(change.phone === undefined ? {} : { phone: phoneKey(change.phone) }),
    ...(change.addresses ? { addresses: change.addresses as unknown as Prisma.InputJsonValue } : {}), ...(change.favorites ? { favorites: change.favorites as unknown as Prisma.InputJsonValue } : {}) } })
}
export async function removePasskey(accountId: number, id: string) {
  const mail = await mailReady()
  await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "StoreAccount" WHERE id = ${accountId} FOR UPDATE`
    // The e-mail counts as a way in only while codes can be sent.
    const { email } = await tx.storeAccount.findUniqueOrThrow({ where: { id: accountId }, select: { email: true } })
    check(await tx.storePasskey.count({ where: { accountId, id: { not: id } } }) || email && mail, "Tenha outra chave ou um e-mail confirmado antes de remover esta, ou você perde o acesso.")
    await tx.storePasskey.deleteMany({ where: { accountId, id } })
  })
}
export async function setMarketing(session: Session, granted: boolean, policy: string) {
  check(session.customerId !== null, "Vincule seu cadastro primeiro.")
  await db.consent.create({ data: { customerId: session.customerId, channel: "marketing", granted, source: "store", policy, actor: "Cliente" } })
}
/** Everything the store keeps about the account, for the person who asks. */
export async function accountCopy(session: Session, orders: unknown) {
  const { passkeys: _p, sessions: _s, ...own } = await accountView(session)
  return { geradoEm: new Date().toISOString(), conta: own, pedidos: orders }
}
/** Ends the account and what only it held. Orders stay, as the restaurant's sales records, without the link to it. */
export async function closeAccount(accountId: number) {
  await db.$transaction(async tx => {
    await tx.onlineOrder.updateMany({ where: { accountId }, data: { accountId: null } })
    await forgetCodes(tx, [accountId])
    await tx.storeAccount.delete({ where: { id: accountId } })
  })
}

// ---- The code from the counter

export async function createLinkCode(who: By, customerId: number) {
  const code = Array.from({ length: 8 }, () => codeLetters[randomInt(codeLetters.length)]).join("")
  await db.$transaction(async tx => {
    const customer = await tx.customer.findUnique({ where: { id: customerId }, select: { mergedIntoId: true, anonymizedAt: true } })
    check(customer && customer.mergedIntoId === null && !customer.anonymizedAt, "Cliente não encontrado.")
    // One code at a time for each customer.
    await tx.storeLinkCode.deleteMany({ where: { customerId, usedAt: null } })
    await tx.storeLinkCode.create({ data: { hash: digest(code), customerId, actor: who.actor, expiresAt: new Date(Date.now() + codeMinutes * 60_000) } })
    await record(tx, who, "Código da loja online gerado", "Cliente #" + customerId)
  })
  return { code: code.slice(0, 4) + "-" + code.slice(4), minutes: codeMinutes }
}
/** Links a signed-in account to the profile. A profile linked before moves to this account: that is how access is recovered.
 * The e-mail of the account before does not come along: whoever still reads that mailbox would keep a way in. It becomes free to
 * be confirmed again. */
export async function useLinkCode(accountId: number, typed: string) {
  const hash = digest(typed.toUpperCase().replace(/[^A-Z0-9]/g, ""))
  await db.$transaction(async tx => {
    const used = await tx.storeLinkCode.updateMany({ where: { hash, usedAt: null, expiresAt: { gt: new Date() } }, data: { usedAt: new Date() } })
    if (!used.count) throw new StoreError("Código inválido ou vencido. Peça outro no balcão.", "code")
    const { customerId } = await tx.storeLinkCode.findUniqueOrThrow({ where: { hash } })
    const root = (await rootOf(tx, customerId))!
    // Also an account tied to a profile joined to this one.
    for (const before of await tx.storeAccount.findMany({ where: { customerId: { in: await family(tx, root) }, id: { not: accountId } } })) {
      const mine = await tx.storeAccount.findUniqueOrThrow({ where: { id: accountId } }), keep = (a: unknown, b: unknown) => ((a as unknown[]).length ? a : b) as Prisma.InputJsonValue
      await tx.storeSession.deleteMany({ where: { accountId: before.id } })
      await tx.onlineOrder.updateMany({ where: { accountId: before.id }, data: { accountId } })
      await forgetCodes(tx, [before.id])
      await tx.storeAccount.delete({ where: { id: before.id } })
      await tx.storeAccount.update({ where: { id: accountId }, data: { addresses: keep(mine.addresses, before.addresses), favorites: keep(mine.favorites, before.favorites) } })
    }
    await tx.storeAccount.update({ where: { id: accountId }, data: { customerId: root } })
  })
}
/** Staff cut an account off, as when a phone was lost. */
export async function unlink(who: By, customerId: number) {
  await db.$transaction(async tx => {
    const found = { customerId: { in: await family(tx, customerId) } }
    check(await tx.storeAccount.count({ where: found }), "Este cliente não tem conta vinculada.")
    await tx.storeSession.deleteMany({ where: { account: found } })
    await tx.storeAccount.updateMany({ where: found, data: { customerId: null } })
    await record(tx, who, "Conta da loja desvinculada", "Cliente #" + customerId)
  })
}
