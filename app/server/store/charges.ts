import { randomUUID } from "node:crypto"
import { Prisma, type PixCharge } from "../../generated/prisma/client.ts"
import type { PixReturn } from "../../src/store/admin.ts"
import type { Track } from "../../src/store/model.ts"
import { syncOrder } from "../crm/settle.ts"
import { db } from "../db.ts"
import { ordersChanged } from "../live.ts"
import { printableOrder } from "../orders.ts"
import { machineNoticed } from "../payments/machines.ts"
import { mercadoPago } from "../payments/mercadoPago.ts"
import { chargeOnce, ProviderDeclined, type Charge, type Notice, type PaymentProvider } from "../payments/provider.ts"
import { chooseMethod, recordPayment } from "../payments/record.ts"
import { receiptTicket } from "../printing/tickets.ts"
import { settingValues } from "../settings.ts"
import { setProvider } from "./ahead.ts"
import { acceptAutomatically, toRestaurant, withoutProvider } from "./orders.ts"
import { publicOrigin } from "./origin.ts"
import { returnPix } from "./pix.ts"
import { check, complete, record, StoreError, type By, type Tx } from "./state.ts"

/*
 * Pix and cards through a payment provider, paid while ordering (owner decisions, 2026-12-24). The request reaches staff
 * already paid, accepting it records the money, and money for a request that was not accepted goes back by itself.
 *
 * Every charge and refund is a row here before the provider hears of it, so a power cut or a lost answer is only asked about
 * again. What the provider answers to a lookup is the only thing that says money arrived. A Pix whose code cannot be made
 * goes on without the provider: the restaurant accepts first, and the Caixa confirms the money sent to its own key (pix.ts).
 */
const second = 1_000, minute = 60 * second
export const providerActor = "Mercado Pago", device = "mercado-pago"
/** Without an answer for this long, a code or page is given up. */
const patience = 45 * second
const late = { extra: "Pago mais de uma vez ou fora de hora", refunded: "Pago e devolvido pelo Mercado Pago", disputed: "Contestado no banco do cliente", restored: "Pago antes de restaurar uma cópia" } as const

type Link = { provider: PaymentProvider; /** Notices arrive, so asking can be rare. */ notices: boolean }
/** Null without a key. Whatever the switches say, what is open is followed to its end. */
async function connection(): Promise<Link | null> {
  const { MERCADO_PAGO_TOKEN: token, MERCADO_PAGO_EMAIL: email = "", MERCADO_PAGO_SECRET: secret, MERCADO_PAGO_PIX: on } = await settingValues()
  setProvider({ cards: !!token && !!email, pix: !!token && !!email && on === "on" })
  return token ? { provider: mercadoPago({ token, email, secret }), notices: !!secret } : null
}

/** Call after the settings change, so the store offers at once what is now possible. */
export const syncProvider = async () => { await connection() }

type Shown = Pick<PixCharge, "card" | "state" | "review" | "url" | "payload" | "cancelAsked">
/** What the customer sees while the request is not paid: the code, or the way to the card page. */
export function payNow(row: { totalCents: number; payBy: Date | null; charges: Shown[] }, now: number): NonNullable<Track["pix"]> {
  const [charge] = row.charges, time = !!row.payBy && +row.payBy > now, ready = charge?.state === "waiting" && !charge.cancelAsked
  const about = { cents: row.totalCents, payBy: (row.payBy ?? new Date(now)).toISOString(), said: false, name: "", automatic: true }
  if (!charge?.card) return { ...about, code: ready && time ? charge.payload : null, preparing: time && charge?.state === "creating" }
  const state = charge.review ? "review" as const : !time ? "over" as const : charge.state === "refused" ? "refused" as const : charge.state === "failed" || charge.state === "expired" ? "failed" as const : ready && charge.url ? "open" as const : "preparing" as const
  return { ...about, code: null, preparing: false, card: { state, url: state === "open" ? charge.url : null } }
}

const later = (attempts: number, now: number) => new Date(now + Math.min(30 * minute, 5 * second * 2 ** Math.min(attempts, 10)))
const cents = (value: Prisma.Decimal) => value.times(100).toNumber(), reais = (value: Prisma.Decimal) => "R$ " + value.toFixed(2).replace(".", ",")
/** Every change of a charge, and every answer to a request, holds this row. */
const lockOnline = (tx: Tx, id: string) => tx.$queryRaw`SELECT id FROM "OnlineOrder" WHERE id = ${id} FOR UPDATE`
const event = (tx: Tx, onlineId: string, action: string, detail = "", actor = providerActor) => tx.onlineEvent.create({ data: { onlineId, actor, deviceId: device, action, detail } })

/** Writes down the charge, in the transaction that saved the request. Sending it comes after. */
export const openCharge = (tx: Tx, online: { id: string; totalCents: number; payBy: Date }, card: boolean, now: number) => tx.pixCharge.create({ data: { id: randomUUID(), onlineId: online.id, card, amount: new Prisma.Decimal(online.totalCents).div(100),
  // The provider's shortest term is half an hour. The page hides it when the restaurant's own ends.
  expiresAt: new Date(Math.max(now + 30 * minute, +online.payBy + 5 * minute)), checkAt: new Date(now) } })
/** Another card page, after the last one was refused, failed or ended. */
export async function tryAgain(onlineId: string, now = Date.now()) {
  await db.$transaction(async tx => {
    await lockOnline(tx, onlineId)
    const row = await tx.onlineOrder.findUnique({ where: { id: onlineId }, include: { charges: { orderBy: { createdAt: "desc" } } } }), [last] = row?.charges ?? []
    check(row?.state === "paying" && row.payBy && +row.payBy > now && last?.card, "Este pedido não espera mais um pagamento.")
    check(["refused", "failed", "expired"].includes(last.state), "O pagamento anterior ainda está aberto. Atualize a página.")
    check(row.charges.length < 8, "Muitas tentativas. Fale com o restaurante.")
    // The old page must not take money while the new one is open.
    await tx.pixCharge.update({ where: { id: last.id }, data: { cancelAsked: true, checkAt: new Date(now) } })
    await openCharge(tx, { ...row, payBy: row.payBy }, true, now)
  })
  await pixStep()
}

/** Codes and pages nobody should pay any more: the customer gave up, or the time ended. */
async function giveUp(now: number) {
  for (const { id, onlineId } of await db.pixCharge.findMany({ where: { OR: [{ state: { in: ["creating", "waiting"] } }, { state: "refused", card: true, checkAt: { not: null } }], cancelAsked: false }, select: { id: true, onlineId: true } })) await db.$transaction(async tx => {
    await lockOnline(tx, onlineId)
    const row = await tx.pixCharge.findUniqueOrThrow({ where: { id }, include: { online: true } }), { online } = row
    if (row.cancelAsked || !["creating", "waiting", "refused"].includes(row.state)) return
    // A little after the end, for whoever was already in the bank's app.
    if (online.state === "paying" && !!online.payBy && +online.payBy + 2 * minute > now) return
    await tx.pixCharge.update({ where: { id }, data: { cancelAsked: true, checkAt: new Date(now), ...(row.state === "creating" ? { state: "failed" as const } : {}) } })
  })
}

/** What the provider answered. Null and "unknown" both mean that nobody can tell yet. */
async function apply({ id, onlineId }: Pick<PixCharge, "id" | "onlineId">, answer: Charge | null, link: Link, now: number) {
  return db.$transaction(async tx => {
    await lockOnline(tx, onlineId)
    const row = await tx.pixCharge.findUniqueOrThrow({ where: { id }, include: { online: true } }), set = (data: Prisma.PixChargeUncheckedUpdateInput) => tx.pixCharge.update({ where: { id }, data })
    if (row.state === "confirmed") {
      if (!answer?.disputed || row.problem === late.disputed) return false
      await set({ problem: late.disputed })
      return true
    }
    const starting = row.state === "creating"
    /** The code or page was not made. A card can be tried again; a Pix has the restaurant's own key. */
    const notMade = async () => {
      await event(tx, row.onlineId, row.card ? "Página do cartão não criada" : "Código Pix não criado", row.card || row.online.totem ? "O cliente pode tentar de novo" : "O Pix vai para a chave do restaurante, depois do aceite")
      // At the Totem the customer chooses again, or pays at the counter.
      if (!row.card && !row.online.totem && row.online.state === "paying") { await withoutProvider(tx, row.online); await toRestaurant(tx, row.online, now) }
    }
    // An answer about another amount or operation says nothing about this one.
    const sure = answer && answer.state !== "unknown" && answer.key === id && answer.amountCents === cents(row.amount) ? answer : null
    if (!sure || (sure.state === "waiting" && !sure.review && (row.card ? !row.url && !sure.url : !row.payload && !sure.payload))) {
      const attempts = row.attempts + 1, gone = starting && now - +row.createdAt >= patience, over = row.state === "failed" && +row.expiresAt < now
      await set({ attempts, checkAt: over ? null : gone ? new Date(now) : starting ? new Date(now + 10 * second) : later(attempts, now), ...(gone ? { state: "failed", cancelAsked: true } : {}) })
      if (gone) await notMade()
      return gone
    }
    const known = { externalId: sure.id, externalPayment: sure.reference ?? row.externalPayment, attempts: 0, review: !!sure.review && sure.state === "waiting" }
    if (sure.state === "waiting") {
      // One that came too late stays "failed": it is only there to be canceled.
      await set({ ...known, payload: sure.payload ?? row.payload, url: sure.url ?? row.url, ...(starting ? { state: "waiting" } : {}), ...(row.cancelAsked ? { attempts: row.attempts + 1 } : {}),
        checkAt: row.cancelAsked ? later(row.attempts + 1, now) : new Date(now + (sure.review ? 300 : link.notices ? 60 : 20) * second) })
      return starting || known.review !== row.review
    }
    if (sure.state === "refused" && row.card) {
      // The provider's page may still accept another card, so it is followed until its time ends.
      const first = row.state !== "refused"
      await set({ ...known, state: "refused", checkAt: +row.expiresAt > now ? new Date(now + minute) : null })
      if (first) await event(tx, row.onlineId, "Cartão recusado", reais(row.amount))
      return first
    }
    if (sure.state !== "confirmed") {
      await set({ ...known, state: sure.state as "refused" | "canceled" | "expired", checkAt: null })
      if (sure.state === "refused" && starting) await notMade()
      return true
    }
    await settle(tx, row, sure, known, now)
    return true
  }, { timeout: 20_000, maxWait: 15_000 })
}

/** Money that arrived. It takes the request to the restaurant, or goes back when nobody accepted, or waits for a person. */
async function settle(tx: Tx, row: Prisma.PixChargeGetPayload<{ include: { online: true } }>, answer: Charge, known: object, now: number) {
  const { online } = row, problem = answer.disputed ? late.disputed : answer.refundedCents ? late.refunded
    // What a copy brought back may have been accepted, or given back, after it was made.
    : online.decidedBy === restored ? late.restored
    // Already paid, by another page or on the way without the provider.
    : ["submitted", "accepted"].includes(online.state) ? late.extra : null
  await tx.pixCharge.update({ where: { id: row.id }, data: { ...known, state: "confirmed", confirmedAt: new Date(Math.min(now, Date.parse(answer.confirmedAt!))), checkAt: null, problem } })
  if (problem) return void await event(tx, online.id, "Pagamento para devolver", problem + " · " + reais(row.amount))
  await event(tx, online.id, row.card ? "Cartão aprovado" : "Pix confirmado", reais(row.amount))
  if (online.state === "paying") await toRestaurant(tx, online, now)
  else await returnUnaccepted(tx, online.id, { actor: providerActor, deviceId: device })
}

/** Restores write this name on the requests they end. */
const restored = "restauração"
/** Money that waits for the restaurant's answer. */
const unanswered = { state: "confirmed", paymentId: null, problem: null, refunds: { none: {} } } satisfies Prisma.PixChargeWhereInput
/** Money for a request nobody accepted goes back whole. Not accepting it is the decision, so nobody approves it again. Call with the request locked. */
export async function returnUnaccepted(tx: Tx, onlineId: string, who: By) {
  for (const charge of await tx.pixCharge.findMany({ where: { onlineId, ...unanswered } })) {
    await returnPix(tx, charge.id, charge.amount, null, who)
    await event(tx, onlineId, "Devolução enviada", reais(charge.amount), who.actor)
  }
}
/** The confirmed payment of a request, or null. */
export const paidAhead = (tx: Tx, onlineId: string) => tx.pixCharge.findFirst({ where: { onlineId, ...unanswered }, orderBy: { confirmedAt: "asc" } })
/** Records it for the order just created, in the same transaction, so an accepted order is never unpaid. */
export async function recordAhead(tx: Tx, order: { id: string; customerId?: number }, charge: PixCharge, method: string) {
  const chosen = await chooseMethod(tx, { method, confirmed: true }, { login: "", planned: true, online: true })
  const payment = await recordPayment(tx, { orderId: order.id, customer: order.customerId ?? null }, chosen, { shiftId: null, actor: null, deviceId: device, amount: charge.amount, tendered: charge.amount, paidAt: charge.confirmedAt! })
  await tx.pixCharge.update({ where: { id: charge.id }, data: { orderId: order.id, paymentId: payment.id } })
  await syncOrder(tx, order.id, { actor: providerActor, deviceId: device })
  await receiptTicket(tx, await printableOrder(tx, order.id), payment)
}

async function ask({ provider, notices }: Link, now: number) {
  let changed = false
  for (const row of await db.pixCharge.findMany({ where: { checkAt: { lte: new Date(now) } }, orderBy: { checkAt: "asc" }, take: 20, include: { online: { select: { code: true, storeVersion: true, totem: true } } } })) {
    const { id } = row, external = row.externalId ?? undefined
    let answer: Charge | null = null
    try {
      if (row.state === "creating") {
        // The terms of the version the customer agreed to, so a repeat of the same request never differs.
        const installments = row.card ? complete((await db.storeVersion.findUnique({ where: { version: row.online.storeVersion } }))?.config).card.installments : 1, origin = row.online.totem ? null : publicOrigin()
        answer = await chargeOnce(provider, { key: id, orderNumber: row.online.code, amountCents: cents(row.amount), method: row.card ? "card" : "pix", minutes: (+row.expiresAt - +row.createdAt) / minute, ...(row.card ? { card: { installments, ...(origin ? { back: origin + "/pedido?volta=1" } : {}) } } : {}) })
      } else {
        answer = await provider.find(id, external)
        if (row.cancelAsked && answer?.state === "waiting") answer = await provider.cancel(id, external ?? answer.id)
      }
    } catch (error) { if (!(error instanceof ProviderDeclined)) console.error("Online charge:", error instanceof Error ? error.message : "") }
    // One that cannot be written down must not hold the others.
    try { if (!await apply(row, answer, { provider, notices }, now)) continue } catch (error) {
      console.error("Online charge not recorded:", error instanceof Error ? error.name : "")
      await db.pixCharge.update({ where: { id }, data: { checkAt: new Date(now + minute) } })
      continue
    }
    changed = true
    // The time to answer, or the automatic rule, starts when the money is there or will not come this way.
    if ((await db.onlineOrder.findUnique({ where: { id: row.onlineId }, select: { state: true } }))?.state === "submitted") await acceptAutomatically(row.onlineId, now)
  }
  return changed
}

/**
 * Sends approved refunds. It looks first, so one already made is never made again. The provider only tells the total
 * returned, so another refund of the same charge that may have arrived counts too: its money must not pass for this one.
 */
async function giveBack(link: Link, now: number) {
  let changed = false
  for (const row of await db.pixRefund.findMany({ where: { state: "pending", checkAt: { lte: new Date(now) } }, orderBy: { id: "asc" }, take: 20, include: { charge: { include: { refunds: true } } } })) {
    const { charge } = row, external = charge.externalId ?? undefined, amount = cents(row.amount)
    let state: "confirmed" | "refused" | undefined
    try {
      const before = charge.refunds.filter(r => r.id !== row.id && (["confirmed", "manual"].includes(r.state) || (["pending", "review"].includes(r.state) && (r.id < row.id || r.attempts > 0)))).reduce((sum, r) => sum + cents(r.amount), 0), seen = await link.provider.find(charge.id, external)
      if (!seen) throw new Error("Charge not found")
      if ((seen.refundedCents ?? 0) >= before + amount) state = "confirmed"
      else if ((await link.provider.refund(row.key, charge.id, amount, external)).state === "confirmed") state = "confirmed"
    } catch (error) {
      if (error instanceof ProviderDeclined) state = "refused"
      else console.error("Online refund:", error instanceof Error ? error.message : "")
    }
    changed = await db.$transaction(async tx => {
      // Someone may have settled it by hand meanwhile.
      const { count } = await tx.pixRefund.updateMany({ where: { id: row.id, state: "pending", key: row.key }, data: state ? { state, checkAt: null, attempts: { increment: 1 }, ...(state === "confirmed" ? { finishedAt: new Date(now) } : {}) } : { attempts: { increment: 1 }, checkAt: later(row.attempts + 1, now) } })
      if (count && state) await event(tx, charge.onlineId, state === "confirmed" ? charge.card ? "Cartão devolvido" : "Pix devolvido" : "Devolução recusada", reais(row.amount))
      return count > 0 && (!!state || row.attempts + 1 === stuck)
    }) || changed
  }
  return changed
}
/** After this many unanswered attempts, staff are told. */
const stuck = 4

let current: Promise<boolean> | undefined
/** One round at a time. Whoever asks meanwhile gets the next one, which sees what they changed. */
export async function pixStep(now?: number): Promise<boolean> {
  while (current) await current.catch(() => false)
  current = (async () => {
    const link = await connection()
    if (!link) return false
    const at = now ?? Date.now()
    let finished = false
    await giveUp(at)
    const asked = await ask(link, at)
    // Paid at the Totem and not yet an order, after a fault or a power cut.
    for (const { id } of await db.onlineOrder.findMany({ where: { totem: true, state: "submitted", deadline: { gt: new Date(at) } }, select: { id: true } })) finished = await acceptAutomatically(id, at) || finished
    const returned = await giveBack(link, at)
    return asked || finished || returned
  })()
  try { return await current } finally { current = undefined }
}
/** In the background, telling every screen what changed. */
export const pixSoon = () => void pixStep().then(changed => { if (changed) ordersChanged() }).catch(error => console.error("Online payments:", error instanceof Error ? error.name : ""))

/** A notice from the provider. Its signature proves only which operation to look up, and the lookup decides. */
export async function noticed(notice: Notice) {
  const link = await connection(), id = link?.provider.notice?.(notice)
  if (!id) return false
  const { count } = await db.pixCharge.updateMany({ where: { externalId: { equals: id, mode: "insensitive" } }, data: { checkAt: new Date() } })
  if (count) pixSoon()
  else await machineNoticed(id)
  return true
}
/** The customer came back from the bank or the card page. That proves nothing, so the provider is asked at once. */
export async function cameBack(onlineId: string) {
  const { count } = await db.pixCharge.updateMany({ where: { onlineId, state: { in: ["waiting", "refused"] }, checkAt: { not: null } }, data: { checkAt: new Date() } })
  if (count) await pixStep()
  return count > 0
}

/** Someone is standing at the Totem: asked every few seconds instead of at the usual pace. */
export async function hurry(onlineId: string, now = Date.now()) {
  const { count } = await db.pixCharge.updateMany({ where: { onlineId, state: { in: ["waiting", "refused"] }, checkAt: { gt: new Date(now) }, updatedAt: { lt: new Date(now - 4 * second) } }, data: { checkAt: new Date(now) } })
  if (count) pixSoon()
}

/** Whether money for this order would go back through the provider. */
export const paidOnline = async (orderId: string) => await db.payment.count({ where: { orderId, reversedAt: null, charge: { isNot: null } } }) > 0
export const wasDisputed = (problem: string | null) => problem === late.disputed
/** Being sent for too long. Someone should look. */
export const unansweredRefund = (r: { state: string; attempts: number; createdAt: Date }, now: number) => r.state === "pending" && (r.attempts >= stuck || +r.createdAt < now - 10 * minute)
/** What the provider says about a charge now, only to be shown. Null when it knows no such charge. */
export async function lookUp(id: string): Promise<Charge | null> {
  const link = await connection(), row = await db.pixCharge.findUniqueOrThrow({ where: { id }, select: { externalId: true } })
  check(link, "Salve o access token em Integrações → Mercado Pago para conferir.")
  try { return await link.provider.find(id, row.externalId ?? undefined) } catch (error) {
    if (error instanceof ProviderDeclined) return null
    console.error("Online payment check:", error instanceof Error ? error.message : "")
    throw new StoreError("O Mercado Pago não respondeu. Confira a internet e tente de novo.")
  }
}
const sendable = (problem: string | null) => problem === late.extra || problem === late.restored
/** What someone who may refund still has to look at. */
export async function pixReturns(now = Date.now()): Promise<PixReturn[]> {
  const from = { order: { select: { number: true, customer: true } }, online: { select: { code: true, details: true } } }
  const about = (c: { order: { number: string; customer: string } | null; online: { code: string; details: Prisma.JsonValue } }) => c.order ? { number: "#" + c.order.number, customer: c.order.customer } : { number: c.online.code, customer: (c.online.details as { name?: string }).name || "Sem nome" }
  const charges = await db.pixCharge.findMany({ where: { problem: { not: null }, refunds: { none: { correctionId: null } } }, orderBy: { confirmedAt: "asc" }, take: 100, include: from })
  const refunds = await db.pixRefund.findMany({ where: { OR: [{ state: { in: ["refused", "review"] } }, { state: "pending", OR: [{ attempts: { gte: stuck } }, { createdAt: { lt: new Date(now - 10 * minute) } }] }] }, orderBy: { id: "asc" }, take: 100, include: { charge: { include: from } } })
  const texts = { refused: "O Mercado Pago recusou a devolução", review: "Confira no Mercado Pago se já foi devolvido", pending: "Devolução sem resposta do Mercado Pago" } as const
  return [...charges.map(c => ({ kind: "charge" as const, id: c.id, ...about(c), cents: cents(c.amount), reason: c.problem!, at: (c.confirmedAt ?? c.createdAt).toISOString(), reference: c.externalPayment, send: sendable(c.problem) })),
    ...refunds.map(r => ({ kind: "refund" as const, id: String(r.id), ...about(r.charge), cents: cents(r.amount), reason: texts[r.state as keyof typeof texts], at: r.createdAt.toISOString(), reference: r.charge.externalPayment, send: r.state !== "pending" }))]
}
export const pixReturnCount = async () => (await pixReturns()).length

/** The decision of someone who may refund: send it back through the provider, or state that it was already settled outside. */
export async function decideReturn({ kind, id, send }: { kind: "charge" | "refund"; id: string; send: boolean }, who: By) {
  await db.$transaction(async tx => {
    const found = kind === "charge" ? await tx.pixCharge.findUnique({ where: { id } }) : (await tx.pixRefund.findUnique({ where: { id: Number(id) }, include: { charge: true } }))?.charge
    check(found, "Devolução não encontrada. Atualize a tela.")
    await lockOnline(tx, found.onlineId)
    const online = await tx.onlineOrder.findUniqueOrThrow({ where: { id: found.onlineId }, select: { code: true, order: { select: { number: true } } } }), changed = "Esta devolução mudou. Atualize a tela."
    let amount = found.amount
    if (kind === "charge") {
      const charge = await tx.pixCharge.findUniqueOrThrow({ where: { id }, include: { refunds: true } })
      check(charge.problem && !charge.refunds.some(r => r.correctionId === null), changed)
      check(!send || sendable(charge.problem), "Este valor não pode ser devolvido por aqui.")
      const row = await returnPix(tx, id, charge.amount, null, who)
      if (!send) await tx.pixRefund.update({ where: { id: row.id }, data: { state: "manual", checkAt: null, finishedAt: new Date() } })
    } else {
      const row = await tx.pixRefund.findUniqueOrThrow({ where: { id: Number(id) } })
      amount = row.amount
      check(row.state !== "confirmed" && row.state !== "manual" && !(send && row.state === "pending"), changed)
      // Only a clear refusal frees a new key. Any other attempt may have reached the provider, which must recognize it.
      await tx.pixRefund.update({ where: { id: row.id }, data: send ? { state: "pending", attempts: 0, checkAt: new Date(), createdAt: new Date(), approvedBy: who.actor, deviceId: who.deviceId, ...(row.state === "refused" ? { key: randomUUID() } : {}) } : { state: "manual", checkAt: null, finishedAt: new Date(), approvedBy: who.actor, deviceId: who.deviceId } })
    }
    await record(tx, who, send ? "Devolução aprovada" : "Pagamento resolvido fora do Primos", online.order ? "#" + online.order.number : online.code, reais(amount))
    await event(tx, found.onlineId, send ? "Devolução aprovada" : "Pagamento resolvido fora do Primos", reais(amount), who.actor)
  })
}
