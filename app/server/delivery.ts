import { createHash } from "node:crypto"
import { queueNotice } from "./messaging/notices.ts"
import { tellMarketplace } from "./ifood/outbox.ts"
import { Prisma, type DispatchState } from "../generated/prisma/client.ts"
import { fullyPaid } from "./receipts.ts"
import { areaIssue, initialPlan, quote, type DeliveryPlan } from "../src/areas.ts"
import { pair, rule, strong } from "./printing/layout.ts"
import { enqueue, timestamp } from "./printing/tickets.ts"
import { money } from "../src/ticketLabels.ts"
import { cents } from "../src/cash.ts"
import { customerName } from "../src/orderDetails.ts"
import { markReady } from "./ready.ts"
import { paperKitchen } from "./stations.ts"
import { lockStock } from "./stock.ts"
import { arrivalTime, deliveryIssue, states, type ConflictCode, type CourierStep, type Delivery } from "../src/delivery.ts"
import type { NewRestaurantOrder } from "../src/domain.ts"
import { isCourierRole, resolvePermissions } from "../src/permissions.ts"
import { db } from "./db.ts"
import { syncOrder } from "./crm/settle.ts"
import { isClosed } from "./financial/common.ts"
import { financialDate } from "../src/finance.ts"
import { addressParts, partsOf } from "./entrances.ts"

export class DeliveryError extends Error {}
/** A courier's step that can never be applied as sent. The phone stops sending it and shows why. */
export class DeliveryConflict extends DeliveryError {
  code: ConflictCode
  constructor(code: ConflictCode, message: string) {
    super(message)
    this.code = code
  }
}

export const deliveryDetails = {
  include: { events: { orderBy: { id: "asc" }, omit: { deviceId: true, orderId: true } } },
} satisfies Prisma.DeliveryDefaultArgs

export function presentDelivery(row: Prisma.DeliveryGetPayload<typeof deliveryDetails>): Delivery {
  const { orderId: _id, arrival, fee, tendered, changeFloat, courierPay, events, addressParts: parts, ...details } = row
  return { ...details, draft:addressParts.safeParse(parts).data, arrival: arrival.toISOString(), fee: fee.toNumber(), tendered: tendered?.toNumber() ?? null,
    changeFloat: changeFloat?.toNumber() ?? null, courierPay: courierPay?.toNumber() ?? null,
    events: events.map(event => ({ ...event, createdAt: event.createdAt.toISOString() })) }
}

export function deliveryData(order: NewRestaurantOrder, plan: DeliveryPlan = initialPlan) {
  const input = order.delivery
  if (order.orderType !== "Delivery") {
    if (input !== undefined) throw new DeliveryError("Dados de entrega em pedido de balcão.")
    return
  }
  if (!input) throw new DeliveryError("Preencha os dados da entrega.")
  const issue = deliveryIssue(input, order.total) || areaIssue(plan, input)
  if (issue) throw new DeliveryError(issue)
  const fee = new Prisma.Decimal(cents(input.fee) ?? 0).div(100)
  const total = fee.plus(order.total)
  const area = quote(plan, input.point, input.areaId).area
  return {
    areaName: area?.name ?? (plan.version ? "Padrão" : null), areaId: area?.id, areaVersion: plan.version,
    latitude: input.point?.lat, longitude: input.point?.lng, estimatedMinutes: input.minutes, addressParts: partsOf(input),
    phone: input.phone.trim(), address: input.address.trim(), reference: input.reference.trim(), fee,
    arrival: arrivalTime(Date.parse(order.promisedAt), input.minutes), collection: input.collection,
    tendered: input.collection === "cash" ? (input.tendered ? new Prisma.Decimal(cents(input.tendered) ?? 0).div(100) : total) : null,
  }
}

type Actor = { actor: string; deviceId: string }
type Tx = Prisma.TransactionClient

export async function completeDelivery(tx: Tx, orderId: string, audit: Actor) {
  const completed = await tx.order.update({ where: { id: orderId, status: "ready" }, data: {
    status: "completed", events: { create: { ...audit, fromStatus: "ready", toStatus: "completed" } },
  } })
  if (completed.chatMessageId) await queueNotice(tx, orderId, "completed")
  await syncOrder(tx, orderId, audit)
}

function courierKey(value: unknown) {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 2147483647)
    throw new DeliveryError("Escolha um entregador.")
  return value
}

function courierName(value: unknown) {
  const name = typeof value === "string" ? value.trim().replace(/\s+/g, " ") : ""
  if (!name || name.length > 60) throw new DeliveryError("Informe um nome de até 60 caracteres.")
  return name
}

/** Open work that keeps a courier on the roster: on the road, or delivered and not yet settled. */
const openWork = (courierId: number) => ({ courierId, OR: [
  { state: { in: ["assigned", "dispatched", "failed"] as DispatchState[] } },
  { state: "delivered" as const, order: { status: { not: "completed" as const }, canceledAt: null } },
] })

export async function manageCourier(body: Record<string, unknown>, audit: Actor) {
  try {
    await db.$transaction(async tx => {
      let courier
      let action
      let detail = ""
      if (body.action === "add") {
        courier = await tx.courier.create({ data: { name: courierName(body.name) } })
        action = "Entregador cadastrado"
      } else {
        const id = courierKey(body.courierId)
        await tx.$queryRaw`SELECT id FROM "Courier" WHERE id = ${id} FOR UPDATE`
        const current = await tx.courier.findUnique({ where: { id } })
        if (!current) throw new DeliveryError("Entregador não encontrado.")
        if (body.action === "rename") {
          const name = courierName(body.name)
          courier = await tx.courier.update({ where: { id }, data: { name } })
          action = "Entregador renomeado"
          detail = current.name + " → " + name
        } else if (body.action === "pay") {
          const units = body.amount === "" ? null : cents(body.amount)
          if (units === null && body.amount !== "" || (units !== null && units > 100000)) throw new DeliveryError("Informe um valor de até R$ 1.000,00.")
          const pay = units === null ? null : new Prisma.Decimal(units).div(100)
          courier = await tx.courier.update({ where: { id }, data: { payPerDelivery: pay } })
          action = "Pagamento por entrega"
          detail = pay ? "R$ " + pay.toFixed(2) : "Sem valor"
        } else if (body.action === "login") {
          const login = typeof body.login === "string" ? body.login.trim() : ""
          if (login && !await tx.staff.findUnique({ where: { login } })) throw new DeliveryError("Login da equipe não encontrado.")
          courier = await tx.courier.update({ where: { id }, data: { login: login || null } })
          action = "Login do entregador"
          detail = login || "Sem login"
        } else if (body.action === "archive") {
          if (typeof body.archived !== "boolean") throw new DeliveryError("Operação inválida.")
          if (body.archived && await tx.delivery.count({ where: openWork(id) }))
            throw new DeliveryError("Conclua e acerte as entregas deste entregador antes de arquivar.")
          courier = await tx.courier.update({ where: { id }, data: body.archived ? { archivedAt: new Date(), active: false } : { archivedAt: null } })
          action = body.archived ? "Entregador arquivado" : "Entregador restaurado"
        } else {
          const active = body.active
          if (typeof active !== "boolean") throw new DeliveryError("Disponibilidade inválida.")
          if (active && current.archivedAt) throw new DeliveryError("Restaure o entregador antes de marcá-lo disponível.")
          if (!active && await tx.delivery.count({ where: { courierId: id, state: { in: ["assigned", "dispatched", "failed"] } } }))
            throw new DeliveryError("Reatribua ou conclua as entregas deste entregador primeiro.")
          courier = await tx.courier.update({ where: { id }, data: { active } })
          action = active ? "Entregador disponível" : "Entregador indisponível"
        }
      }
      await tx.managementEvent.create({ data: { ...audit, target: courier.name, detail: detail || "Entregador #" + courier.id, action } })
    })
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")
      throw new DeliveryError(body.action === "login" ? "Este login já está ligado a outro entregador." : "Já existe um entregador com este nome.")
    throw error
  }
}

/** Active courier accounts that no courier on the roster uses yet. */
export async function freeCourierLogins() {
  const accounts = await db.staff.findMany({ where: { enabled: true, courier: null, role: { system: false, permissions: { has: "delivery.own" } } },
    orderBy: { login: "asc" }, select: { login: true, role: { select: { permissions: true } } } })
  return accounts.filter(({ role }) => isCourierRole(resolvePermissions(role.permissions))).map(({ login }) => login)
}

/** own: a courier's staff login. Then only that courier's deliver, fail and return steps are allowed. */
export function dispatch(body: Record<string, unknown>, audit: Actor, own?: string) {
  return db.$transaction(async tx => {
    if (own !== undefined) {
      if (!["deliver", "fail", "return"].includes(String(body.action))) throw new DeliveryError("Ação não permitida na tela do entregador.")
      const courier = await tx.courier.findUnique({ where: { login: own } })
      const job = typeof body.orderId === "string" ? await tx.delivery.findUnique({ where: { orderId: body.orderId } }) : null
      if (!courier || courier.archivedAt || !job || job.courierId !== courier.id) throw new DeliveryError("Entrega de outro entregador ou indisponível.")
    }
    await dispatchStep(tx, body, audit, undefined, await leavesOnPaper(tx, body.action))
    // Recheck under the order lock: the delivery may have been reassigned meanwhile.
    if (own !== undefined) {
      const job = await tx.delivery.findUniqueOrThrow({ where: { orderId: String(body.orderId) }, include: { courier: true } })
      if (job.courier?.login !== own) throw new DeliveryError("Entrega de outro entregador ou indisponível.")
    }
  })
}

/** Assign, take the courier off, dispatch or undo the departure of several orders together; one refusal changes none of them. */
export async function dispatchMany(body: Record<string, unknown>, audit: Actor) {
  const { step, orders, courierId } = body
  if ((step !== "assign" && step !== "unassign" && step !== "depart" && step !== "undo") || !Array.isArray(orders) || !orders.length || orders.length > 20
    || new Set(orders.map(o => o?.orderId)).size !== orders.length) throw new DeliveryError("Seleção inválida.")
  return db.$transaction(async tx => {
    const paper = await leavesOnPaper(tx, step)
    // A fixed lock order keeps two overlapping batches from deadlocking.
    const sorted = [...orders as { orderId: unknown; version: unknown; changeFloat?: unknown }[]].sort((a, b) => String(a.orderId).localeCompare(String(b.orderId)))
    for (const { orderId, version, changeFloat } of sorted)
      await dispatchStep(tx, { action: step, orderId, version, courierId, changeFloat }, audit, undefined, paper)
  })
}

type Step = Omit<CourierStep, "id" | "owner">

/**
 * When a step of the courier's phone happened, which may be long before it arrived. Never before the delivery's previous
 * step nor after now, whatever the phone says. A month someone already closed keeps its figures: the step then counts from now.
 */
async function happenedAt(tx: Tx, orderId: string, age = 0) {
  const now = new Date()
  const last = await tx.deliveryEvent.aggregate({ where: { orderId }, _max: { createdAt: true } })
  const at = new Date(Math.min(now.getTime(), Math.max(now.getTime() - age, last._max.createdAt?.getTime() ?? 0)))
  const day = financialDate(at.getTime())
  return day !== financialDate(now.getTime()) && await isClosed(tx, day) ? now : at
}

function digest({ action, orderId, version, tendered, reason }: Step) {
  return createHash("sha256").update(JSON.stringify([action, orderId, version, cents(tendered), reason ?? ""])).digest("hex")
}

/**
 * A step sent by a courier's phone, possibly long after it happened and possibly more than once.
 * The step and its receipt commit together: an id is applied once, and asking again returns the first result.
 */
export async function courierStep(id: string, step: Step, audit: Actor) {
  const { orderId } = step, request = digest(step)
  return db.$transaction(async tx => {
    // Copies of the same step wait here for each other, and for staff changing the order.
    await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`
    const receipt = await tx.courierAction.findUnique({ where: { id } })
    if (receipt) {
      if (receipt.login !== audit.actor || receipt.deviceId !== audit.deviceId || receipt.request !== request)
        throw new DeliveryConflict("refused", "Este registro já foi usado para outra ação.")
      // Before any other check: the delivery may have moved on since, and the step still happened.
      return receipt.state
    }
    const courier = await tx.courier.findUnique({ where: { login: audit.actor } })
    const job = await tx.delivery.findUnique({ where: { orderId }, include: { order: { select: { canceledAt: true, status: true } } } })
    // Says nothing about an order that is not this courier's.
    if (!courier || courier.archivedAt || !job || job.courierId !== courier.id)
      throw new DeliveryConflict("reassigned", "Esta entrega não está mais com você.")
    if (job.order.canceledAt) throw new DeliveryConflict("canceled", "O restaurante cancelou este pedido.")
    if (job.version !== step.version || job.order.status === "completed")
      throw new DeliveryConflict("stale", "O restaurante alterou esta entrega. Situação atual: " + states[job.state] + ".")
    try { await dispatchStep(tx, step, audit, await happenedAt(tx, orderId, step.age)) } catch (error) {
      if (error instanceof DeliveryError) throw new DeliveryConflict("refused", error.message)
      throw error
    }
    const { state } = await tx.delivery.findUniqueOrThrow({ where: { orderId }, select: { state: true } })
    await tx.courierAction.create({ data: { id, orderId, login: audit.actor, deviceId: audit.deviceId, request, state } })
    return state
  })
}

/** On paper a departure also marks the order ready, which uses its ingredients: the stock lock comes before any order's. */
async function leavesOnPaper(tx: Tx, action: unknown) {
  if (action !== "depart" || !await paperKitchen(tx)) return false
  await lockStock(tx)
  return true
}

async function dispatchStep(tx: Tx, body: Record<string, unknown>, audit: Actor, at?: Date, paper = false) {
  const { orderId, action } = body
  if (typeof orderId !== "string") throw new DeliveryError("Pedido inválido.")
  await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`
  const order = await tx.order.findUnique({ where: { id: orderId } })
  const job = await tx.delivery.findUnique({ where: { orderId } })
  if (!order || order.canceledAt || !job || order.status === "completed" || job.version !== body.version)
    throw new DeliveryError("Entrega alterada ou indisponível. Confira a fila.")
  let state: DispatchState
  let courierId = job.courierId
  let tendered = job.tendered
  let changeFloat = job.changeFloat
  let courierPay = job.courierPay
  let reason = typeof body.reason === "string" ? body.reason.trim() : ""
  if (reason.length > 240) throw new DeliveryError("Use até 240 caracteres para o motivo.")
  const prepaid = job.collection === "prepaid"
  if (action === "assign" && ["waiting", "assigned", "returned"].includes(job.state)) {
    courierId = courierKey(body.courierId)
    const [courier] = await tx.$queryRaw<{ active: boolean }[]>`SELECT active FROM "Courier" WHERE id = ${courierId} FOR UPDATE`
    if (!courier?.active || (job.state === "assigned" && courierId === job.courierId))
      throw new DeliveryError("Escolha outro entregador disponível.")
    state = "assigned"
  } else if (action === "unassign" && job.state === "assigned") {
    // Back to where it was before anyone was chosen: without a courier, or returned by the one who brought it back.
    const before = await tx.deliveryEvent.findFirst({ where: { orderId, state: { in: ["waiting", "returned"] } }, orderBy: { id: "desc" } })
    state = before?.state === "returned" && before.courierId ? "returned" : "waiting"
    courierId = state === "returned" ? before!.courierId : null
    changeFloat = null
    reason = "Entregador retirado"
  } else if (action === "depart" && job.state === "assigned") {
    if (order.status !== "ready") {
      const issue = paper ? await markReady(tx, audit, order, false) : "Aguarde o preparo."
      if (issue) throw new DeliveryError(issue)
    }
    if (prepaid && !await fullyPaid(tx, orderId, order.total))
      throw new DeliveryError("Registre o pagamento antes da saída.")
    if (body.changeFloat !== undefined && body.changeFloat !== "") {
      const units = cents(body.changeFloat)
      if (job.collection !== "cash" || units === null || units > 100000) throw new DeliveryError("Confira o troco levado.")
      changeFloat = units ? new Prisma.Decimal(units).div(100) : null
    }
    state = "dispatched"
  } else if (action === "undo" && job.state === "dispatched") {
    // Recorded by mistake: the order never left. Both events stay in the history. The version moves on, so a step
    // the courier's phone sends for that departure becomes a conflict there. Customer notices still waiting drop
    // themselves, and for iFood, which has no way back, a later departure is the same dispatch.
    state = "assigned"
    changeFloat = null
    reason = "Saída desfeita"
  } else if (action === "deliver" && job.state === "dispatched") {
    if (job.collection === "cash") {
      const units = cents(body.tendered)
      if (units === null || order.total.mul(100).gt(units)) throw new DeliveryError("Confira o dinheiro recebido.")
      tendered = new Prisma.Decimal(units).div(100)
    }
    state = "delivered"
    courierPay = job.courierId ? (await tx.courier.findUnique({ where: { id: job.courierId } }))?.payPerDelivery ?? null : null
    if (prepaid) await completeDelivery(tx, orderId, audit)
  } else if (action === "fail" && job.state === "dispatched" && reason) {
    state = "failed"
  } else if (action === "return" && job.state === "failed" && reason) {
    state = "returned"
  } else throw new DeliveryError("Confira a etapa da entrega e o motivo da ocorrência.")
  await tx.delivery.update({ where: { orderId }, data: { state, courierId, tendered, changeFloat, courierPay, version: { increment: 1 },
    events: { create: { state, courierId, ...audit, reason: reason || null, createdAt: at } } } })
  if (state === "dispatched") {
    if (order.chatMessageId) await queueNotice(tx, orderId, "departed", job.version)
    await tellMarketplace(tx, orderId, "dispatch")
    const courier = courierId && await tx.courier.findUnique({ where: { id: courierId } })
    const planned = prepaid ? null : await tx.paymentMethod.findUnique({ where: { id: job.collection }, select: { receiptName: true } })
    await enqueue(tx, [{ kind: "delivery", number: order.number, orderId, token: job.version,
      lines: [...(customerName(order.customer) ? [strong(order.customer)] : []), job.phone, ...(job.localizer ? ["Localizador iFood " + job.localizer] : []), strong(job.address), job.reference, strong("Até " + timestamp(job.arrival)), rule,
        pair("Taxa inclusa", money(job.fee.toNumber())), strong(pair("Total", money(order.total.toNumber()))),
        strong(prepaid ? "PAGO" : "Cobrar · " + (planned?.receiptName ?? job.collection)),
        ...(job.collection === "cash" && tendered ? [pair("Dinheiro", money(tendered.toNumber())),
          strong(pair("Troco", money(tendered.minus(order.total).toNumber())))] : []),
        ...(courier ? [rule, "Entregador · " + courier.name] : [])] }])
  }
}
