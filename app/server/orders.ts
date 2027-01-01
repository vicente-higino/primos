import { consume, reserve, lockStock, returnConsumed, unavailableIngredients } from "./stock.ts"
import { missingRemovals, usesOut } from "../src/stock.ts"
import { isDeepStrictEqual } from "node:util"
import { randomUUID } from "node:crypto"
import { balance } from "./balance.ts"
import { cents, refundParts } from "../src/cash.ts"
import { activeCourtesies, activeReceipts, courtesyTotal, fullyPaid, receiptSummary, settled } from "./receipts.ts"
import { refuseWhileCharging } from "./payments/charging.ts"
import { chooseMethod, recordPayment, refundEffects, reversePayment } from "./payments/record.ts"
import { paymentConfig, PaymentError } from "./payments/config.ts"
import { fits, plannable, type Sale } from "../src/payments.ts"
import { repeated } from "./once.ts"
import { deliveryPlan } from "./areas.ts"
import { quote, type DeliveryPlan } from "../src/areas.ts"
import { historyPage, searchPage, serviceDayHour } from "../src/orderQueue.ts"
import { customerName, detailsIssue, moved, type OrderDetails } from "../src/orderDetails.ts"
import { deliveryData, deliveryDetails, presentDelivery } from "./delivery.ts"
import { arrivalTime } from "../src/delivery.ts"
import { currentMenu, MenuConflict, MenuInvalid, Shortage } from "./menu.ts"
import type { Product, MenuItem } from "../src/catalog.ts"
import { channelItems } from "../src/channelPrices.ts"
import { additionalLines, correctedDeadline, packagingFor, prepare, prepMinutes, takesPackaging, withRemovals, type Part } from "../src/recipes.ts"
import { readFileSync } from "node:fs"
import { Prisma } from "../generated/prisma/client.ts"
import type { NewRestaurantOrder, OrderLine, OrderStatus, RestaurantOrder, Station, StationTaskStatus } from "../src/domain.ts"
import { db } from "./db.ts"
import { phoneKey } from "../src/customers.ts"
import { normalize } from "../src/search.ts"
import { rememberCustomer } from "./customers.ts"
import { learn, partsOf } from "./entrances.ts"
import { lockDraft } from "./drafts.ts"
import { kitchenLoad } from "./load.ts"
import { markReady } from "./ready.ts"
import { paperKitchen } from "./stations.ts"
import { kitchenLines, lastStation, ticketStations } from "../src/kitchen.ts"
import { kitchenDelay } from "../src/times.ts"
import type { Access } from "../src/permissions.ts"
import type { Terminal } from "../src/terminals.ts"

import { queueNotice } from "./messaging/notices.ts"
import { tellMarketplace } from "./ifood/outbox.ts"
import { pair, strong } from "./printing/layout.ts"
import { enqueue, kitchenTickets, packingTicket, receiptTicket } from "./printing/tickets.ts"
import { money } from "../src/ticketLabels.ts"
import { lockCrm, rootOf } from "./crm/common.ts"
import { amount as asMoney, bare, benefitShape, changedTotal, checkManual, columns, holdBenefits, presentBenefits, pricedLines, priceSale, read, repriceOrder, type Pricing } from "./crm/pricing.ts"
import { flagMethod, syncOrder } from "./crm/settle.ts"
import { returnPix, startPaid } from "./store/pix.ts"

type Audit = { actor?: string; deviceId: string }
type Tx = Prisma.TransactionClient
const include = {
  marketplace: { select: { displayId: true, state: true } },
  lines: { orderBy: { position: "asc" } },
  stationTasks: { where: { active: true }, select: { station: true, status: true, updatedAt: true }, orderBy: { stationInfo: { position: "asc" } } },
  benefits: benefitShape,
  online: { select: { code: true, payBy: true, pixSaidAt: true } },
} satisfies Prisma.OrderInclude

function isPart(value: Prisma.JsonValue): value is Part {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false
  return typeof value.name === "string" && typeof value.amount === "number"
    && (value.ingredientId === undefined || Number.isInteger(value.ingredientId))
    && (value.unit === "g" || value.unit === "ml" || value.unit === "un" || value.unit === "porção")
    && (value.component === undefined || typeof value.component === "string")
    && (value.instruction === undefined || typeof value.instruction === "string")
    && typeof value.station === "string"
    && (value.change === undefined || value.change === "add" || value.change === "remove" || value.change === "extra")
}

/**
 * `out` holds ingredients marked Esgotado. New lines drop them where removable and are refused where
 * they are still needed. Lines in `kept`, already on the order, are left as accepted.
 */
export function priceOrder(order: NewRestaurantOrder, menu: (Product | MenuItem)[], fixture = false, out = new Set<number>(), kept = new Set<string>()) {
  const items = channelItems(menu, order.source)
  let total = 0
  const lines = order.lines.map(({ id, name, quantity, notes, changes: requested, productId }) => {
    const item = items.find(item => fixture ? item.name === name : "id" in item && item.id === productId && item.name === name)
    if (!item || (requested !== undefined && (!requested || typeof requested !== "object" || Array.isArray(requested)))) {
      throw new Error("Invalid product or modifiers")
    }
    if ("availability" in item && item.availability !== "active") throw new MenuInvalid("Produto indisponível.")
    const fresh = !kept.has(id)
    const changes = fresh && out.size ? withRemovals(requested, missingRemovals(item, out)) : requested
    const { price, parts: made, stations } = prepare(item, changes, false, items)
    const parts = takesPackaging(order.orderType) ? [...made, ...packagingFor(item, items)] : made
    const needed = fresh ? parts.find(p => usesOut(p, out)) : undefined
    if (needed) throw new Shortage(needed.name + " em falta. Escolha outra opção ou retire o item.")
    total += quantity * Math.round(price * 100)
    return { id, name, quantity, notes, stations, parts, productId, changes: changes ?? {} }
  })
  return { ...order, lines, total: total / 100 }
}

function present(row: Prisma.OrderGetPayload<{ include: typeof include }>, paid = false): RestaurantOrder {
  const { id, number, source, orderType, customer, status, stationTasks } = row
  if (orderType !== "Dine in" && orderType !== "Pickup" && orderType !== "Delivery") throw new Error("Invalid order type")
  return {
    ...(row.chatMessageId != null ? { simulatedChat: true } : {}),
    ...(row.marketplace ? { marketplace: { displayId: row.marketplace.displayId, ...(row.marketplace.state === "canceled" ? { canceled: true } : {}) } } : {}), ...(row.onlinePaid ? { onlinePaid: true } : {}),
    ...(row.heldUntil && !row.canceledAt ? { heldUntil: row.heldUntil.toISOString() } : {}),
    ...(row.awaitingPix && !row.canceledAt && row.online?.payBy ? { pix: { code: row.online.code, payBy: row.online.payBy.toISOString(), ...(row.online.pixSaidAt ? { saidAt: row.online.pixSaidAt.toISOString() } : {}) } } : {}),
    id, number, source, orderType, customer: customerName(customer), status, paid,
    // A task is written only when its state changes, so a ready one keeps the moment it was finished.
    stationTasks: stationTasks.map(task => ({ station: task.station, status: task.status, ...(task.status === "ready" ? { readyAt: task.updatedAt.toISOString() } : {}) })),
    customerId: row.customerId ?? undefined, revision: row.revision, canceled: !!row.canceledAt, menuVersion: row.menuVersion ?? undefined,
    contactPhone: row.contactPhone ?? undefined, preferredMethod: row.preferredMethod ?? undefined, ...(row.notes ? { notes: row.notes } : {}),
    ...presentBenefits(row),
    total: row.total.toNumber(), createdAt: row.createdAt.toISOString(), promisedAt: row.promisedAt.toISOString(),
    lines: row.lines.map(({ id, name, quantity, notes, stations, parts, productId, choices, prepared }) =>
      ({ id, name, quantity, stations, prepared: prepared as OrderLine["prepared"] ?? undefined,
        changes: choices as Record<string, string> | undefined ?? undefined, productId: productId ?? undefined, ...(Array.isArray(parts) ? { parts: parts.filter(isPart) } : {}), ...(notes === null ? {} : { notes }) })),
  }
}

export async function printableOrder(tx: Tx, id: string) {
  return present(await tx.order.findUniqueOrThrow({ where: { id }, include }))
}

const newest = [{ createdAt: "desc" }, { number: "desc" }] satisfies Prisma.OrderOrderByWithRelationInput[]


/** Start of the service day containing `now`, and of the next one: 05:00 America/Sao_Paulo. */
export async function serviceDay(now = new Date(), day?: string) {
  const [row] = await db.$queryRaw<{ start: Date; end: Date }[]>`
    WITH d AS (SELECT COALESCE(${day ?? null}::date,
      ((${now}::timestamptz AT TIME ZONE 'America/Sao_Paulo') - make_interval(hours => ${serviceDayHour}))::date) AS day)
    SELECT ((day + make_time(${serviceDayHour}, 0, 0)) AT TIME ZONE 'America/Sao_Paulo') AS start,
      ((day + 1 + make_time(${serviceDayHour}, 0, 0)) AT TIME ZONE 'America/Sao_Paulo') AS "end" FROM d`
  return row
}

const closed = { OR: [{ canceledAt: { not: null } }, { status: "completed" }] } satisfies Prisma.OrderWhereInput
const detailed = { ...include, delivery: deliveryDetails, corrections: { orderBy: { revision: "desc" }, omit: { before: true, deviceId: true } },
  payments: activeReceipts, courtesies: activeCourtesies,
  // An audited edit can return a ready order to preparation. Use only the latest transition.
  events: { where: { toStatus: { in: ["preparing", "ready"] } }, orderBy: { id: "desc" }, take: 1,
    select: { toStatus: true, changedAt: true } } } satisfies Prisma.OrderInclude

/**
 * The live list every registered screen reloads: open orders of any day, plus orders closed in this service day
 * and orders paid in a drawer that is still open (a shift can run past the day boundary). Older ones load on request.
 */
export async function listOrders(deliveryOnly = false, now = new Date()) {
  const { start } = await serviceDay(now)
  return listed(await db.order.findMany({
    where: { AND: [deliveryOnly ? { delivery: { isNot: null } } : {}, { OR: [
      { canceledAt: null, status: { not: "completed" } },
      { createdAt: { gte: start } }, { canceledAt: { gte: start } },
      { events: { some: { toStatus: "completed", changedAt: { gte: start } } } },
      { payments: { some: { shift: { closedAt: null } } } },
    ] }] },
    include: detailed, orderBy: newest,
  }))
}



/** Closed orders placed in one service day (YYYY-MM-DD), newest first. */
export async function ordersOnDay(day: string, deliveryOnly = false, offset = 0) {
  const { start, end } = await serviceDay(undefined, day)
  const rows = await db.order.findMany({
    where: { AND: [closed, deliveryOnly ? { delivery: { isNot: null } } : {}, { createdAt: { gte: start, lt: end } }] },
    include: detailed, orderBy: newest, skip: offset, take: historyPage + 1,
  })
  return { orders: listed(rows.slice(0, historyPage)), more: rows.length > historyPage }
}

/** Closed orders of any day by number, customer name or phone, newest first. */
export async function searchOrders(query: string, deliveryOnly = false, offset = 0) {
  const text = normalize(query).replace(/^#\s*/, "")
  if (!text) return { orders: [], more: false }
  const pattern = "%" + text.replace(/[\\%_]/g, "\\$&") + "%"
  const phone = phoneKey(text)
  const digits = phone.length >= 4 && !/[a-z]/.test(text) ? "%" + phone + "%" : null
  // Folds accents and case in the database as normalize() does here.
  const found = await db.$queryRaw<{ id: string }[]>`
    SELECT o.id FROM "Order" o LEFT JOIN "Delivery" d ON d."orderId" = o.id
    WHERE (o."canceledAt" IS NOT NULL OR o.status = 'completed') AND (NOT ${deliveryOnly}::boolean OR d."orderId" IS NOT NULL)
      AND (lower(o.number) = ${text}
        OR lower(regexp_replace(normalize(o.customer, NFD), '[\\u0300-\\u036f]', '', 'g')) LIKE ${pattern}
        OR regexp_replace(coalesce(d.phone, o."contactPhone", ''), '[^0-9]', '', 'g') LIKE ${digits}::text)
    ORDER BY o."createdAt" DESC, o.number DESC LIMIT ${searchPage + 1} OFFSET ${offset}`
  const rows = await db.order.findMany({ where: { id: { in: found.slice(0, searchPage).map(o => o.id) } }, include: detailed, orderBy: newest })
  return { orders: listed(rows), more: found.length > searchPage }
}

/** One order as its receipt needs it, without the customer. Caixa reads it for receipts outside the live list. */
export async function orderReceipt(id: string): Promise<RestaurantOrder | null> {
  const row = await db.order.findUnique({ where: { id }, include: detailed })
  if (!row) return null
  const [order] = listed([row])
  return { ...order, customer: "", notes: undefined, contactPhone: undefined, customerId: undefined,
    delivery: order.delivery && { ...order.delivery, phone: "", address: "", reference: "", draft: undefined,
      latitude: null, longitude: null, localizer: null, events: [] } }
}

/** A customer's most recent orders, for Clientes and Repetir pedido. */
export async function customerOrders(customerId: number, deliveryOnly = false) {
  return recentOrdersFor({ profile: { OR: [{ id: customerId }, { mergedIntoId: customerId }] }, ...(deliveryOnly ? { delivery: { isNot: null } } : {}) }, 0, 30)
}

export async function recentOrdersFor(where: Prisma.OrderWhereInput, skip: number, take: number) {
  return listed(await db.order.findMany({ where, include: detailed, orderBy: newest, skip, take }))
}

function listed(rows: Prisma.OrderGetPayload<{ include: typeof detailed }>[]) {
  return rows.map(row => {
    const { receipt, collected } = receiptSummary(row.payments)
    const courtesy = courtesyTotal(row.courtesies)
    const transition = row.events[0]
    return {
      ...present(row, row.onlinePaid || settled(row.total, collected, courtesy, row.payments.length)),
      ...(courtesy.gt(0) ? { courtesy: courtesy.toNumber() } : {}),
      preparingAt: row.status === "preparing" && transition?.toStatus === "preparing" ? transition.changedAt.toISOString() : undefined,
      readyAt: (row.status === "ready" || row.status === "completed") && transition?.toStatus === "ready" ? transition.changedAt.toISOString() : undefined,
      delivery: row.delivery ? presentDelivery(row.delivery) : undefined,
      receipt,
      corrections: row.corrections.map(c => ({ action: c.action, actor: c.actor, approvedBy: c.approvedBy ?? undefined, reason: c.reason, at: c.createdAt.toISOString(),
        beforeTotal: c.beforeTotal.toNumber(), afterTotal: c.afterTotal.toNumber(), refund: c.refund.toNumber() })),
    }
  })
}

/**
 * What a kitchen screen receives: the open work of its stations, without customer or payment data. Of the stations it
 * does not show it learns only that all of them finished, never which they are or when.
 */
export function stationView(order: RestaurantOrder, stations: Station[]): RestaurantOrder {
  const last = lastStation(order)
  return {
    ...order, lastStation: last && stations.includes(last) ? last : null, contactPhone: undefined, preferredMethod: undefined, customerId: undefined, corrections: undefined, receipt: undefined, courtesy: undefined, benefits: undefined, customer: "", total: 0, paid: undefined, onlinePaid: undefined, delivery: undefined,
    // With several stations each line keeps what every one of them finished, and the screen splits it into tickets.
    lines: stations.length === 1 ? kitchenLines(order.lines, stations[0])
      : order.lines.filter(line => stations.some(station => kitchenLines([line], station).length)),
    stationTasks: order.stationTasks.filter(task => stations.includes("Packing") || stations.includes(task.station)),
  }
}

export async function stationQueue(...stations: Station[]) {
  const rows = await db.order.findMany({
    where: {
      canceledAt: null, status: { not: "completed" }, heldUntil: null,
      stationTasks: { some: { active: true, station: { in: stations }, status: { not: "ready" } } },
    },
    include,
    orderBy: [{ promisedAt: "asc" }, { createdAt: "asc" }, { number: "asc" }],
  })
  return rows.map(row => stationView(present(row), stations))
}

export async function insert(tx: Tx, order: NewRestaurantOrder, number: string, audit?: Audit, off?: ReturnType<typeof columns>) {
  const { id, customer, orderType, source, status, total } = order
  return present(await tx.order.create({
    data: {
      ...off, id, chatMessageId: order.chatMessageId, preferredMethod: order.preferredMethod, customer, notes: order.notes?.trim() || null, customerId: order.customerId, contactPhone: order.contactPhone, orderType, source, status, total, number, menuVersion: order.menuVersion,
      createdAt: new Date(order.createdAt), promisedAt: new Date(order.promisedAt),
      lines: { create: order.lines.map(({ id, name, notes, quantity, stations, parts, productId, changes }, position) =>
        ({ id, name, notes, quantity, stations, position, productId, choices: changes, ...(parts ? { parts } : {}) })) },
      events: { create: { ...audit, toStatus: status } },
      stationTasks: { create: ticketStations(order.lines).map(station => {
        const initial: StationTaskStatus = status === "ready" || status === "completed" ? "ready"
          : status === "preparing" && station !== "Packing" ? "preparing" : "pending"
        return { station, status: initial, events: { create: { ...audit, toStatus: initial } } }
      }) },
    }, include,
  }))
}

/** A method agreed for later: for the door, or as a reminder for the Caixa. Whether it still works is checked again when the money arrives. */
async function checkPlan(tx: Tx, id: string | null | undefined, sale: Sale) {
  if (!id || id === "prepaid") return
  const method = plannable((await paymentConfig(tx)).methods).find(m => m.id === id)
  if (!method?.active || !fits(method, sale)) throw new PaymentError((method?.name ?? "Esta forma de pagamento") + " não está disponível para este pedido. Escolha outra.")
}

/**
 * Record an already paid delivery order as a receipt in the open Caixa shift, in the order's transaction.
 * Pix and card need only order access (checked by the route). Cash needs the right to operate that drawer.
 */
async function payOnCreate(tx: Tx, order: RestaurantOrder, payment: NonNullable<NewRestaurantOrder["payment"]>, audit: Audit, access: Access, terminal: Terminal | null) {
  if (!audit.actor) throw new MenuInvalid("Entre com um funcionário para registrar o pagamento.")
  // Same lock order as receiving in Caixa: a closing drawer waits for this receipt, or this order waits for the close.
  const [shift] = await tx.$queryRaw<{ id: number; openedBy: string }[]>
    `SELECT id, "openedBy" FROM "CashShift" WHERE "closedAt" IS NULL ORDER BY id DESC LIMIT 1 FOR UPDATE`
  if (!shift) throw new MenuInvalid("Caixa fechado. Abra o caixa antes de registrar o pagamento.")
  const cash = payment.method === "cash"
  // Same rule as canReceive: on the Delivery screen any cash.operate employee may record into the open drawer.
  if (cash && !access["cash.allShifts"] && !(access["cash.operate"] && (audit.actor === shift.openedBy || terminal === "Delivery")))
    throw new MenuInvalid("Caixa aberto por outro operador. Registre o dinheiro no Caixa.")
  const total = new Prisma.Decimal(Math.round(order.total * 100)).div(100)
  const tendered = cash && payment.tendered ? new Prisma.Decimal(cents(payment.tendered) ?? -1).div(100) : total
  if (tendered.lt(total)) throw new MenuInvalid("O valor recebido deve cobrir o pedido e a taxa.")
  const chosen = await chooseMethod(tx, payment, { login: audit.actor, sale: order })
  // The customer and the limit are checked in the Caixa, with the debt on screen.
  if (chosen.row.category === "customerCredit") throw new MenuInvalid("Registre o fiado no Caixa.")
  const paymentRow = await recordPayment(tx, { orderId: order.id, customer: order.customerId ?? null }, chosen,
    { shiftId: shift.id, amount: total, tendered, deviceId: audit.deviceId, actor: audit.actor })
  await receiptTicket(tx, order, paymentRow)
}

/**
 * Prices the benefits of a new order, or null when there is nothing to record: no program in force and nothing asked.
 * Without a request nothing is discounted, so a screen that did not show the offers never changes what was agreed.
 */
async function benefitsFor(tx: Tx, order: NewRestaurantOrder, items: MenuItem[], request: NewRestaurantOrder["benefits"], agreedAt?: number): Promise<Pricing | null> {
  if (!request && order.customerId === undefined) return null
  if (!request && !await tx.offer.count({ where: { status: "active", kind: { in: ["points", "cashback", "card", "referral"] } } })) return null
  // The drawer goes before the CRM lock, as everywhere else.
  if (order.payment) await tx.$queryRaw`SELECT id FROM "CashShift" WHERE "closedAt" IS NULL ORDER BY id DESC LIMIT 1 FOR UPDATE`
  await lockCrm(tx)
  const job = order.delivery, method = order.payment?.method ?? (job && job.collection !== "prepaid" ? job.collection : order.preferredMethod) ?? null
  const sale = { source: order.source, orderType: order.orderType, method, areaId: job?.areaId ?? null, feeCents: job ? cents(job.fee) ?? 0 : 0 }
  const lines = pricedLines(order.lines, items, order.source), at = Math.min(Date.now(), Date.parse(order.createdAt) || Date.now())
  if (!request) {
    const { pricing } = await priceSale(tx, sale, lines, order.customerId!, { codes: [], rewards: [], choices: [], cashback: 0 }, { at: Date.now() })
    // Programs only: whatever would discount was not shown to the operator.
    return pricing.programs.length ? repriceOrder(tx, { ...pricing, offers: [] }, {}) : null
  }
  // Ten minutes for an operator who was already sending when an hour turned.
  const { pricing, settings } = await priceSale(tx, sale, lines, order.customerId ?? null, request, { at: agreedAt ?? (Date.now() - at < 600_000 ? at : Date.now()) })
  checkManual(pricing.priced, settings.manualPercent, order.discountUnlimited)
  if (pricing.priced.totalCents !== request.expectedCents) throw new MenuInvalid(changedTotal(pricing.priced.totalCents))
  return pricing
}

type SavedOrder = Prisma.OrderGetPayload<{ include: typeof include & { delivery: typeof deliveryDetails } }>
  & { payments: { method: string; tendered: Prisma.Decimal }[] }
/** Whether a saved order is this same submission. The server may have added removals for ingredients marked Esgotado. */
function sameOrder(saved: SavedOrder, order: NewRestaurantOrder) {
  const [first] = saved.payments, { payment } = order
  return saved.orderType === order.orderType && saved.source === order.source && saved.customer === order.customer
    && (saved.notes ?? "") === (order.notes?.trim() ?? "")
    && (saved.delivery?.address ?? "") === (order.delivery?.address.trim() ?? "")
    && phoneKey(saved.delivery?.phone ?? "") === phoneKey(order.delivery?.phone ?? "")
    && saved.delivery?.collection === order.delivery?.collection && saved.chatMessageId === (order.chatMessageId ?? null)
    && (!payment || (first?.method === payment.method && (!payment.tendered || first.tendered.times(100).equals(cents(payment.tendered) ?? -1))))
    && saved.lines.length === order.lines.length && saved.lines.every((line, i) => {
      const next = order.lines[i]
      const choices = (line.choices ?? {}) as Record<string, string>
      const requested = next.changes ?? {}
      return line.productId === (next.productId ?? null) && line.quantity === next.quantity && (line.notes ?? "") === (next.notes ?? "")
        && Object.entries(requested).every(([key, value]) => choices[key] === value)
        && Object.keys(choices).every(key => key in requested || key.startsWith("-"))
    })
}

/** What the customer already agreed to in the online store: its menu, delivery plan, moment and times. */
export type Agreed = {
  menu: { version: number; items: MenuItem[] }; plan: DeliveryPlan
  /** When the offers were judged. */
  at: number
  readyAt: Date; arrival: Date | null; heldUntil: Date | null; contactPhone?: string
  /** Kept from the kitchen until the Caixa records the Pix. */
  awaitingPix?: boolean
  /** Paid before it was accepted. The caller records the payment right after, in the same transaction. */
  paid?: boolean
}

export function saveOrder(order: NewRestaurantOrder, audit: Audit, kiosk: boolean, access?: Access, guideVersion?: number, terminal: Terminal | null = null) {
  return db.$transaction(tx => createOrder(tx, order, audit, kiosk, access, guideVersion, terminal))
}

/** Creates the order, its tickets, reservations and slips in the caller's transaction: all of it or nothing. */
export async function createOrder(tx: Tx, order: NewRestaurantOrder, audit: Audit, kiosk: boolean, access?: Access, guideVersion?: number, terminal: Terminal | null = null, agreed?: Agreed) {
  if (kiosk) {
    // Concurrent retries of the same kiosk order share a single confirmation.
    await tx.$queryRaw`SELECT id FROM "Device" WHERE id = ${audit.deviceId} FOR UPDATE`
    const existing = await tx.order.findFirst({
      where: { id: order.id, source: "Kiosk", events: { some: { deviceId: audit.deviceId, fromStatus: null } } },
      include,
    })
    if (existing) return present(existing)
  } else {
    await lockDraft(tx, order.id)
    // A repeat of a submission whose answer was lost gets the order it already saved.
    const existing = await tx.order.findFirst({
      where: { id: order.id, events: { some: { ...audit, fromStatus: null } } },
      include: { ...include, delivery: deliveryDetails, payments: { orderBy: { id: "asc" }, take: 1 } },
    })
    if (existing) {
      if (sameOrder(existing, order)) return { ...present(existing, await fullyPaid(tx, existing.id, existing.total)),
        delivery: existing.delivery ? presentDelivery(existing.delivery) : undefined }
      throw new MenuInvalid("Este pedido já foi salvo como #" + existing.number + ". Confira em Pedidos.")
    }
    if (order.draftHolder !== undefined && await tx.orderDraft.count({ where: { id: order.id, holder: { not: order.draftHolder } } }))
      throw new MenuInvalid("Este pedido foi aberto em outra aba.")
  }
  let contactPhone = agreed?.contactPhone
  let profilePhone: string | undefined
  if (order.customerId !== undefined) {
    if (kiosk || !Number.isSafeInteger(order.customerId) || !Number.isSafeInteger(order.customerVersion))
      throw new MenuInvalid("Confira o cadastro do cliente.")
    // Saving an address to the profile updates it later in this transaction, so take the write lock up front.
    const lock = order.remember ? Prisma.sql`FOR NO KEY UPDATE` : Prisma.sql`FOR SHARE`
    const [profile] = await tx.$queryRaw<{name:string; version:number; phone:string; mergedIntoId:number|null}[]>
      `SELECT name, version, phone, "mergedIntoId" FROM "Customer" WHERE id = ${order.customerId} ${lock}`
    if (!profile || profile.version !== order.customerVersion || profile.name !== order.customer || profile.mergedIntoId !== null)
      throw new MenuInvalid("Cadastro alterado. Selecione o cliente novamente.")
    profilePhone = profile.phone
    if (!order.delivery) contactPhone ??= profile.phone
  }
  const state = await tx.serviceState.update({ where: { id: 1 }, data: { lastNumber: { increment: 1 } } })
  if (order.chatMessageId !== undefined) {
    // The service-state update serializes order creation. The unique FK also protects retries.
    const message = await tx.chatMessage.findUnique({
      where: { id: order.chatMessageId },
      select: { origin: true, kind: true, conversationId: true, deferred: true, conversation: { select: { phone: true, guide: true } }, order: { select: { number: true } } },
    })
    if (!message || message.deferred || message.origin !== "customer" || order.source !== "WhatsApp")
      throw new MenuInvalid("Selecione uma mensagem do cliente.")
    if (message.order) throw new MenuInvalid("Mensagem já vinculada ao pedido #" + message.order.number + ".")
    if (message.conversation.guide && guideVersion === undefined) throw new MenuInvalid("Conclua ou descarte o pedido guiado primeiro.")
    if ((message.kind === "guide") !== (guideVersion !== undefined))
      throw new MenuInvalid("Aceite o resumo confirmado pelo pedido guiado.")
    if (guideVersion !== undefined) {
      // Claim the confirmed snapshot in the order transaction. Rollback also restores the draft.
      const claimed = await tx.conversation.updateMany({
        where: { id: message.conversationId, version: guideVersion, disconnected: false,
          guide: { path: ["messageId"], equals: order.chatMessageId } },
        data: { guide: Prisma.DbNull, version: { increment: 1 }, mode: "human", assignee: audit.actor, replyAt: null },
      })
      if (!claimed.count) throw new MenuInvalid("A conversa mudou. Confira o pedido novamente.")
      await tx.chatAudit.create({ data: { conversationId: message.conversationId, actor: audit.actor!,
        action: "Pedido guiado aceito · #" + state.lastNumber } })
    }
    const phone = phoneKey(message.conversation.phone)
    if ((order.delivery && phoneKey(order.delivery.phone) !== phone) || (profilePhone && phoneKey(profilePhone) !== phone))
      throw new MenuInvalid("O telefone precisa corresponder à conversa.")
    if (!order.delivery) contactPhone = phone
  }
  const menu = agreed?.menu ?? await currentMenu(tx)
  if (menu.version !== order.menuVersion) throw new MenuConflict()
  let priced
  try {
    priced = priceOrder({ ...order, contactPhone }, menu.items, false, await unavailableIngredients(tx))
  } catch (error) {
    if (error instanceof Shortage) throw error
    throw new MenuInvalid("Produto indisponível ou personalização inválida.")
  }
  // The published Preparo times and the open work at the order's stations set the deadline; the client's value is only its preview.
  const busy = kitchenDelay(await kitchenLoad(tx), ticketStations(priced.lines))
  priced.promisedAt = (agreed?.readyAt ?? new Date(Date.parse(order.createdAt) + (prepMinutes(order.lines, menu.items) + busy) * 60_000)).toISOString()
  await checkPlan(tx, priced.preferredMethod, priced)
  await checkPlan(tx, priced.delivery?.collection, priced)
  if (order.remember && priced.orderType === "Delivery") {
    if (kiosk || !audit.actor) throw new MenuInvalid("Só é possível salvar clientes de entrega.")
    // Before the price, so a first purchase already belongs to someone.
    priced.customerId = await rememberCustomer(tx, priced, audit.actor)
  }
  const pricing = await benefitsFor(tx, priced, menu.items, order.benefits, agreed?.at)
  const delivery = deliveryData(pricing && priced.orderType === "Delivery" ? { ...priced, total: (pricing.priced.totalCents - pricing.feeCents) / 100 } : priced, priced.orderType === "Delivery" ? agreed?.plan ?? await deliveryPlan(tx) : undefined)
  if (delivery && agreed?.arrival) delivery.arrival = agreed.arrival
  if (delivery) priced.total = delivery.fee.plus(priced.total).toNumber()
  if (pricing) {
    priced.total = pricing.priced.totalCents / 100
    if (delivery) delivery.fee = delivery.fee.minus(asMoney(pricing.priced.feeDiscountCents))
  }
  if (guideVersion !== undefined && (Math.round(priced.total * 100) !== Math.round(order.total * 100) ||
    priced.lines.some((line, i) => !isDeepStrictEqual(line.changes, order.lines[i].changes))))
    throw new MenuInvalid("O pedido mudou. Gere outro resumo para o cliente.")
  if (order.remember && !delivery) throw new MenuInvalid("Só é possível salvar clientes de entrega.")
  const saved = await insert(tx, priced, String(state.lastNumber), audit, pricing ? columns(pricing.priced) : undefined)
  if (pricing) {
    await holdBenefits(tx, saved.id, priced.customerId ?? null, pricing, { actor: audit.actor ?? "", deviceId: audit.deviceId }, order.discountApproval)
    Object.assign(saved, presentBenefits(await tx.order.findUniqueOrThrow({ where: { id: saved.id }, select: { discount: true, feeDiscount: true, cashback: true, benefits: benefitShape } })))
  }
  if (agreed?.heldUntil) await tx.order.update({ where: { id: saved.id }, data: { heldUntil: agreed.heldUntil, awaitingPix: agreed.awaitingPix } })
  await reserve(tx,audit,saved.id,saved.lines)
  if (delivery) {
    const row = await tx.delivery.create({ data: { ...delivery, orderId: saved.id }, ...deliveryDetails })
    saved.delivery = presentDelivery(row)
    // An address typed by a customer teaches the local index nothing.
    if (audit.actor && !agreed) await learn(tx, delivery.addressParts, order.delivery?.point, audit.actor, audit.deviceId)
  }
  if (order.payment) {
    if (kiosk || !access || delivery?.collection !== "prepaid")
      throw new MenuInvalid("Só entregas pagas antes da saída podem ser registradas como pagas.")
    await payOnCreate(tx, saved, order.payment, audit, access, terminal)
    if (pricing) await syncOrder(tx, saved.id, { actor: audit.actor!, deviceId: audit.deviceId })
    saved.paid = true
  }
  if (order.chatMessageId !== undefined) await queueNotice(tx, saved.id, "confirmed")
  // A scheduled order reaches the kitchen at its time.
  if (!agreed?.heldUntil) await kitchenTickets(tx, agreed?.paid ? { ...saved, paid: true } : saved)
  // Saved for certain: the draft goes in the same transaction.
  if (audit.actor) await tx.orderDraft.deleteMany({ where: { id: saved.id, deviceId: audit.deviceId, login: audit.actor } })
  return saved
}

type Demo = Omit<NewRestaurantOrder, "createdAt" | "promisedAt"> & {
  number: string
  ageMinutes: number
  promiseInMinutes: number
}

export function restoreDemoOrders() {
  return db.$transaction(async tx => {
    const { menuItems } = await import("../src/catalog.ts")
    const fixture: Demo[] = JSON.parse(readFileSync(new URL("../shared/demo-orders.json", import.meta.url), "utf8"))
    const lastNumber = Math.max(1047, ...fixture.map(order => Number(order.number)))
    const state = await tx.serviceState.upsert({
      where: { id: 1 }, create: { id: 1, origin: "demo", lastNumber }, update: { lastNumber },
    })
    if (state.origin !== "demo") throw new Error("Protected database")
    // Untracked catalog rows only name recipe ingredients and hold no stock ledger.
    if (await tx.ingredient.count({ where: { tracked: true } }) || await tx.cashShift.count()) throw new Error("Protected ledger")
    await tx.printJob.deleteMany()
    await tx.onlineOrder.deleteMany()
    await tx.order.deleteMany()
    await tx.marketplaceOrder.deleteMany()
    await tx.marketplaceLink.deleteMany()
    const now = Date.now()
    for (const order of fixture) {
      await insert(tx, priceOrder({
        ...order, createdAt: new Date(now - order.ageMinutes * 60000).toISOString(),
        promisedAt: new Date(now + order.promiseInMinutes * 60000).toISOString(),
      }, menuItems, true), order.number)
    }
    return (await tx.order.findMany({ include, orderBy: newest })).map(row => present(row))
  })
}

type Result = { order: RestaurantOrder } | { error: string, statusCode: 404 | 409 }
type Change = { status: OrderStatus } | { station: Station, status: "preparing" | "ready" }

export function changeOrder(id: string, change: Change, audit: Audit, revision: unknown = 0): Promise<Result> {
  return db.$transaction(async tx => {
    const paper = !("station" in change) && await paperKitchen(tx)
    if (paper || ("station" in change && change.status === "ready")) await lockStock(tx)
    // Lock the parent before reading tickets so parallel stations cannot miss the final ready transition.
    const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Order" WHERE id = ${id} FOR UPDATE`
    if (!locked.length) return { error: "Pedido não encontrado. Atualize a fila.", statusCode: 404 }
    const order = await tx.order.findUniqueOrThrow({ where: { id }, include: { stationTasks: { where: { active: true } } } })
    if (order.canceledAt || order.revision !== revision) return { error: "Pedido alterado. Confira a fila.", statusCode: 409 }
    const paid = await fullyPaid(tx, id, order.total)
    let status = order.status
    // What is already saved. markReady writes its own step.
    let from = order.status
    if ("station" in change) {
      if (order.awaitingPix) return { error: "Aguardando o Pix. O Caixa confirma antes do preparo.", statusCode: 409 }
      if (order.heldUntil) return { error: "Pedido agendado. Aguarde o horário da cozinha.", statusCode: 409 }
      const { station, status: next } = change
      const task = order.stationTasks.find(item => item.station === station)
      if (!task) return { error: "Este pedido não passa mais por esta estação.", statusCode: 404 }
      if (status === "completed" || status === "ready" || task.status === "ready" || task.status === next
        || (task.status === "pending" && next !== "preparing"))
        return { error: "Este preparo já mudou. Confira a fila.", statusCode: 409 }
      const othersReady = order.stationTasks.every(item => item.station === station || item.status === "ready")
      if (station === "Packing" && !othersReady)
        return { error: "Aguarde as outras estações antes de embalar.", statusCode: 409 }
      await tx.stationTask.update({
        where: { orderId_station: { orderId: id, station } },
        data: { status: next, events: { create: { ...audit, fromStatus: task.status, toStatus: next } } },
      })
      if (next === "ready" && othersReady) status = "ready"
      else if (status === "new" && next === "preparing") status = "preparing"
    } else if (change.status === "ready") {
      if (!paper) return { error: "Marque o preparo de cada estação na Cozinha.", statusCode: 409 }
      const issue = await markReady(tx, audit, order, true)
      if (issue) return { error: issue, statusCode: 409 }
      status = from = "ready"
    } else {
      // On paper, handing it over is also what says that it was ready.
      const early = paper && (status === "new" || status === "preparing")
      if ((status !== "ready" && !early) || change.status !== "completed")
        return { error: "Só pedidos prontos podem ser finalizados. Confira a fila.", statusCode: 409 }
      if (await tx.delivery.findUnique({ where: { orderId: id } }))
        return { error: "Finalize a entrega em Entregas e confira o acerto no caixa.", statusCode: 409 }
      if (!paid) return { error: "Registre o pagamento antes de finalizar.", statusCode: 409 }
      const issue = early ? await markReady(tx, audit, order, false) : null
      if (issue) return { error: issue, statusCode: 409 }
      from = "ready"
      status = "completed"
    }
    if (status !== from) {
      if (status === "ready") await consume(tx,audit,id)
      await tx.order.update({ where: { id }, data: {
        status, events: { create: { ...audit, fromStatus: from, toStatus: status } },
      } })
    }
    if (order.chatMessageId && status !== order.status && status !== "new")
      await queueNotice(tx, id, status, order.revision)
    if (status === "completed" && status !== order.status) await syncOrder(tx, id, { actor: audit.actor ?? "", deviceId: audit.deviceId })
    const current = present(await tx.order.findUniqueOrThrow({ where: { id }, include }), paid)
    if (status === "ready" && status !== order.status) {
      // On paper it came out with the kitchen slips, unless the order is from before the change.
      if (!paper || !await tx.printJob.count({ where: { orderId: id, kind: "packing" } })) await packingTicket(tx, current)
      if (!paper) await tellMarketplace(tx, id, "ready")
    }
    return { order: current }
  })
}

export class CorrectionError extends Error {}

type Operator = { actor: string; deviceId: string }

function samePortion(a: OrderLine, b: OrderLine) {
  return a.productId === b.productId && a.name === b.name && (a.notes ?? "") === (b.notes ?? "")
    && isDeepStrictEqual(a.changes, b.changes) && isDeepStrictEqual(a.parts, b.parts) && isDeepStrictEqual(a.stations, b.stations)
}

// Retire obsolete tickets without deleting their events. Unchanged stations keep their work.
async function reroute(tx: Tx, orderId: string, before: RestaurantOrder, lines: RestaurantOrder["lines"], audit: Operator) {
  const tickets = await tx.stationTask.findMany({ where: { orderId } })
  const prepared: Partial<Record<Station, number>>[] = lines.map(() => ({}))
  const routed = ticketStations(lines)
  let open = false
  const affected = new Set([...tickets.map(t => t.station), ...routed])
  affected.delete("Packing")
  for (const station of [...affected, "Packing"]) {
    const old = tickets.find(t => t.station === station)
    const work = (items: RestaurantOrder["lines"]) => items.filter(l => l.stations.includes(station))
      .map(l => [l.productId, l.name, l.quantity, l.notes, l.parts])
    // Packing comes last. It also checks an edit that leaves no other ticket open, so the order can still finish.
    const next = routed.includes(station) || (station === "Packing" && !open) ? work(lines) : []
    if (!next.length) {
      if (old?.active) await tx.stationTask.update({ where: { orderId_station: { orderId, station } }, data: { active: false } })
      continue
    }
    // Edits can rebuild line IDs, split a line or combine identical portions. Match
    // the accepted recipe and instructions, spending each finished unit at most once.
    const finished = before.lines.filter(l => l.stations.includes(station)).map(line => ({
      line, left: old?.active && old.status === "ready" ? line.quantity : line.prepared?.[station] ?? 0,
    }))
    for (const [index, line] of lines.entries()) {
      if (!line.stations.includes(station)) continue
      let done = 0
      for (const previous of finished) {
        if (!previous.left || !samePortion(previous.line, line)) continue
        const units = Math.min(previous.left, line.quantity - done)
        previous.left -= units
        done += units
        if (done === line.quantity) break
      }
      if (done) prepared[index][station] = done
    }
    if (old?.active && isDeepStrictEqual(work(before.lines), next) && station !== "Packing") {
      open ||= old.status !== "ready"
      continue
    }
    open = true
    const data = { active: true, status: "pending" as const,
      events: { create: { ...audit, fromStatus: old?.status, toStatus: "pending" as const } } }
    await tx.stationTask.upsert({ where: { orderId_station: { orderId, station } }, update: data, create: { orderId, station, ...data } })
  }
  return prepared
}

export function correctOrder(body: Record<string, unknown> & { details?: OrderDetails; marketplaceReason?: string; marketplaceRedo?: boolean; terminalId?: string; methodConfirmed?: boolean }, audit: Operator, manager: boolean, edit?: NewRestaurantOrder, deliveryOnly = false, approvedBy?: string, mayRefund = false) {
  const { orderId, action, shiftId } = body
  const details = action === "edit" ? body.details : undefined
  const reason = typeof body.reason === "string" ? body.reason.trim() : ""
  if (!reason || reason.length > 240 || typeof orderId !== "string" ||
      !(action === "cancel" || action === "refund" || (action === "edit" && (edit || details))))
    throw new CorrectionError("Confira o pedido e informe o motivo em até 240 caracteres.")
  // The approval holds a PIN, which must not reach the digest.
  const { requestId, approval: _approval, ...request } = body
  return db.$transaction(async tx => {
    if (await repeated(tx, requestId, audit, request)) return
    // Same lock order as Caixa, including for refunds of receipts from an earlier shift.
    if (action !== "refund") await lockStock(tx)
    if (typeof shiftId === "number") await tx.$queryRaw`SELECT id FROM "CashShift" WHERE id = ${shiftId} FOR UPDATE`
    await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`
    await refuseWhileCharging(tx, orderId)
    const saved = await tx.order.findUnique({ where: { id: orderId }, include })
    const row = saved && { ...saved, delivery: await tx.delivery.findUnique({ where: { orderId } }) }
    const receipts = await tx.payment.findMany({ ...activeReceipts, where: { orderId, reversedAt: null } })
    const payment = receipts[0]
    const { collected, receipt } = receiptSummary(receipts)
    const courtesy = courtesyTotal(await tx.courtesy.findMany({ ...activeCourtesies, where: { orderId, revokedAt: null } }))
    if (!row || (deliveryOnly && !row.delivery) || row.canceledAt || row.revision !== body.revision || (payment?.id ?? null) !== body.paymentId ||
        row.status !== body.status || (row.delivery?.version ?? null) !== body.deliveryVersion)
      throw new CorrectionError("O pedido mudou. Feche e confira a fila.")
    if ((receipts.length > 1 || body.paymentIds !== undefined) && !isDeepStrictEqual(body.paymentIds, receipts.map(p => p.id)))
      throw new CorrectionError("Os recebimentos mudaram. Reabra o pedido.")
    if (!manager && (payment || action !== "edit" || row.status !== "new"))
      throw new CorrectionError("Solicite a correção ao gerente.")
    if ((row.status === "completed") !== (action === "refund") ||
        (row.delivery && action !== "refund" && !["assigned","waiting","returned"].includes(row.delivery.state)))
      throw new CorrectionError("Esta etapa não permite a alteração. Verifique o preparo e a entrega.")
    // iFood holds the customer's agreement: items and prices change there, and a cancellation needs one of its reasons.
    const market = await tx.marketplaceOrder.findUnique({ where: { orderId }, select: { state: true } })
    if (market && action === "edit") throw new CorrectionError("Pedido do iFood. Itens, valores e endereço não mudam aqui.")
    if (market && action === "cancel" && market.state !== "canceled" && !body.marketplaceReason && !body.marketplaceRedo)
      throw new CorrectionError("Cancele este pedido na tela iFood.")
    const pricingRow = await tx.orderPricing.findUnique({ where: { orderId } }), was = pricingRow && read(pricingRow.data)
    let repriced: Pricing | undefined
    const before = present(row, row.onlinePaid || settled(row.total, collected, courtesy, receipts.length))
    let afterTotal = row.total
    let priced: Pick<NewRestaurantOrder, "lines" | "total" | "menuVersion"> | undefined
    let gross: Pricing["lines"] | undefined
    let deliveryChanges: Prisma.DeliveryUncheckedUpdateInput | undefined
    const promised = row.promisedAt.getTime()
    let deadline = promised
    if (action === "edit" && edit) {
      const menu = await currentMenu(tx)
      if (menu.version !== edit.menuVersion) throw new MenuConflict()
      try {
        const additions = additionalLines(before.lines, edit.lines)
        const out = await unavailableIngredients(tx)
        if (additions) {
          const extra = priceOrder({ ...edit, lines: additions, source: row.source, orderType: before.orderType }, menu.items, false, out)
          const unitOf = (line: OrderLine) => pricedLines([line], menu.items, row.source)[0].unitCents
          // Retain earlier prices, parts and routing even after a menu publication.
          const lines = before.lines.map(line => ({ ...line }))
          for (const added of extra.lines) {
            // With benefits each line has one price, so units at a new price stay apart.
            const match = lines.find(line => samePortion(line, added) && line.quantity + added.quantity <= 1000
              && (!was || was.lines.find(l => l.id === line.id)?.unitCents === unitOf(added)))
            if (match) match.quantity += added.quantity
            else lines.push({ ...added, id: randomUUID() })
          }
          if (lines.length > 100) throw new MenuInvalid("Limite de itens do pedido atingido.")
          priced = { lines, menuVersion: menu.version, total: (was ? asMoney(was.priced.itemsCents) : row.total.minus(row.delivery?.fee ?? 0)).plus(extra.total).toNumber() }
          if (was) gross = lines.map(line => { const old = was.lines.find(l => l.id === line.id); return old ? { ...old, units: line.quantity } : bare(pricedLines([line], menu.items, row.source))[0] })
        } else {
          priced = priceOrder({ ...edit, source: row.source, orderType: before.orderType }, menu.items, false, out, new Set(row.lines.map(line => line.id)))
          if (was) gross = bare(pricedLines(priced.lines, menu.items, row.source))
        }
      } catch (error) {
        if (error instanceof Shortage || error instanceof MenuInvalid) throw error
        throw new MenuInvalid("Confira os produtos e as opções disponíveis.")
      }
      deadline = correctedDeadline(promised, before.lines, priced.lines, menu.items)
    }
    if (action === "edit") {
      // What the customer accepted decides the discounts again: the same offers, terms and day, over the new items.
      const reprice = async (change: Parameters<typeof repriceOrder>[2]) => {
        if (!was) return null
        repriced = await repriceOrder(tx, repriced ?? was, change)
        return repriced.priced
      }
      const agreed = priced && await reprice({ lines: gross })
      let subtotal = agreed ? asMoney(agreed.itemsCents - agreed.discountCents - agreed.cashbackCents) : priced ? new Prisma.Decimal(priced.total) : row.total.minus(row.delivery?.fee ?? 0)
      let netFee = agreed && row.delivery ? asMoney(agreed.feeCents - agreed.feeDiscountCents) : row.delivery?.fee
      afterTotal = subtotal.plus(netFee ?? 0)
      if (details) {
        const plan = await deliveryPlan(tx)
        // The form checks the change against what will be paid, whose fee may be discounted.
        const issue = detailsIssue(details, row.delivery, was && details.delivery ? (await reprice({ feeCents: cents(details.delivery.fee) ?? 0 }))!.totalCents / 100 - (cents(details.delivery.fee) ?? 0) / 100 : subtotal.toNumber(), plan)
        if (issue) throw new CorrectionError(issue)
        const input = details.delivery
        const sale = { source: row.source, orderType: before.orderType }
        // A plan made earlier may stay, even if its method was turned off since. A new one must be available.
        if (details.method !== row.preferredMethod && !payment) await checkPlan(tx, details.method, sale)
        if (input && input.collection !== row.delivery?.collection) await checkPlan(tx, input.collection, sale)
        if (input && row.delivery) {
          if (courtesy.gt(0) && input.collection !== "prepaid") throw new CorrectionError("Desfaça a cortesia antes de cobrar na entrega.")
          if (payment && input.collection !== "prepaid")
            throw new CorrectionError("Estorne o pagamento no caixa antes de cobrar na entrega.")
          let fee = new Prisma.Decimal(cents(input.fee)!).div(100)
          // Before payment a new method or fee can change what applies. Afterwards the agreement stands.
          const again = await reprice({ feeCents: cents(input.fee)!, areaId: input.areaId ?? null, ...(!payment && input.collection !== "prepaid" && input.collection !== row.delivery.collection ? { method: input.collection } : {}) })
          if (again) { fee = asMoney(again.feeCents - again.feeDiscountCents); subtotal = asMoney(again.itemsCents - again.discountCents - again.cashbackCents) }
          netFee = fee
          afterTotal = subtotal.plus(fee)
          const parts = partsOf(input)
          deliveryChanges = {
            addressParts: parts ?? Prisma.DbNull,
            address: input.address.trim(), reference: input.reference.trim(), phone: input.phone.trim(),
            fee, collection: input.collection,
            tendered: input.collection !== "cash" ? null : input.tendered ? new Prisma.Decimal(cents(input.tendered)!).div(100) : afterTotal,
          }
          if (moved(input, row.delivery)) {
            await learn(tx, parts, input.point, audit.actor, audit.deviceId)
            const { area } = quote(plan, input.point, input.areaId)
            Object.assign(deliveryChanges, {
              areaVersion: plan.version, areaId: area?.id ?? null, areaName: area?.name ?? (plan.version ? "Padrão" : null),
              latitude: input.point?.lat ?? null, longitude: input.point?.lng ?? null,
              estimatedMinutes: input.minutes,
              // A packed order leaves now; otherwise the courier still waits for the kitchen deadline.
              ...(input.reschedule ? { arrival: arrivalTime(row.status === "ready" && deadline === promised ? 0 : deadline, input.minutes) } : {}),
            })
          }
        }
      }
      const total = edit?.total ?? body.total
      if (typeof total !== "number" || !Number.isFinite(total) || !afterTotal.equals(total))
        throw new CorrectionError("Confira o novo valor do pedido.")
      // A new method can take an offer away and raise the total past the agreed change.
      if (deliveryChanges && details?.delivery?.collection === "cash" && details.delivery.tendered && afterTotal.times(100).gt(cents(details.delivery.tendered) ?? 0))
        throw new CorrectionError("O total ultrapassa o valor combinado para troco.")
      if (!deliveryChanges && row.delivery?.tendered && row.delivery.tendered.lt(afterTotal) && !row.delivery.tendered.equals(row.total))
        throw new CorrectionError("O total ultrapassa o valor combinado para troco.")
    }
    if (action === "cancel") afterTotal = new Prisma.Decimal(0)
    // Which part to give back first, the gift or the money, is not for this edit to guess.
    if (action === "edit" && courtesy.gt(0) && collected.plus(courtesy).gt(afterTotal))
      throw new CorrectionError("Desfaça a cortesia antes de reduzir o valor do pedido.")
    const refund = action === "refund" ? new Prisma.Decimal(cents(body.amount) ?? 0).div(100)
      : Prisma.Decimal.max(0, collected.minus(afterTotal))
    if ((action === "refund" && refund.isZero()) || refund.gt(collected))
      throw new CorrectionError("Confira o saldo para reembolso.")
    const allocations = receipt ? refundParts(receipt, refund.toNumber()) : []
    let replacement: import("../generated/prisma/client.ts").Payment | undefined
    // Whoever leaves the terminal out keeps the one recorded.
    const replaceMethod = payment && details && (details.method !== payment.method || (body.terminalId !== undefined && body.terminalId !== payment.terminalId))
    if (replaceMethod && (!details.method || deliveryOnly || payment.shiftId !== shiftId || payment.refunds.length ||
        receipts.length !== 1 || !afterTotal.equals(collected.plus(courtesy)) || !row.total.equals(afterTotal)))
      throw new CorrectionError("Altere a forma de pagamento no turno original, sem reembolso ou mudança de total.")
    // Money a provider received goes back through it, without a drawer, and only on the word of someone who may refund.
    const charged = new Map(receipts.flatMap(p => p.charge ? [[p.id, p.charge.id] as const] : []))
    if (allocations.some(part => charged.has(part.id))) {
      if (deliveryOnly) throw new CorrectionError("Faça esta alteração no Caixa para registrar a devolução.")
      if (!mayRefund) throw new CorrectionError("Pago pela internet. Peça a quem pode registrar reembolsos.")
      if (body.confirmed !== true) throw new CorrectionError("Confirme a devolução.")
    }
    if (replaceMethod && charged.size) throw new CorrectionError("Pago pela internet. A forma de pagamento não muda.")
    if (allocations.some(part => !charged.has(part.id)) || replaceMethod) {
      if (typeof shiftId !== "number" || !Number.isSafeInteger(shiftId) || body.confirmed !== true || !payment)
        throw new CorrectionError("Abra o caixa e confirme a operação manual.")
      const shift = await tx.cashShift.findUnique({ where: { id: shiftId } })
      if (!shift || shift.closedAt) throw new CorrectionError("Confira o turno aberto.")
      const cashOut = replaceMethod && payment.method === "cash" ? payment.amount :
        allocations.reduce((sum, part) => part.method === "cash" ? sum.plus(part.amount) : sum, new Prisma.Decimal(0))
      if (cashOut.gt(0)) {
        const payments = await tx.payment.findMany({ where: { shiftId } })
        const movements = await tx.cashMovement.findMany({ where: { shiftId } })
        const refunds = await tx.orderCorrection.findMany({ where: { shiftId }, select: { method: true, refund: true } })
        if (balance(shift.opening, payments, movements, refunds).expected.lt(cashOut))
          throw new CorrectionError("Dinheiro insuficiente no caixa.")
      }
      if (replaceMethod && details.method) {
        const tendered = details.method === "cash"
          ? new Prisma.Decimal(cents(body.cashReceived) ?? -1).div(100) : payment.amount
        if (tendered.lt(payment.amount)) throw new CorrectionError("Confira o valor recebido em dinheiro.")
        const chosen = await chooseMethod(tx, { method: details.method, terminalId: body.terminalId, confirmed: body.methodConfirmed },
          { login: audit.actor, sale: { source: row.source, orderType: before.orderType } })
        // The original stays, reversed and audited, linked to a receipt of the same amount and time.
        await reversePayment(tx, payment, reason, audit)
        replacement = await recordPayment(tx, { orderId, customer: row.customerId }, chosen,
          { ...audit, shiftId, amount: payment.amount, tendered, paidAt: payment.paidAt, replacesId: payment.id })
      }
    }
    // One ledger entry per original receipt keeps shift totals, reversals and daily
    // reporting accurate across methods. Only the last entry changes the order.
    let revision = row.revision
    const snapshot = JSON.parse(JSON.stringify({ ...before, delivery: row.delivery, receipt, ...(was ? { pricing: was } : {}) }))
    for (const part of allocations.length ? allocations : [undefined]) {
      const last = part === allocations.at(-1)
      const feeRefund = part && await refundEffects(tx, part.id, new Prisma.Decimal(part.amount), reason, audit)
      const chargeId = part && charged.get(part.id)
      const correction = await tx.orderCorrection.create({ data: { ...audit, approvedBy, reason, revision: ++revision, action: last ? action : "refund", orderId,
        before: snapshot, beforeTotal: row.total, afterTotal: last ? afterTotal : row.total, refund: part?.amount ?? 0,
        ...(part && chargeId ? { paymentId: part.id, method: part.method, feeRefund } : part && typeof shiftId === "number" ? { shiftId, paymentId: part.id, method: part.method, feeRefund } : {}) } })
      if (part && chargeId) await returnPix(tx, chargeId, new Prisma.Decimal(part.amount), correction.id, { actor: approvedBy ?? audit.actor, deviceId: audit.deviceId })
    }
    // In the same transaction, so an approved operation never lacks its record.
    if (approvedBy) await tx.managementEvent.create({ data: { ...audit, action: "Aprovação no balcão", target: orderId,
      detail: (action === "refund" ? "Reembolso de R$ " + refund.toFixed(2).replace(".", ",") : "Cancelamento") + " · aprovado por " + approvedBy } })
    if (action === "cancel" && courtesy.gt(0)) await tx.courtesy.updateMany({ where: { orderId, revokedAt: null },
      data: { revokedAt: new Date(), revokedBy: audit.actor, revokeReason: "Pedido cancelado" } })
    if (priced || action === "cancel") await reserve(tx,audit,orderId,priced?.lines ?? [],true)
    // Prepared units the staff marked as returned unused. Food made from them stays consumed.
    if (action === "cancel" && Array.isArray(body.returns) && body.returns.length) {
      const counts = new Map<string, number>()
      for (const entry of body.returns as { lineId: string; quantity: number }[]) counts.set(entry.lineId, (counts.get(entry.lineId) ?? 0) + entry.quantity)
      const units = [...counts].map(([lineId, quantity]) => {
        const line = row.lines.find(l => l.id === lineId)
        if (!line || quantity > line.quantity) throw new CorrectionError("Confira as quantidades devolvidas ao estoque.")
        return { quantity, parts: Array.isArray(line.parts) ? line.parts as OrderLine["parts"] : [] }
      })
      await returnConsumed(tx, audit, orderId, units, "Devolvido no cancelamento · " + reason)
    }
    if (priced) {
      const prepared = await reroute(tx, orderId, before, priced.lines, audit)
      await tx.orderLine.deleteMany({ where: { orderId } })
      await tx.orderLine.createMany({ data: priced.lines.map(({ id, name, quantity, notes, stations, parts, productId, changes }, position) =>
        ({ id, name, quantity, notes, stations, parts, productId, orderId, position, choices: changes, prepared: prepared[position] })) })
    }
    if (row.delivery && action !== "refund") {
      const job = row.delivery
      await tx.delivery.update({ where: { orderId }, data: { version: { increment: 1 },
        tendered: priced && job.tendered?.equals(row.total) ? afterTotal : job.tendered,
        // A later kitchen deadline delays the agreed arrival by as much, unless the address change set a new one.
        ...(deadline > promised ? { arrival: new Date(job.arrival.getTime() + deadline - promised) } : {}),
        ...deliveryChanges,
        ...(action === "cancel" ? { courierId: null, state: "waiting" } : {}),
        events: { create: { ...audit, state: job.state, courierId: job.courierId,
          reason: (action === "cancel" ? "Cancelado · " : "Corrigido · ") + reason } } } })
    }
    await tx.order.update({ where: { id: orderId }, data: {
      revision, canceledAt: action === "cancel" ? new Date() : undefined,
      ...(details && typeof details.notes === "string" ? { notes: details.notes.trim() || null } : {}),
      ...(details ? { customer: details.customer.trim(), contactPhone: row.delivery ? null : details.phone.trim() || null,
        preferredMethod: details.delivery && details.delivery.collection !== "prepaid" ? null : details.method } : {}),
      ...(action === "edit" ? { total: afterTotal, menuVersion: priced?.menuVersion } : {}),
      ...(deadline > promised ? { promisedAt: new Date(deadline) } : {}),
      ...(priced && row.status === "ready" ? {
        status: "preparing",
        events: { create: { ...audit, fromStatus: "ready", toStatus: "preparing" } },
      } : {}),
    } })
    if (repriced) {
      await lockCrm(tx)
      await tx.order.update({ where: { id: orderId }, data: columns(repriced.priced) })
      if (row.delivery && !deliveryChanges) await tx.delivery.update({ where: { orderId }, data: { fee: asMoney(repriced.priced.feeCents - repriced.priced.feeDiscountCents) } })
      await holdBenefits(tx, orderId, row.customerId === null ? null : await rootOf(tx, row.customerId), repriced, audit)
    }
    if (was) await syncOrder(tx, orderId, audit)
    if (replacement) await flagMethod(tx, orderId, replacement.method)
    if (row.chatMessageId && action === "cancel") await queueNotice(tx, orderId, "canceled", revision)
    if (row.chatMessageId && priced && row.status === "ready") await queueNotice(tx, orderId, "preparing", revision)
    if (market && action === "cancel") {
      await tx.marketplaceOrder.update({ where: { orderId }, data: body.marketplaceRedo
        ? { state: "reopened", changed: false, issue: "Alterado no iFood. Refaça o pedido." }
        : { issue: null, changed: false, ...(market.state === "accepted" ? { state: "canceling" } : {}) } })
      if (market.state === "accepted" && !body.marketplaceRedo) await tellMarketplace(tx, orderId, "cancel", body.marketplaceReason)
    }
    if (action !== "refund") {
      const current = await printableOrder(tx, orderId)
      // Nothing was printed for an order the kitchen has not received yet.
      if (!row.heldUntil) await kitchenTickets(tx, current, before)
      // An edit can settle the balance or move the payment to the door.
      if (action === "edit") await startPaid(tx, orderId, audit, "Pagamento recebido")
      if (replacement) await receiptTicket(tx, current, replacement)
    }
    if (refund.gt(0)) await enqueue(tx, [{ kind: "refund", orderId, number: row.number, token: revision,
      lines: [strong(pair("Devolvido", money(refund.toNumber()))), ...allocations.map(p => pair(p.name, money(p.amount)))] }])
  })
}
