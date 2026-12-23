import { createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto"
import { phoneKey } from "../../src/customers.ts"
import type { EmailAttempt } from "../../src/store/model.ts"
import { db } from "../db.ts"
import { turn } from "./limits.ts"
import { MailError, mailSetup, sendMail } from "./mail.ts"
import { check, digest, liveConfig, StoreError, type Tx } from "./state.ts"

/*
 * Sign-in by a code sent to the customer's e-mail: a way in on any device, and after a lost phone (owner request, 2026-12-23).
 * Asking for a code never looks for an account, so neither the answer nor its time tells whether one exists. Only whoever
 * reads the mailbox finds out. A code works only with the secret of the browser that asked.
 */
export const mailMinutes = 10, tryLimit = 5
const hour = 3_600_000, day = 24 * hour, waitSeconds = 60
/** Codes for one address, and requests from one visitor: in an hour and in a day. */
export const addressLimit = [4, 8] as const, visitorLimit = [10, 20] as const
/** A third of the day's codes at most in one hour, so a flood does not end them all at once. */
export const hourShare = (limit: number) => Math.max(10, Math.ceil(limit / 3))

const mailLock = 7_301_961
/** Requests, confirmations and changes of address go one at a time, so counting and uniqueness hold. Taken before any row. */
export const lockMail = (tx: Tx) => tx.$executeRaw`SELECT pg_advisory_xact_lock(${mailLock}::bigint)`

const salt = randomBytes(32)
/** Neighbouring IPv6 addresses belong to one connection. Kept only as a digest that means nothing after a restart. */
function visitorKey(visitor: string) {
  const address = visitor.replace(/^::ffff:(?=\d+\.)/i, "")
  let network = address
  if (address.includes(":")) {
    const [head, tail] = address.toLowerCase().split("::"), left = head ? head.split(":") : [], right = tail ? tail.split(":") : []
    const groups = tail === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right]
    network = groups.slice(0, 4).map(g => g.replace(/^0+(?=.)/, "")).join(":")
  }
  return createHmac("sha256", salt).update(network).digest("hex")
}
const seal = (attempt: string, code: string) => createHmac("sha256", attempt).update(code).digest("hex")

/** Codes past their time lose the address, and after a day the row goes too. */
export async function clearCodes(tx: Tx | typeof db, now = new Date()) {
  await tx.storeEmailCode.deleteMany({ where: { createdAt: { lt: new Date(+now - day) } } })
  await tx.storeEmailCode.updateMany({ where: { email: { not: null }, expiresAt: { lt: now } }, data: { email: null } })
}

/** Sends a code to a normalized address. With an account, to add or change its address; without one, to sign in. */
export async function askCode(email: string, visitor: string, accountId?: number): Promise<EmailAttempt> {
  const setup = await mailSetup()
  check(setup, "A entrada por e-mail não está disponível agora.")
  const attempt = randomBytes(24).toString("base64url"), code = String(randomInt(1_000_000)).padStart(6, "0"), id = digest(attempt), about = digest(email), from = visitorKey(visitor)
  await turn(() => db.$transaction(async tx => {
    await lockMail(tx)
    const now = new Date(), since = (ms: number) => ({ gt: new Date(+now - ms) })
    await clearCodes(tx, now)
    const count = (ms: number, where: object) => tx.storeEmailCode.count({ where: { createdAt: since(ms), ...where } })
    if (!(process.env.PRIMOS_TEST === "1" && process.env.PRIMOS_STORE_UNLIMITED === "1"))
      check(await count(hour, { visitor: from }) < visitorLimit[0] && await count(day, { visitor: from }) < visitorLimit[1], "Muitos pedidos de código. Tente de novo mais tarde.", "slow")
    const mine = { about, failed: false }
    check(!await count(waitSeconds * 1_000, mine), "Um código acabou de ser enviado para este e-mail. Aguarde um minuto para pedir outro.", "slow")
    check(await count(hour, mine) < addressLimit[0] && await count(day, mine) < addressLimit[1], "Muitos códigos para este e-mail. Tente de novo mais tarde.", "slow")
    check(await count(hour, { failed: false }) < hourShare(setup.limit) && await count(day, { failed: false }) < setup.limit, "Não é possível enviar mais códigos agora. Tente mais tarde ou peça sem conta.", "slow")
    await tx.storeEmailCode.create({ data: { id, codeHash: seal(attempt, code), email, about, visitor: from, accountId, change: accountId !== undefined, createdAt: now, expiresAt: new Date(+now + mailMinutes * 60_000) } })
  }))
  const store = (await liveConfig())?.config.name || "Loja online"
  try {
    await sendMail({ to: email, subject: `${code} é o seu código`, text: `${store}\n\nSeu código ${accountId === undefined ? "para entrar" : "para confirmar este e-mail"}: ${code}\n\nVale ${mailMinutes} minutos, só no aparelho em que foi pedido.\nNão passe este código a ninguém. O restaurante nunca pede.\nSe não foi você que pediu, ignore esta mensagem.\n` }, setup, store, id)
  } catch (error) {
    const known = error instanceof MailError ? error : new MailError("unexpected", { sent: true })
    console.error("Store mail:", known.message)
    // Certainly not sent: it does not count against the address. If nobody knows, it does, and the code is dropped all the same.
    await db.storeEmailCode.updateMany({ where: { id }, data: { failed: !known.sent, usedAt: new Date(), email: null } })
    // A bad key or an unverified domain is for the restaurant to solve, not the customer.
    throw new StoreError(/^40[13] /.test(known.message) ? "O envio de códigos está com problema no restaurante. Peça sem conta e avise o restaurante." : known.quota ? "O limite de e-mails de hoje acabou. Tente amanhã ou peça sem conta." : known.sent ? "O envio do código falhou. Tente de novo em um minuto ou peça sem conta." : "Não foi possível enviar o código para este e-mail. Confira o endereço ou peça sem conta.", "mail")
  }
  return { attempt, minutes: mailMinutes, again: waitSeconds }
}

/** Confirms a code. Without an account for the address, asks for a name first and the same code still works. */
export async function confirmCode(attempt: string, code: string, person: { name: string; phone: string }, signedIn?: number): Promise<{ accountId: number; change: boolean } | null> {
  const id = digest(attempt), over = () => new StoreError("Código vencido ou já usado. Peça outro.", "expired")
  // Counted before it is checked, in one statement, so tries sent together cannot pass the limit.
  const [row] = await turn(() => db.$queryRaw<{ codeHash: string; tries: number }[]>`UPDATE "StoreEmailCode" SET tries = tries + 1
    WHERE id = ${id} AND "usedAt" IS NULL AND NOT failed AND email IS NOT NULL AND "expiresAt" > now() AND tries < ${tryLimit} RETURNING "codeHash", tries`)
  if (!row) throw over()
  if (!timingSafeEqual(Buffer.from(row.codeHash, "hex"), Buffer.from(seal(attempt, code), "hex")))
    throw row.tries < tryLimit ? new StoreError("Código incorreto. Confira e tente de novo.", "code") : new StoreError("Código incorreto. Peça outro.", "expired")
  return turn(() => db.$transaction(async tx => {
    await lockMail(tx)
    const held = await tx.storeEmailCode.findFirst({ where: { id, usedAt: null, email: { not: null } } })
    if (!held) throw over()
    const email = held.email!, owner = await tx.storeAccount.findUnique({ where: { email } }), use = () => tx.storeEmailCode.update({ where: { id }, data: { usedAt: new Date(), email: null } })
    if (held.change) {
      check(held.accountId !== null && held.accountId === signedIn, "Entre na sua conta de novo e peça outro código.", "signin")
      check(!owner || owner.id === signedIn, "Este e-mail já é usado em outra conta. Entre com ele ou use outro.", "used")
      await use()
      await tx.storeAccount.update({ where: { id: signedIn }, data: { email } })
      return { accountId: held.accountId, change: true }
    }
    const name = person.name.trim()
    // The mailbox was proven, so the tries start over for the step that brings the name.
    if (!owner && name.length < 2) { await tx.storeEmailCode.update({ where: { id }, data: { tries: 0 } }); return null }
    check(!owner?.closedAt, "Esta conta foi encerrada.")
    await use()
    return { accountId: owner?.id ?? (await tx.storeAccount.create({ data: { name, phone: phoneKey(person.phone), email } })).id, change: false }
  }))
}
/** Codes on their way to change the address end too, or one could bring it back. */
export async function removeEmail(accountId: number) {
  await db.$transaction(async tx => {
    await lockMail(tx)
    await tx.storeEmailCode.updateMany({ where: { accountId, change: true, usedAt: null }, data: { usedAt: new Date(), email: null } })
    await tx.$queryRaw`SELECT id FROM "StoreAccount" WHERE id = ${accountId} FOR UPDATE`
    check(await tx.storePasskey.count({ where: { accountId } }), "Crie uma chave de acesso antes de remover o e-mail, ou você perde o acesso.")
    await tx.storeAccount.update({ where: { id: accountId }, data: { email: null } })
  })
}
