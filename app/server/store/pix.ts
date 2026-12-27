import { randomUUID } from "node:crypto"
import type { Track } from "../../src/store/model.ts"
import { pixCode, pixKey } from "../../src/store/pix.ts"
import type { Prisma } from "../../generated/prisma/client.ts"
import { db } from "../db.ts"
import { printableOrder } from "../orders.ts"
import { refuseWhileCharging } from "../payments/charging.ts"
import { kitchenTickets } from "../printing/tickets.ts"
import { activeCourtesies, activeReceipts, courtesyTotal, fullyPaid, receiptSummary } from "../receipts.ts"
import { check, liveConfig, type By, type Tx } from "./state.ts"

/*
 * Pix to the restaurant's own key, paid after acceptance and before preparation: without a provider, or when it could not
 * make a code (charges.ts). What the customer says proves nothing. The order goes to the kitchen when the Caixa records the
 * money it saw in the bank.
 */

/**
 * Call in the transaction that recorded a payment or changed what the order still has to collect, with the order locked.
 * Starts an order that waited for its Pix: at once, or at its booked time.
 */
export async function startPaid(tx: Tx, orderId: string, who: { actor?: string; deviceId: string }, how: "Pix recebido" | "Pagamento recebido" | "Cortesia", now = Date.now()) {
  const order = await tx.order.findUnique({ where: { id: orderId }, include: { delivery: true, online: true } })
  if (!order?.awaitingPix || order.canceledAt || !order.online) return false
  // Moved to the door by an edit, or by chargeLater: the courier brings the money.
  const door = !!order.delivery && order.delivery.collection !== "prepaid"
  if (!door && !await fullyPaid(tx, orderId, order.total)) return false
  await start(tx, order, order.online, who, door ? "Cobrar na entrega" : how, now)
  return true
}
type Waiting = Prisma.OrderGetPayload<{ include: { delivery: true; online: true } }>
async function start(tx: Tx, order: Waiting, online: NonNullable<Waiting["online"]>, who: { actor?: string; deviceId: string }, how: string, now: number) {
  const orderId = order.id, d = online.details as { prep: number; travel: number }, minute = 60_000
  // The promised times were counted from the acceptance. The wait for the money moves them; a booked time only moves when it no longer fits.
  const from = online.slot ? Math.max(0, now + (d.prep + d.travel) * minute - +online.promisedAt) : Math.max(0, now - +(online.decidedAt ?? online.createdAt))
  const later = (time: Date) => new Date(+time + from), start = +later(online.promisedAt) - (d.prep + d.travel) * minute, heldUntil = online.slot && start > now + minute ? new Date(start) : null
  await tx.order.update({ where: { id: orderId }, data: { awaitingPix: false, heldUntil, promisedAt: later(order.promisedAt),
    ...(heldUntil ? {} : { events: { create: { actor: who.actor, deviceId: who.deviceId, fromStatus: order.status, toStatus: order.status } } }) } })
  if (order.delivery) await tx.delivery.update({ where: { orderId }, data: { arrival: later(order.delivery.arrival) } })
  await tx.onlineOrder.update({ where: { id: online.id }, data: { promisedAt: later(online.promisedAt) } })
  await tx.onlineEvent.create({ data: { onlineId: online.id, actor: who.actor ?? "", deviceId: who.deviceId, action: how } })
  if (!heldUntil) await kitchenTickets(tx, await printableOrder(tx, orderId))
}
/** Only a part arrived. The customer sees the code for the rest, with time to pay it, and the notice stops until they pay. */
export async function awaitRest(tx: Tx, orderId: string, now = Date.now()) {
  await tx.onlineOrder.updateMany({ where: { orderId, order: { awaitingPix: true } }, data: { pixSaidAt: null, payBy: new Date(now + 15 * 60_000) } })
}

/** The money did not come, or the customer prefers it so: charge at the door or the counter, and start. */
export async function chargeLater(orderId: string, revision: number, who: By, deliveryOnly = false) {
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`
    await refuseWhileCharging(tx, orderId)
    const order = await tx.order.findUnique({ where: { id: orderId }, include: { delivery: true, payments: activeReceipts } })
    check(order?.awaitingPix && !order.canceledAt && order.revision === revision, "Este pedido mudou. Atualize a lista.")
    check(!order.payments.length, "Parte deste pedido já foi recebida. Receba o restante no Caixa.")
    const job = order.delivery
    check(job || !deliveryOnly, "Receba pedidos do balcão no Caixa.")
    if (job?.collection === "prepaid") {
      const method = await tx.paymentMethod.findUnique({ where: { id: order.preferredMethod ?? "" } })
      check(method?.active && !method.archivedAt && method.delivery, "Esta forma de pagamento não é aceita na entrega. Mude o pagamento em Editar pedido.")
      await tx.delivery.update({ where: { orderId }, data: { collection: method.id, tendered: null, version: { increment: 1 },
        events: { create: { ...who, state: job.state, courierId: job.courierId, reason: "Pix não antecipado · cobrar na entrega" } } } })
    }
    const now = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: { delivery: true, online: true } })
    await start(tx, now, now.online!, who, job ? "Cobrar na entrega" : "Cobrar na retirada", Date.now())
  })
}

/** The customer says the Pix was made. It calls someone to look at the bank, and changes nothing else. */
export async function saidPaid(id: string) {
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "OnlineOrder" WHERE id = ${id} FOR UPDATE`
    const row = await tx.onlineOrder.findUnique({ where: { id }, include: { order: { select: { awaitingPix: true, canceledAt: true } } } })
    check(row?.order?.awaitingPix && !row.order.canceledAt, "Este pedido não espera mais um Pix.")
    if (row.pixSaidAt) return
    await tx.onlineOrder.update({ where: { id }, data: { pixSaidAt: new Date() } })
    await tx.onlineEvent.create({ data: { onlineId: id, actor: "Cliente", deviceId: "loja-online", action: "Avisou que pagou o Pix" } })
  })
}

/** What the customer pays now: the balance in force, to the key published now. */
export async function pixFor(row: { code: string; payBy: Date | null; pixSaidAt: Date | null; order: { id: string; total: Prisma.Decimal } }, now: number): Promise<NonNullable<Track["pix"]>> {
  const payments = await db.payment.findMany({ ...activeReceipts, where: { orderId: row.order.id, reversedAt: null } }), gifts = await db.courtesy.findMany({ ...activeCourtesies, where: { orderId: row.order.id, revokedAt: null } })
  const cents = Math.max(0, row.order.total.minus(receiptSummary(payments).collected).minus(courtesyTotal(gifts)).times(100).toNumber()), pix = (await liveConfig())?.config.pix, found = pix && pixKey(pix.key)
  const open = !!found && cents > 0 && !!row.payBy && (!!row.pixSaidAt || +row.payBy > now)
  return { cents, code: open ? pixCode({ key: found.key, name: pix.name, city: pix.city, cents, reference: row.code }) : null, name: pix?.name ?? "", payBy: (row.payBy ?? new Date(now)).toISOString(), said: !!row.pixSaidAt, automatic: false, preparing: false }
}

/** Call in the transaction of the correction, whose approval this carries out. */
export async function returnPix(tx: Tx, chargeId: string, amount: Prisma.Decimal, correctionId: number | null, who: By) {
  return tx.pixRefund.create({ data: { chargeId, key: randomUUID(), amount, correctionId, approvedBy: who.actor, deviceId: who.deviceId, checkAt: new Date() } })
}
