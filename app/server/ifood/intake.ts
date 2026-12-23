import { randomUUID } from "node:crypto"
import { Prisma } from "../../generated/prisma/client.ts"
import type { MarketplaceOrder } from "../../generated/prisma/client.ts"
import { quote } from "../../src/areas.ts"
import type { NewRestaurantOrder } from "../../src/domain.ts"
import { changedParts, itemNotes, linkKey, reviewItem, type ItemPick, type MarketDetails, type MarketInbox } from "../../src/marketplace.ts"
import { prepMinutes } from "../../src/recipes.ts"
import { kitchenDelay } from "../../src/times.ts"
import { ticketStations } from "../../src/kitchen.ts"
import { deliveryPlan } from "../areas.ts"
import { db } from "../db.ts"
import { kitchenLoad } from "../load.ts"
import { currentMenu, MenuConflict, Shortage } from "../menu.ts"
import { CorrectionError, correctOrder, insert, priceOrder, printableOrder } from "../orders.ts"
import { kitchenTickets } from "../printing/tickets.ts"
import { receiptSummary, activeReceipts } from "../receipts.ts"
import { reserve, unavailableIngredients } from "../stock.ts"
import { requestCancel } from "./outbox.ts"
import { marketDetails, marketDispute, marketSettlement, type MarketplaceProvider, type ProviderEvent } from "./provider.ts"

type Tx = Prisma.TransactionClient
type Actor = { actor: string; deviceId: string }
export class MarketplaceError extends Error {}

const reais = (cents: number) => new Prisma.Decimal(cents).div(100)
const iFood: Actor = { actor: "iFood", deviceId: "ifood" }

/** Apply one provider event. Every step can run again safely; the event is recorded last. */
export async function receive(event: ProviderEvent, provider: MarketplaceProvider) {
  if (await db.marketplaceEvent.findUnique({ where: { id: event.id } })) return false
  if (event.code === "PLACED") await placed(event.orderId, provider)
  else if (event.code === "CANCELLED") await canceled(event.orderId)
  else if (event.code === "CANCEL_REFUSED") await cancelRefused(event.orderId)
  else if (event.code === "CHANGED") await changed(event.orderId, provider)
  else if (event.code === "DISPUTE") await disputed(event.orderId, event.data)
  else if (event.code === "DISPUTE_SETTLED") await settled(event.orderId, event.data)
  await db.marketplaceEvent.createMany({ data: [{ id: event.id, code: event.code, externalId: event.orderId }], skipDuplicates: true })
  return true
}

async function placed(id: string, provider: MarketplaceProvider) {
  // A repeated PLACED must never create a second order.
  if (await db.marketplaceOrder.findUnique({ where: { id } })) return
  const parsed = marketDetails.safeParse(await provider.order(id))
  const data = parsed.success
    ? { id, displayId: parsed.data.displayId, details: parsed.data, deadline: new Date(parsed.data.deadline) }
    : { id, displayId: id.slice(0, 8), state: "unreadable" as const, deadline: new Date(Date.now() + 8 * 60_000),
      issue: "Dados não reconhecidos. Confira este pedido no Gestor de Pedidos do iFood." }
  await db.marketplaceOrder.createMany({ data: [data], skipDuplicates: true })
}

async function canceled(id: string) {
  const row = await db.marketplaceOrder.findUnique({ where: { id } })
  if (!row) return
  // Waits for an acceptance in progress, then reads the order it created.
  const { orderId } = await db.marketplaceOrder.update({ where: { id }, data: { state: "canceled", issue: null, changed: false } })
  await db.marketplaceUpdate.deleteMany({ where: { externalId: id, status: "pending" } })
  if (!orderId) return
  for (let attempt = 1; ; attempt++) {
    const order = await db.order.findUniqueOrThrow({ where: { id: orderId } })
    if (order.canceledAt) return
    if (order.status === "completed") return report(id, "Cancelado no iFood depois de concluído.")
    try { return await cancelLocal(orderId, "Cancelado no iFood", iFood) }
    catch (error) {
      if (!(error instanceof CorrectionError)) throw error
      // The kitchen or a courier may have moved the order meanwhile, so read it again before asking staff.
      if (attempt === 3) return report(id, "Cancelado no iFood. Resolva a entrega ou o recebimento e cancele o pedido.")
    }
  }
}

/** Where an order waits when it is valid at iFood and has no local order in progress. */
async function waitingState(tx: Tx, externalId: string) {
  return await tx.marketplaceUpdate.count({ where: { externalId, kind: "confirm" } }) ? "reopened" as const : "placed" as const
}

/** iFood kept an order the restaurant asked to cancel. Staff have to make it again or ask again. */
export async function cancelRefused(id: string) {
  await db.$transaction(async tx => {
    if (!await tx.marketplaceOrder.findUnique({ where: { id } })) return
    const row = await lockOrder(tx, id)
    if (row.state !== "canceling") return
    const last = await tx.marketplaceUpdate.findFirst({ where: { externalId: id, kind: "cancel" }, orderBy: { id: "desc" } })
    if (last) await tx.marketplaceUpdate.update({ where: { id: last.id }, data: { status: "failed" } })
    await tx.marketplaceOrder.update({ where: { id }, data: { state: await waitingState(tx, id),
      issue: "O iFood recusou o cancelamento. O pedido continua valendo." } })
  })
}

/** Read an order again after iFood changed it. Work already in the kitchen is never altered without staff. */
async function changed(id: string, provider: MarketplaceProvider) {
  if (!await db.marketplaceOrder.findUnique({ where: { id } })) return placed(id, provider)
  const parsed = marketDetails.safeParse(await provider.order(id))
  await db.$transaction(async tx => {
    const row = await lockOrder(tx, id)
    if (row.state === "canceled") return
    if (!parsed.success) {
      const waiting = row.state === "placed" || row.state === "reopened"
      await tx.marketplaceOrder.update({ where: { id }, data: { ...(waiting ? { state: "unreadable" } : {}),
        issue: "Alterado no iFood, dados não reconhecidos. Confira no Gestor de Pedidos do iFood." } })
      return
    }
    const before = row.details as unknown as MarketDetails | null
    const parts = before ? changedParts(before, parsed.data) : []
    if (!parts.length && row.state !== "unreadable") return
    const order = row.orderId ? await tx.order.findUnique({ where: { id: row.orderId } }) : null
    await tx.marketplaceOrder.update({ where: { id }, data: { details: parsed.data, displayId: parsed.data.displayId,
      deadline: new Date(parsed.data.deadline), revision: { increment: 1 },
      issue: ["Alterado no iFood", parts.join(", ")].filter(Boolean).join(" · "),
      ...(row.state === "unreadable" ? { state: await waitingState(tx, id) } : {}),
      ...(row.state === "accepted" ? { changed: !!order && !order.canceledAt && order.status !== "completed" } : {}) } })
  })
}

async function disputed(externalId: string, data: unknown) {
  if (!await db.marketplaceOrder.findUnique({ where: { id: externalId } })) return
  const parsed = marketDispute.safeParse(data)
  if (!parsed.success) return report(externalId, "Pedido do cliente não reconhecido. Responda no Gestor de Pedidos do iFood.")
  const { id, message, deadline, cancelsOnTimeout } = parsed.data
  await db.marketplaceDispute.createMany({ data: [{ id, externalId, message, deadline: new Date(deadline), cancelsOnTimeout }], skipDuplicates: true })
}

/** iFood's final word on a dispute. An accepted one is followed by the cancellation itself. */
async function settled(externalId: string, data: unknown) {
  const parsed = marketSettlement.safeParse(data)
  if (!parsed.success) return
  const { id, accepted } = parsed.data
  await db.marketplaceDispute.updateMany({ where: { id, externalId }, data: { state: accepted ? "accepted" : "rejected" } })
  await db.marketplaceUpdate.deleteMany({ where: { externalId, ref: id, status: "pending" } })
}

/** Staff answer a customer's cancellation request. The order only changes when iFood confirms the result. */
export function answer(id: string, accepts: boolean, audit: Actor) {
  return db.$transaction(async tx => {
    const found = await tx.marketplaceDispute.findUnique({ where: { id } })
    if (!found) throw new MarketplaceError("Pedido de cancelamento não encontrado.")
    const { externalId } = found
    const order = await lockOrder(tx, externalId)
    const { count } = await tx.marketplaceDispute.updateMany({ where: { id, state: "open", deadline: { gt: new Date() } },
      data: { state: accepts ? "accepting" : "rejecting", actor: audit.actor } })
    if (!count || order.state === "canceled") throw new MarketplaceError("Pedido de cancelamento já respondido ou encerrado.")
    const kind = accepts ? "acceptDispute" as const : "rejectDispute" as const
    await tx.marketplaceUpdate.upsert({ where: { externalId_kind_ref: { externalId, kind, ref: id } },
      create: { externalId, kind, ref: id }, update: { status: "pending", availableAt: new Date() } })
  })
}

/** iFood did not take the answer: staff can answer again while there is time. */
export async function answerRefused(id: string) {
  await db.marketplaceDispute.updateMany({ where: { id, state: { in: ["accepting", "rejecting"] } }, data: { state: "open" } })
}

/** Stop the current local order so staff can accept the changed one. iFood is not told: its order goes on. */
export async function redo(id: string, audit: Actor) {
  const row = await db.marketplaceOrder.findUnique({ where: { id } })
  if (row?.state !== "accepted" || !row.changed || !row.orderId) throw new MarketplaceError("Este pedido já foi tratado. Confira a lista.")
  await cancelLocal(row.orderId, "Alterado no iFood", audit, undefined, true)
}

/** Send a scheduled order to the kitchen, on time or earlier by hand. */
export function release(orderId: string, audit: Actor = iFood) {
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`
    const order = await tx.order.findUnique({ where: { id: orderId } })
    // An order waiting for its Pix goes only when the Caixa records the money.
    if (!order?.heldUntil || order.awaitingPix || order.canceledAt) return false
    await tx.order.update({ where: { id: orderId }, data: { heldUntil: null,
      events: { create: { ...audit, fromStatus: order.status, toStatus: order.status } } } })
    await kitchenTickets(tx, await printableOrder(tx, orderId))
    return true
  })
}

export async function releaseDue(now = new Date()) {
  const due = await db.order.findMany({ where: { heldUntil: { lte: now }, canceledAt: null, source: "iFood" }, select: { id: true } })
  let released = false
  for (const { id } of due) released = await release(id) || released
  return released
}

export function report(id: string, issue: string) {
  return db.marketplaceOrder.update({ where: { id }, data: { issue } }).then(() => {})
}

async function cancelLocal(orderId: string, reason: string, audit: Actor, code?: string, marketplaceRedo = false) {
  const order = await db.order.findUniqueOrThrow({ where: { id: orderId }, include: { delivery: true, payments: activeReceipts } })
  await correctOrder({ orderId, action: "cancel", reason, marketplaceReason: code, marketplaceRedo, revision: order.revision, status: order.status,
    paymentId: receiptSummary(order.payments).receipt?.id ?? null, paymentIds: order.payments.map(p => p.id),
    deliveryVersion: order.delivery?.version ?? null }, audit, true)
}

async function lockOrder(tx: Tx, id: string): Promise<MarketplaceOrder> {
  await tx.$queryRaw`SELECT id FROM "MarketplaceOrder" WHERE id = ${id} FOR UPDATE`
  const row = await tx.marketplaceOrder.findUnique({ where: { id } })
  if (!row) throw new MarketplaceError("Pedido do iFood não encontrado.")
  return row
}

/** Staff accept: create the local order with iFood's own amounts and queue the confirmation, all or nothing. */
export function accept(id: string, input: { menuVersion: number; revision: number; picks: ItemPick[] }, audit: Actor) {
  return db.$transaction(async tx => {
    // Same lock order as other sales: the order counter first.
    const state = await tx.serviceState.update({ where: { id: 1 }, data: { lastNumber: { increment: 1 } } })
    const row = await lockOrder(tx, id)
    // A reopened order is already confirmed at iFood, so no deadline applies.
    const reopened = row.state === "reopened"
    if ((row.state !== "placed" && !reopened) || !row.details) throw new MarketplaceError("Este pedido já foi tratado. Confira a lista.")
    const now = new Date()
    if (row.revision !== input.revision) throw new MarketplaceError("Alterado no iFood. Confira o pedido novamente.")
    if (!reopened && row.deadline <= now) throw new MarketplaceError("O prazo de aceite terminou.")
    const details = row.details as unknown as MarketDetails
    const menu = await currentMenu(tx)
    if (menu.version !== input.menuVersion) throw new MenuConflict()
    const links = await linkMap(tx)
    const lines = []
    for (const [index, item] of details.items.entries()) {
      const pick = input.picks[index]
      const review = reviewItem(item, menu.items, links, pick)
      if (!review.product || review.issue) throw new MarketplaceError(item.name + " · " + (review.issue ?? "Confira o item."))
      if (pick?.productId && pick.productId !== links[linkKey(item)])
        await tx.marketplaceLink.upsert({ where: { code: linkKey(item) }, create: { code: linkKey(item), productId: pick.productId, actor: audit.actor },
          update: { productId: pick.productId, actor: audit.actor } })
      lines.push({ id: randomUUID(), productId: review.product.id, name: review.product.name, quantity: item.quantity,
        changes: review.changes, notes: itemNotes(item, review), stations: [] })
    }
    const { delivery, payment, customer } = details
    const base: NewRestaurantOrder = { id: randomUUID(), source: "iFood", orderType: details.type, status: "new", menuVersion: menu.version,
      customer: customer.name, contactPhone: delivery ? undefined : customer.phone, lines, total: 0, notes: orderNotes(details),
      createdAt: now.toISOString(), promisedAt: now.toISOString() }
    let priced
    try { priced = priceOrder(base, menu.items, false, await unavailableIngredients(tx)) } catch (error) {
      if (error instanceof Shortage) throw new MarketplaceError(error.message)
      throw new MarketplaceError("Produto indisponível ou opções inválidas. Confira os itens.")
    }
    const plan = await deliveryPlan(tx)
    const { area, minutes } = quote(plan, delivery?.point)
    const prep = prepMinutes(priced.lines, menu.items) + kitchenDelay(await kitchenLoad(tx), ticketStations(priced.lines))
    const leave = details.scheduledFor ? Date.parse(details.scheduledFor) - (delivery ? minutes * 60_000 : 0) : 0
    priced.promisedAt = new Date(Math.max(now.getTime() + prep * 60_000, leave)).toISOString()
    const start = leave - prep * 60_000
    const heldUntil = start > now.getTime() ? new Date(start) : null
    // The customer agreed to iFood's price. The local menu only supplies the recipe and the stations.
    priced.total = details.totalCents / 100
    const saved = await insert(tx, priced, String(state.lastNumber), audit)
    if (payment.online || heldUntil) await tx.order.update({ where: { id: saved.id }, data: { onlinePaid: payment.online, heldUntil } })
    await reserve(tx, audit, saved.id, saved.lines)
    if (delivery) await tx.delivery.create({ data: {
      orderId: saved.id, phone: customer.phone ?? "", localizer: customer.localizer, address: delivery.address, reference: delivery.reference,
      latitude: delivery.point?.lat, longitude: delivery.point?.lng, estimatedMinutes: minutes,
      areaId: area?.id, areaName: area?.name, areaVersion: plan.version, fee: reais(delivery.feeCents), arrival: new Date(delivery.arrival),
      collection: payment.online ? "prepaid" : payment.method,
      tendered: !payment.online && payment.method === "cash" ? reais(payment.changeForCents ?? details.totalCents) : null,
    } })
    await tx.marketplaceOrder.update({ where: { id }, data: { state: "accepted", orderId: saved.id, issue: null, changed: false } })
    await tx.marketplaceUpdate.createMany({ data: [{ externalId: id, kind: "confirm" }], skipDuplicates: true })
    if (!heldUntil) await kitchenTickets(tx, await printableOrder(tx, saved.id))
    return { id: saved.id, number: saved.number }
  })
}

function orderNotes({ scheduledFor, notes }: MarketDetails) {
  const at = scheduledFor && "Agendado para " + new Date(scheduledFor).toLocaleString("pt-BR",
    { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
  return [at, notes].filter(Boolean).join(" · ") || undefined
}

/** Staff refuse a waiting order, or cancel one already accepted, with one of iFood's own reasons. */
export async function cancel(id: string, reason: { code: string; label: string }, audit: Actor) {
  const orderId = await db.$transaction(async tx => {
    const row = await lockOrder(tx, id)
    if (row.state === "accepted" && row.orderId) return row.orderId
    if (row.state !== "placed" && row.state !== "reopened") throw new MarketplaceError("Este pedido já foi tratado. Confira a lista.")
    await tx.marketplaceOrder.update({ where: { id }, data: { state: "canceling", issue: null } })
    await requestCancel(tx, id, reason.code)
    return null
  })
  if (orderId) await cancelLocal(orderId, "iFood · " + reason.label, audit, reason.code)
}

/** Staff have read a problem that needs nothing else here. */
export async function dismiss(id: string) {
  const { count } = await db.marketplaceOrder.updateMany({ where: { id, issue: { not: null },
    NOT: { OR: [{ state: "reopened" }, { state: "canceled", order: { canceledAt: null, status: { not: "completed" } } }] } },
    data: { issue: null, changed: false } })
  if (!count) throw new MarketplaceError("Resolva o pedido antes de retirar o aviso.")
}

async function linkMap(tx: Tx = db) {
  return Object.fromEntries((await tx.marketplaceLink.findMany()).map(l => [l.code, l.productId]))
}

export async function inbox(connection: Pick<MarketInbox, "online" | "simulatedOffline" | "simulatedRefusal">): Promise<MarketInbox> {
  const recent = new Date(Date.now() - 24 * 3_600_000)
  const rows = await db.marketplaceOrder.findMany({
    where: { OR: [{ receivedAt: { gte: recent } }, { issue: { not: null } }, { state: { in: ["reopened", "canceling"] } },
      { disputes: { some: { state: "open", deadline: { gt: new Date() } } } }, { order: { canceledAt: null, status: { not: "completed" } } }] },
    orderBy: { receivedAt: "desc" }, take: 100,
    include: { updates: { orderBy: { id: "asc" }, select: { kind: true, status: true } },
      disputes: { orderBy: { receivedAt: "asc" }, select: { id: true, message: true, deadline: true, cancelsOnTimeout: true, state: true } },
      order: { select: { id: true, number: true, status: true, canceledAt: true, heldUntil: true } } },
  })
  return { ...connection, links: await linkMap(), orders: rows.map(({ id, displayId, state, deadline, receivedAt, issue, details, order, updates, revision, changed, disputes }) => ({
    id, displayId, state, issue, updates, revision, changed,
    disputes: disputes.map(d => ({ ...d, deadline: d.deadline.toISOString() })), deadline: deadline.toISOString(), receivedAt: receivedAt.toISOString(),
    details: details as unknown as MarketDetails | null,
    order: order && { id: order.id, number: order.number, status: order.status, canceled: !!order.canceledAt,
      heldUntil: order.heldUntil?.toISOString() ?? null },
  })) }
}

/** Orders waiting for staff and problems to look at, for the notice on every general screen. */
export async function summary() {
  const waiting = await db.marketplaceOrder.aggregate({ where: { state: "placed", deadline: { gt: new Date() } }, _count: true, _min: { deadline: true } })
  // A note on an order still waiting is read there, so it is not counted twice.
  const issues = await db.marketplaceOrder.count({ where: { issue: { not: null }, state: { not: "placed" } } })
  const asked = await db.marketplaceDispute.aggregate({ where: { state: "open", deadline: { gt: new Date() }, order: { state: { not: "canceled" } } },
    _count: true, _min: { deadline: true } })
  return { disputes: asked._count, disputeDeadline: asked._min.deadline?.toISOString() ?? null, placed: waiting._count, deadline: waiting._min.deadline?.toISOString() ?? null, issues }
}
