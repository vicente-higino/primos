import { randomUUID } from "node:crypto"
import { Prisma, type PixCharge } from "../../generated/prisma/client.ts"
import type { PixReturn } from "../../src/store/admin.ts"
import type { Track } from "../../src/store/model.ts"
import { pixCode, pixKey } from "../../src/store/pix.ts"
import { totalWith } from "../crm/pricing.ts"
import { flagMethod, syncOrder } from "../crm/settle.ts"
import { db } from "../db.ts"
import { ordersChanged } from "../live.ts"
import { printableOrder } from "../orders.ts"
import { mercadoPago } from "../payments/mercadoPago.ts"
import { chargeOnce, ProviderDeclined, type Charge, type Notice, type PaymentProvider } from "../payments/provider.ts"
import { chooseMethod, recordPayment } from "../payments/record.ts"
import { receiptTicket } from "../printing/tickets.ts"
import { activeCourtesies, activeReceipts, courtesyTotal, receiptSummary } from "../receipts.ts"
import { settingValues } from "../settings.ts"
import { setCardsReady } from "./cards.ts"
import { publicOrigin } from "./origin.ts"
import { acceptAutomatically, toRestaurant } from "./orders.ts"
import { awaitRest, returnPix, startPaid } from "./pix.ts"
import { check, complete, liveConfig, record, type By, type Tx } from "./state.ts"

/*
 * Pix and cards confirmed by a provider (owner decisions, 2026-12-24). Every charge and refund is a row here before the provider hears
 * of it, so a power cut or a lost answer is only asked about again. What the provider answers to a lookup is the only thing
 * that releases the kitchen. Without a certain answer the order waits for a person, as it does without a provider.
 *
 * A Pix is paid after the restaurant accepts. A card is paid before: the request reaches staff already paid, accepting it
 * records the money, and money for a request that was not accepted goes back by itself (owner decision, 2026-12-24).
 */
const second = 1_000, minute = 60 * second
export const providerActor = "Mercado Pago", device = "mercado-pago"
/** Without an answer for this long, the customer gets the restaurant's own key instead. */
const patience = 45 * second
const late = { canceled: "Pago depois do cancelamento", extra: "Pago mais de uma vez ou fora de hora", refunded: "Pago e devolvido pelo Mercado Pago", disputed: "Contestado no banco do cliente", restored: "Pago antes de restaurar uma cópia" } as const

type Link = { provider: PaymentProvider; /** New Pix codes are made. */ on: boolean; /** Notices arrive, so asking can be rare. */ notices: boolean }
/** Null without a key. With a key and the switch off, what is open is still followed to its end. */
async function connection(): Promise<Link | null> {
  const { MERCADO_PAGO_TOKEN: token, MERCADO_PAGO_EMAIL: email = "", MERCADO_PAGO_SECRET: secret, MERCADO_PAGO_PIX: on } = await settingValues()
  setCardsReady(!!token && !!email)
  return token ? { provider: mercadoPago({ token, email, secret }), on: on === "on" && !!email, notices: !!secret } : null
}
export const pixOnline = async () => !!(await connection())?.on

/** What the customer pays now: the balance in force, with the provider's code or, without one, to the key published now. Never both at once. */
export async function pixFor(row: { code: string; payBy: Date | null; pixSaidAt: Date | null; order: { id: string; total: Prisma.Decimal } }, now: number): Promise<NonNullable<Track["pix"]>> {
  const payments = await db.payment.findMany({ ...activeReceipts, where: { orderId: row.order.id, reversedAt: null } }), gifts = await db.courtesy.findMany({ ...activeCourtesies, where: { orderId: row.order.id, revokedAt: null } })
  const cents = Math.max(0, row.order.total.minus(receiptSummary(payments).collected).minus(courtesyTotal(gifts)).times(100).toNumber()), pix = (await liveConfig())?.config.pix, found = pix && pixKey(pix.key)
  const time = !!row.payBy && +row.payBy > now, open = !!found && cents > 0 && !!row.payBy && (!!row.pixSaidAt || time), about = { cents, payBy: (row.payBy ?? new Date(now)).toISOString(), said: !!row.pixSaidAt }
  const charge = await db.pixCharge.findFirst({ where: { orderId: row.order.id }, orderBy: { createdAt: "desc" } }), live = !!charge && ["creating", "waiting"].includes(charge.state)
  // While a provider's code can still be paid the restaurant's key stays out of sight, or one order could be paid twice.
  if (live || (time && charge?.state !== "refused" && charge?.state !== "failed" && await pixOnline())) {
    const usable = charge?.state === "waiting" && !charge.cancelAsked && charge.amount.times(100).toNumber() === cents && time
    return { ...about, code: usable ? charge.payload : null, name: "", automatic: usable, preparing: !usable && time && cents > 0 }
  }
  return { cents, code: open ? pixCode({ key: found.key, name: pix.name, city: pix.city, cents, reference: row.code }) : null, name: pix?.name ?? "", payBy: (row.payBy ?? new Date(now)).toISOString(), said: !!row.pixSaidAt, automatic: false, preparing: false }
}

/** What the customer sees while the card is not paid. */
export function cardFor(row: { totalCents: number; payBy: Date | null; charges: Pick<PixCharge, "state" | "review" | "url" | "cancelAsked">[] }, now: number): NonNullable<Track["pix"]> {
  const [charge] = row.charges, time = !!row.payBy && +row.payBy > now
  const state = charge?.review ? "review" as const : !time ? "over" as const : charge?.state === "refused" ? "refused" as const : charge?.state === "failed" || charge?.state === "expired" ? "failed" as const : charge?.state === "waiting" && charge.url && !charge.cancelAsked ? "open" as const : "preparing" as const
  return { cents: row.totalCents, payBy: (row.payBy ?? new Date(now)).toISOString(), said: false, code: null, name: "", automatic: true, preparing: false, card: { state, url: state === "open" ? charge.url : null } }
}

const later = (attempts: number, now: number) => new Date(now + Math.min(30 * minute, 5 * second * 2 ** Math.min(attempts, 10)))
const cents = (value: Prisma.Decimal) => value.times(100).toNumber(), reais = (value: Prisma.Decimal) => "R$ " + value.toFixed(2).replace(".", ",")
const lockOrder = (tx: Tx, id: string) => tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${id} FOR UPDATE`
const lockOnline = (tx: Tx, id: string) => tx.$queryRaw`SELECT id FROM "OnlineOrder" WHERE id = ${id} FOR UPDATE`
const event = (tx: Tx, onlineId: string, action: string, detail = "", actor = providerActor) => tx.onlineEvent.create({ data: { onlineId, actor, deviceId: device, action, detail } })
async function dueOf(tx: Tx, order: { id: string; total: Prisma.Decimal }) {
  const payments = await tx.payment.findMany({ ...activeReceipts, where: { orderId: order.id, reversedAt: null } }), gifts = await tx.courtesy.findMany({ ...activeCourtesies, where: { orderId: order.id, revokedAt: null } })
  return order.total.minus(receiptSummary(payments).collected).minus(courtesyTotal(gifts))
}

/** Writes down the charge of a card, in the transaction that saved the request. */
export const openCard = (tx: Tx, online: { id: string; totalCents: number; payBy: Date }, now: number) => tx.pixCharge.create({ data: { id: randomUUID(), onlineId: online.id, card: true, amount: new Prisma.Decimal(online.totalCents).div(100),
  // The provider's shortest term is half an hour. The page closes when the restaurant's own ends.
  expiresAt: new Date(Math.max(now + 30 * minute, +online.payBy + 5 * minute)), checkAt: new Date(now) } })
/** Another card page, after the last one was refused, failed or ended. */
export async function tryAgain(onlineId: string, now = Date.now()) {
  await db.$transaction(async tx => {
    await lockOnline(tx, onlineId)
    const row = await tx.onlineOrder.findUnique({ where: { id: onlineId }, include: { charges: { orderBy: { createdAt: "desc" } } } }), [last] = row?.charges ?? []
    check(row?.state === "paying" && row.payBy && +row.payBy > now, "Este pedido não espera mais um pagamento.")
    check(last && ["refused", "failed", "expired"].includes(last.state), "O pagamento anterior ainda está aberto. Atualize a página.")
    check(row.charges.length < 8, "Muitas tentativas. Fale com o restaurante.")
    // The old page must not take money while the new one is open.
    await tx.pixCharge.update({ where: { id: last.id }, data: { cancelAsked: true, checkAt: new Date(now) } })
    await openCard(tx, { ...row, payBy: row.payBy }, now)
  })
  await pixStep()
}
/** Writes down one charge for each order that waits for its Pix and has none. Sending it comes after, outside the transaction. A refused one goes back to the restaurant's own key. */
const ended = ["creating", "waiting", "refused", "failed"]
async function open(now: number) {
  const waiting = await db.order.findMany({ where: { awaitingPix: true, canceledAt: null, online: { payBy: { gt: new Date(now) } } }, select: { id: true } })
  for (const { id } of waiting) await db.$transaction(async tx => {
    await lockOrder(tx, id)
    const order = await tx.order.findUnique({ where: { id }, include: { online: true, charges: true } }), online = order?.online
    if (!order?.awaitingPix || order.canceledAt || !online?.payBy || +online.payBy <= now || order.charges.some(c => c.problem || ended.includes(c.state))) return
    const amount = await dueOf(tx, order)
    if (amount.gt(0)) await tx.pixCharge.create({ data: { id: randomUUID(), orderId: id, onlineId: online.id, amount, expiresAt: new Date(Math.max(now + 30 * minute, +online.payBy + 5 * minute)), checkAt: new Date(now) } })
  })
}

/** Codes nobody should pay any more: the order was canceled, changed, paid another way, or its time ended. */
async function giveUp(now: number) {
  for (const { id, orderId, onlineId, card } of await db.pixCharge.findMany({ where: { OR: [{ state: { in: ["creating", "waiting"] } }, { state: "refused", card: true, checkAt: { not: null } }], cancelAsked: false }, select: { id: true, orderId: true, onlineId: true, card: true } })) await db.$transaction(async tx => {
    await (card ? lockOnline(tx, onlineId) : lockOrder(tx, orderId!))
    const row = await tx.pixCharge.findUniqueOrThrow({ where: { id }, include: { order: true, online: true } }), { order, online } = row
    if (row.cancelAsked || !["creating", "waiting", "refused"].includes(row.state)) return
    // A little after the end, for whoever was already in the bank's app.
    const time = !!online.payBy && +online.payBy + 2 * minute > now
    if (time && (card ? online.state === "paying" : order!.awaitingPix && !order!.canceledAt && (await dueOf(tx, order!)).equals(row.amount))) return
    await tx.pixCharge.update({ where: { id }, data: { cancelAsked: true, checkAt: new Date(now), ...(row.state === "creating" ? { state: "failed" as const } : {}) } })
  })
}

/** What the provider answered. Null and "unknown" both mean that nobody can tell yet. */
async function apply({ id, orderId, onlineId, card }: Pick<PixCharge, "id" | "orderId" | "onlineId" | "card">, answer: Charge | null, link: Link, now: number) {
  return db.$transaction(async tx => {
    await (card ? lockOnline(tx, onlineId) : lockOrder(tx, orderId!))
    const row = await tx.pixCharge.findUniqueOrThrow({ where: { id }, include: { order: true, online: true } }), set = (data: Prisma.PixChargeUncheckedUpdateInput) => tx.pixCharge.update({ where: { id }, data })
    if (row.state === "confirmed") {
      if (!answer?.disputed || row.problem === late.disputed) return false
      await set({ problem: late.disputed })
      return true
    }
    // An answer about another amount or operation says nothing about this one.
    const sure = answer && answer.state !== "unknown" && answer.key === id && answer.amountCents === cents(row.amount) ? answer : null
    if (!sure || (sure.state === "waiting" && !sure.review && (row.card ? !row.url && !sure.url : !row.payload && !sure.payload))) {
      const attempts = row.attempts + 1, gone = row.state === "creating" && now - +row.createdAt >= patience, over = row.state === "failed" && +row.expiresAt < now
      await set({ attempts, checkAt: over ? null : gone ? new Date(now) : row.state === "creating" ? new Date(now + 10 * second) : later(attempts, now), ...(gone ? { state: "failed", cancelAsked: true } : {}) })
      if (gone) await event(tx, row.online.id, row.card ? "Página do cartão não criada" : "Código Pix não criado", row.card ? "O cliente pode tentar de novo" : "O cliente recebe a chave do restaurante")
      return gone
    }
    const known = { externalId: sure.id, externalPayment: sure.reference ?? row.externalPayment, attempts: 0, review: !!sure.review && sure.state === "waiting" }
    if (sure.state === "waiting") {
      // One that came too late stays "failed": it is only there to be canceled.
      const shown = row.state === "creating"
      await set({ ...known, payload: sure.payload ?? row.payload, url: sure.url ?? row.url, ...(shown ? { state: "waiting" } : {}), ...(row.cancelAsked ? { attempts: row.attempts + 1 } : {}),
        checkAt: row.cancelAsked ? later(row.attempts + 1, now) : new Date(now + (sure.review ? 300 : link.notices ? 60 : 20) * second) })
      return shown || known.review !== row.review
    }
    if (sure.state === "refused" && row.card) {
      // The provider's page may still accept another card, so it is followed until its time ends.
      const first = row.state !== "refused"
      await set({ ...known, state: "refused", checkAt: +row.expiresAt > now ? new Date(now + minute) : null })
      if (first) await event(tx, row.online.id, "Cartão recusado", reais(row.amount))
      return first
    }
    if (sure.state !== "confirmed") {
      await set({ ...known, state: sure.state as "refused" | "canceled" | "expired", checkAt: null })
      if (sure.state === "refused") await event(tx, row.online.id, "Código Pix recusado", "O cliente recebe a chave do restaurante")
      return true
    }
    await settle(tx, row, sure, known, now)
    return true
  }, { timeout: 20_000, maxWait: 15_000 })
}

type Row = Prisma.PixChargeGetPayload<{ include: { order: true; online: true } }>
/** Money that arrived. It pays for the order that waits for it, and otherwise is left for a person to give back. */
async function settle(tx: Tx, row: Row, answer: Charge, known: object, now: number) {
  const { order, online } = row, confirmedAt = new Date(Math.min(now, Date.parse(answer.confirmedAt!)))
  const done = (data: Prisma.PixChargeUncheckedUpdateInput) => tx.pixCharge.update({ where: { id: row.id }, data: { ...known, state: "confirmed", confirmedAt, checkAt: null, ...data } })
  const problem = async (text: string) => { await done({ problem: text }); await event(tx, online.id, "Pagamento para devolver", text + " · " + reais(row.amount)) }
  if (answer.disputed) return problem(late.disputed)
  if (answer.refundedCents) return problem(late.refunded)
  if (row.card) {
    await done({})
    // What a copy brought back may have been accepted, or given back, after it was made.
    if (online.decidedBy === restored) return problem(late.restored)
    if (online.state === "paying") { await event(tx, online.id, "Cartão aprovado", reais(row.amount)); return toRestaurant(tx, online, now) }
    // Paid on a second page. The first payment stands.
    if (["submitted", "accepted"].includes(online.state)) return problem(late.extra)
    return void await returnUnaccepted(tx, online.id, { actor: providerActor, deviceId: device })
  }
  if (!order) return problem(late.extra)
  // Someone saw it in the bank and recorded it in the Caixa first. It is the same money, so it is not recorded, or given back, again.
  const hand = await tx.payment.findFirst({ where: { orderId: order.id, reversedAt: null, category: "pix", amount: row.amount, shiftId: { not: null }, charge: null, refunds: { none: {} }, paidAt: { gte: row.createdAt } }, orderBy: { id: "asc" } })
  if (hand) { await done({ paymentId: hand.id }); return void await event(tx, online.id, "Pagamento confirmado", "Já registrado no Caixa") }
  if (order.canceledAt) return problem(late.canceled)
  if (!order.awaitingPix || (await dueOf(tx, order)).lt(row.amount)) return problem(late.extra)
  const who = { deviceId: device }, method = order.preferredMethod ?? "pix"
  const chosen = await chooseMethod(tx, { method, confirmed: true }, { login: "", planned: true, online: true }), other = await totalWith(tx, order.id, method)
  const payment = await recordPayment(tx, { orderId: order.id, customer: order.customerId }, chosen, { shiftId: null, actor: null, deviceId: device, amount: row.amount, tendered: row.amount, paidAt: confirmedAt })
  await done({ paymentId: payment.id })
  if (other !== null) await flagMethod(tx, order.id, method)
  await syncOrder(tx, order.id, { actor: providerActor, deviceId: device })
  if (!await startPaid(tx, order.id, who, "Pix recebido", now)) await awaitRest(tx, order.id, now)
  await receiptTicket(tx, await printableOrder(tx, order.id), payment)
}

/** Restores write this name on the requests they end. */
const restored = "restauração"
/** Money for a request nobody accepted goes back whole. Not accepting it is the decision, so nobody approves it again. Call with the request locked. */
export async function returnUnaccepted(tx: Tx, onlineId: string, who: By) {
  for (const charge of await tx.pixCharge.findMany({ where: { onlineId, card: true, state: "confirmed", paymentId: null, problem: null, refunds: { none: {} } } })) {
    await returnPix(tx, charge.id, charge.amount, null, who)
    await event(tx, onlineId, "Devolução enviada", reais(charge.amount), who.actor)
  }
}
/** The approved payment of a request, or null. */
export const paidCard = (tx: Tx, onlineId: string) => tx.pixCharge.findFirst({ where: { onlineId, card: true, state: "confirmed", paymentId: null, problem: null, refunds: { none: {} } }, orderBy: { confirmedAt: "asc" } })
/** Records it for the order just created, in the same transaction, so an accepted order is never unpaid. */
export async function recordCard(tx: Tx, order: { id: string; customerId?: number }, charge: PixCharge, method: string) {
  const chosen = await chooseMethod(tx, { method, confirmed: true }, { login: "", planned: true, online: true })
  const payment = await recordPayment(tx, { orderId: order.id, customer: order.customerId ?? null }, chosen, { shiftId: null, actor: null, deviceId: device, amount: charge.amount, tendered: charge.amount, paidAt: charge.confirmedAt! })
  await tx.pixCharge.update({ where: { id: charge.id }, data: { orderId: order.id, paymentId: payment.id } })
  await syncOrder(tx, order.id, { actor: providerActor, deviceId: device })
  await receiptTicket(tx, await printableOrder(tx, order.id), payment)
}

async function ask(link: Link, now: number) {
  let changed = false
  for (const row of await db.pixCharge.findMany({ where: { checkAt: { lte: new Date(now) } }, orderBy: { checkAt: "asc" }, take: 20, include: { online: { select: { code: true, storeVersion: true } } } })) {
    const { id, provider } = { id: row.id, provider: link.provider }, external = row.externalId ?? undefined
    let answer: Charge | null = null
    try {
      // The terms of the version the customer agreed to, so a repeat of the same request never differs.
      const terms = row.card && row.state === "creating" ? complete((await db.storeVersion.findUnique({ where: { version: row.online.storeVersion } }))?.config).card.installments : 1, origin = publicOrigin()
      if (row.state === "creating") answer = await chargeOnce(provider, { ...(row.card ? { card: { installments: terms, ...(origin ? { back: origin + "/pedido?volta=1" } : {}) } } : {}), key: id, orderNumber: row.online.code, amountCents: cents(row.amount), method: "pix", minutes: (+row.expiresAt - +row.createdAt) / minute })
      else {
        answer = await provider.find(id, external)
        if (row.cancelAsked && answer?.state === "waiting") answer = await provider.cancel(id, external ?? answer.id)
      }
    } catch (error) { if (!(error instanceof ProviderDeclined)) console.error("Pix charge:", error instanceof Error ? error.message : "") }
    try { changed = await apply(row, answer, link, now) || changed
      // The time to answer, or the automatic rule, starts when the money is there.
      if (row.card && answer?.state === "confirmed") await acceptAutomatically(row.onlineId, now) } catch (error) {
      // The money is there and could not be recorded, such as with a method no longer registered. Someone must look.
      console.error("Pix not recorded:", error instanceof Error ? error.name : "")
      await db.pixCharge.update({ where: { id }, data: { checkAt: new Date(now + minute) } })
      if (answer?.state === "confirmed") changed = (await db.onlineOrder.updateMany({ where: { id: row.onlineId, orderId: { not: null }, pixSaidAt: null }, data: { pixSaidAt: new Date(now) } })).count > 0 || changed
    }
  }
  return changed
}

/** Sends approved refunds. It looks first, so one already made is never made again. */
async function giveBack(link: Link, now: number) {
  let changed = false
  for (const row of await db.pixRefund.findMany({ where: { state: "pending", checkAt: { lte: new Date(now) } }, orderBy: { id: "asc" }, take: 20, include: { charge: { include: { refunds: true } } } })) {
    const { charge } = row, external = charge.externalId ?? undefined, amount = cents(row.amount)
    let state: "confirmed" | "refused" | undefined
    try {
      const before = charge.refunds.filter(r => r.id !== row.id && ["confirmed", "manual"].includes(r.state)).reduce((sum, r) => sum + cents(r.amount), 0), seen = await link.provider.find(charge.id, external)
      if (!seen) throw new Error("Charge not found")
      if ((seen.refundedCents ?? 0) >= before + amount) state = "confirmed"
      else if ((await link.provider.refund(row.key, charge.id, amount, external)).state === "confirmed") state = "confirmed"
    } catch (error) {
      if (error instanceof ProviderDeclined) state = "refused"
      else console.error("Pix refund:", error instanceof Error ? error.message : "")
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
    if (link.on) await open(at)
    await giveUp(at)
    const asked = await ask(link, at), returned = await giveBack(link, at)
    return asked || returned
  })()
  try { return await current } finally { current = undefined }
}
/** In the background, telling every screen what changed. */
export const pixSoon = () => void pixStep().then(changed => { if (changed) ordersChanged() }).catch(error => console.error("Pix step:", error instanceof Error ? error.name : ""))

/** A notice from the provider. Its signature proves only which operation to look up, and the lookup decides. */
export async function noticed(notice: Notice) {
  const link = await connection(), id = link?.provider.notice?.(notice)
  if (!id) return false
  const { count } = await db.pixCharge.updateMany({ where: { externalId: { equals: id, mode: "insensitive" } }, data: { checkAt: new Date() } })
  if (count) pixSoon()
  return true
}
/** The customer came back from the card page. What they bring with them proves nothing, so the provider is asked at once. */
export async function cameBack(onlineId: string) {
  const { count } = await db.pixCharge.updateMany({ where: { onlineId, card: true, state: { in: ["waiting", "refused"] }, checkAt: { not: null } }, data: { checkAt: new Date() } })
  if (count) await pixStep()
  return count > 0
}
/** Someone wants to know now. */
export async function checkNow(orderId: string) {
  check(await connection(), "O Mercado Pago não está configurado neste computador.")
  await db.pixCharge.updateMany({ where: { orderId, state: { in: ["creating", "waiting"] } }, data: { checkAt: new Date() } })
  await pixStep()
}

/** Whether money for this order would go back through the provider. */
export const paidOnline = async (orderId: string) => await db.payment.count({ where: { orderId, reversedAt: null, charge: { isNot: null } } }) > 0
const sendable = (problem: string | null) => problem === late.canceled || problem === late.extra || problem === late.restored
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
    await (found.orderId ? lockOrder(tx, found.orderId) : lockOnline(tx, found.onlineId))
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
