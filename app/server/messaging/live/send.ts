import type { WaOutbound } from "../../../generated/prisma/client.ts"
import { db } from "../../db.ts"
import type { Deps } from "./agent.ts"
import type { LiveConfig } from "./config.ts"
import { expireApprovals, readStopped, settle, undelivered } from "./inbox.ts"
import { checkAccount, lookupMessage, sendMessage } from "./provider.ts"
import { noticeOf, stillTrue } from "./orderNotices.ts"
import { stillPayable } from "./payments.ts"
import { inviteId, invitesOpen, withLink } from "./storeSession.ts"
import type { Choice } from "./words.ts"

const minute = 60_000
/** The provider remembers a key for 24 hours. After this, trying it again could deliver twice. */
const sameKeyFor = 23 * 60 * minute
const waits = [5_000, 15_000, minute, 5 * minute, 15 * minute]
/** A sending cut by a crash or a power failure is picked up again after this. */
const leaseMs = minute

type Job = { row: WaOutbound; phone: string }
/** Marks the next message as being sent, before the provider hears of it. */
function claim(config: LiveConfig, now: number) {
  return db.$transaction(async (tx): Promise<Job | "none" | "again" | "stopped" | "limit"> => {
    // Asked again here: checking the account may have taken a while.
    if (await readStopped(tx)) return "stopped"
    // One at a time in each chat, in the order they were written. The chat is taken first, as everywhere, and another
    // process skips the ones this one holds.
    const [next] = await tx.$queryRaw<{ id: number }[]>`SELECT o.id FROM "WaOutbound" o JOIN "WaChat" c ON c.id = o."chatId"
      WHERE o.state IN ('queued', 'uncertain', 'sending') AND o.due <= ${new Date(now)} AND c.account = ${config.account}
        AND NOT EXISTS (SELECT FROM "WaOutbound" p WHERE p."chatId" = o."chatId" AND p.id < o.id AND p.state IN ('queued', 'uncertain', 'sending') AND p.due IS NOT NULL)
      ORDER BY o.id LIMIT 1 FOR UPDATE OF c SKIP LOCKED`
    if (!next) return "none"
    // Read again now that nobody else can change it.
    const row = await tx.waOutbound.findUnique({ where: { id: next.id }, include: { chat: true } })
    if (!row || !row.due || +row.due > now || !["queued", "uncertain", "sending"].includes(row.state)) return "again"
    const { chat } = row
    const end = async (state: "failed" | "uncertain" | "canceled", problem: string) => {
      await tx.waOutbound.update({ where: { id: row.id }, data: { state, problem, due: null } })
      if (state !== "canceled") await undelivered(tx, chat.id, row.kind)
      return "again" as const
    }
    const tried = row.attempts > 0
    // The customer asked for silence, or somebody of the team is talking. A second try is still a message.
    const quiet = chat.mutedAt && row.kind !== "staff" ? "O atendente nunca responde este contato" : chat.withdrawnAt && row.kind !== "staff" ? "O cliente pediu para parar" : (row.kind === "agent" && chat.state !== "agent") || (row.kind === "handoff" && chat.state === "human") ? "Atendimento passou para a equipe" : ""
    if (quiet) return end(tried ? "uncertain" : "canceled", tried ? quiet + ". Confira no celular se chegou." : quiet)
    if (!tried && noticeOf(row.key) && !await stillTrue(tx, row.key)) return end("canceled", "O pedido mudou antes do aviso")
    if (!tried && row.key.startsWith("primos:pay:") && !await stillPayable(tx, row.key, now)) return end("canceled", "O pagamento não está mais aberto")
    const invite = inviteId(row.key)
    if (!tried && invite && !await invitesOpen(tx, invite, now)) return end("canceled", "O link não vale mais")
    if (row.sealed && withLink(row) === null) return end(tried ? "uncertain" : "failed", "Não deu para ler o link desta mensagem")
    if (tried && (now > +row.firstTryAt! + sameKeyFor || row.attempts > waits.length || (now > +row.expiresAt && row.kind !== "order"))) return end("uncertain", "Sem confirmação. Confira no celular se chegou.")
    if (!tried && now > +row.expiresAt) return end("failed", "Venceu antes de ser enviada")
    if (config.phones && !config.phones.has(chat.phone)) return end("canceled", "Número fora dos atendidos")
    if (!tried && await tx.waOutbound.count({ where: { firstTryAt: { gt: new Date(now - 24 * 60 * minute) } } }) >= config.dailySends) {
      await tx.waOutbound.update({ where: { id: row.id }, data: { due: new Date(now + minute) } })
      return "limit"
    }
    const claimed = await tx.waOutbound.update({ where: { id: row.id }, data: { state: "sending", attempts: { increment: 1 }, firstTryAt: row.firstTryAt ?? new Date(now), due: new Date(now + leaseMs) } })
    return { row: claimed, phone: chat.phone }
  })
}

// Never inside a transaction that holds a chat: the emergency stop takes this row first and the chats after it.
const sendProblem = (text: string, now: number) => db.waState.updateMany({ where: { id: 1, sendProblem: { not: text } }, data: { sendProblem: text, sendProblemAt: text ? new Date(now) : null } })

let verified: { of: string; at: number } | undefined
export const forgetVerified = () => { verified = undefined }
/** Nothing leaves for an account that was not checked in this run. */
async function ready(config: LiveConfig, deps: Deps) {
  const of = JSON.stringify([config.sendKey, config.profile, config.account, config.phones && [...config.phones]]), now = deps.now()
  if (verified?.of === of && now - verified.at < 30 * minute) return true
  const result = await checkAccount(config, deps.signal, deps.fetch)
  if (result.ok) {
    verified = { of, at: now }
    await db.waState.update({ where: { id: 1 }, data: { sendProblem: "", sendProblemAt: null, account: "active" } })
    return true
  }
  // An account already checked keeps working through a short failure of the provider's own pages.
  if (!result.sure && verified?.of === of && now - verified.at < 6 * 60 * minute) return true
  await db.waState.update({ where: { id: 1 }, data: { sendProblem: result.problem, sendProblemAt: new Date(now) } })
  return false
}

/** Sends what is due. True when something changed on the screens. */
export async function sendDue(deps: Deps, limit = 20) {
  let changed = await expireApprovals(deps.now())
  for (let i = 0; i < limit && !deps.signal.aborted; i++) {
    const config = await deps.read(), now = deps.now()
    if (!config || (await db.waState.findUniqueOrThrow({ where: { id: 1 } })).stopped) return changed
    if (!await db.waOutbound.count({ where: { state: { in: ["queued", "uncertain", "sending"] }, due: { lte: new Date(now) } } })) break
    if (!await ready(config, deps)) return true
    const job = await claim(config, now)
    if (job === "none" || job === "stopped") break
    changed = true
    if (job === "limit") await sendProblem("Limite de envios em 24 horas atingido", now)
    if (job === "again" || job === "limit") continue
    const { row, phone } = job, result = await sendMessage(config, { key: row.key, to: phone, body: withLink(row)!, choices: (row.choices as Choice[] | null) ?? [] }, deps.signal, deps.fetch), at = deps.now()
    await db.$transaction(async tx => {
      if (result.state === "accepted") {
        await settle(tx, { id: row.id }, "accepted", "", result.id)
        // Asked about later if no notice of delivery comes.
        await tx.waOutbound.updateMany({ where: { id: row.id, state: "accepted" }, data: { due: new Date(at + 2 * minute) } })
        await tx.waOutbound.updateMany({ where: { id: row.id, providerId: null }, data: { providerId: result.id } })
      } else if (result.state === "refused") await settle(tx, { id: row.id }, "failed", result.problem)
      else {
        // A notice of delivery may have come first, and then there is nothing to try again.
        const wait = result.state === "wait" ? result.after : waits[Math.min(row.attempts, waits.length) - 1]
        await tx.waOutbound.updateMany({ where: { id: row.id, state: "sending" }, data: result.state === "wait"
          ? { state: row.attempts > 1 ? "uncertain" : "queued", attempts: { decrement: 1 }, due: new Date(at + wait), ...(row.attempts > 1 ? {} : { firstTryAt: null }) }
          : { state: "uncertain", due: new Date(at + wait) } })
      }
    })
    if (result.state === "accepted") await sendProblem("", at)
    if (result.state === "wait" && result.problem) { await sendProblem(result.problem, at); forgetVerified(); break }
  }
  return changed
}

/** Asks what became of messages the provider took and never spoke of again. */
export async function askAbout(deps: Deps) {
  const config = await deps.read(), now = deps.now()
  if (!config) return false
  let changed = false
  for (const row of await db.waOutbound.findMany({ where: { state: { in: ["accepted", "held"] }, providerId: { not: null }, due: { lte: new Date(now) }, chat: { account: config.account } }, orderBy: { due: "asc" }, take: 5 })) {
    const status = await lookupMessage(config, row.providerId!, deps.signal, deps.fetch)
    if (status === "sent" || status === "delivered" || status === "read") changed = await db.$transaction(tx => settle(tx, { id: row.id }, status)) || changed
    else if (status === "failed" || status === "cancelled") changed = await db.$transaction(tx => settle(tx, { id: row.id }, "failed", "Recusada pelo WhatsApp")) || changed
    // After an hour it stays as accepted, which never claims that it arrived.
    else await db.waOutbound.updateMany({ where: { id: row.id, state: row.state }, data: { due: now - +row.createdAt > 60 * minute ? null : new Date(now + 5 * minute) } })
  }
  return changed
}
