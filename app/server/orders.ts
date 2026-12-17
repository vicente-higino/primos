import { deliveryData, deliveryDetails, presentDelivery } from "./delivery.ts"
import { currentMenu, MenuConflict, MenuInvalid } from "./menu.ts"
import type { Product, MenuItem } from "../src/catalog.ts"
import { prepare, type Part } from "../src/recipes.ts"
import { readFileSync } from "node:fs"
import { Prisma } from "../generated/prisma/client.ts"
import { stations, type NewRestaurantOrder, type OrderStatus, type RestaurantOrder, type Station, type StationTaskStatus } from "../src/domain.ts"
import { db } from "./db.ts"

type Audit = { actor?: string; deviceId: string }
type Tx = Prisma.TransactionClient
const include = {
  lines: { orderBy: { position: "asc" } },
  stationTasks: { select: { station: true, status: true }, orderBy: { station: "asc" } },
} satisfies Prisma.OrderInclude

function isPart(value: Prisma.JsonValue): value is Part {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false
  return typeof value.name === "string" && typeof value.amount === "number"
    && (value.unit === "g" || value.unit === "ml" || value.unit === "un" || value.unit === "porção")
    && (value.component === undefined || typeof value.component === "string")
    && (value.instruction === undefined || typeof value.instruction === "string")
    && stations.some(s => s === value.station)
    && (value.change === undefined || value.change === "add" || value.change === "remove" || value.change === "extra")
}

function priceOrder(order: NewRestaurantOrder, items: (Product | MenuItem)[], fixture = false) {
  let total = 0
  const lines = order.lines.map(({ id, name, quantity, notes, changes, productId }) => {
    const item = items.find(item => fixture ? item.name === name : "id" in item && item.id === productId && item.name === name)
    if (!item || (changes !== undefined && (!changes || typeof changes !== "object" || Array.isArray(changes)))) {
      throw new Error("Invalid product or modifiers")
    }
    if ("availability" in item && item.availability !== "active") throw new MenuInvalid("Produto indisponível.")
    const base = "prices" in item ? item.prices[order.source] ?? item.base : item.base
    const { price, parts, stations } = prepare({ ...item, base }, changes, false, items)
    total += quantity * Math.round(price * 100)
    return { id, name, quantity, notes, stations, parts, productId }
  })
  return { ...order, lines, total: total / 100 }
}

function present(row: Prisma.OrderGetPayload<{ include: typeof include }>, paid = false): RestaurantOrder {
  const { id, number, source, orderType, customer, status, stationTasks } = row
  if (orderType !== "Dine in" && orderType !== "Pickup" && orderType !== "Delivery") throw new Error("Invalid order type")
  return {
    id, number, source, orderType, customer, status, stationTasks, paid, menuVersion: row.menuVersion ?? undefined,
    total: row.total.toNumber(), createdAt: row.createdAt.toISOString(), promisedAt: row.promisedAt.toISOString(),
    lines: row.lines.map(({ id, name, quantity, notes, stations, parts, productId }) =>
      ({ id, name, quantity, stations, productId: productId ?? undefined, ...(Array.isArray(parts) ? { parts: parts.filter(isPart) } : {}), ...(notes === null ? {} : { notes }) })),
  }
}

const newest = [{ createdAt: "desc" }, { number: "desc" }] satisfies Prisma.OrderOrderByWithRelationInput[]

export async function listOrders(deliveryOnly = false) {
  const rows = await db.order.findMany({
    where: deliveryOnly ? { delivery: { isNot: null } } : {},
    include: { ...include, delivery: deliveryDetails, payments: { where: { reversedAt: null }, select: { id: true } } }, orderBy: newest,
  })
  return rows.map(row => ({ ...present(row, row.payments.length > 0), delivery: row.delivery ? presentDelivery(row.delivery) : undefined }))
}

export function stationView(order: RestaurantOrder, station: Station): RestaurantOrder {
  return {
    ...order, customer: "", total: 0, paid: undefined, delivery: undefined,
    lines: order.lines.filter(line => line.stations.includes(station)),
    stationTasks: order.stationTasks.filter(task => station === "Packing" || task.station === station),
  }
}

export async function stationQueue(station: Station) {
  const rows = await db.order.findMany({
    where: {
      status: { not: "completed" },
      stationTasks: { some: { station, status: { not: "ready" } } },
    },
    include,
    orderBy: [{ promisedAt: "asc" }, { createdAt: "asc" }, { number: "asc" }],
  })
  return rows.map(row => stationView(present(row), station))
}

async function insert(tx: Tx, order: NewRestaurantOrder, number: string, audit?: Audit) {
  const { id, customer, orderType, source, status, total } = order
  const routed = new Set(order.lines.flatMap(line => line.stations))
  return present(await tx.order.create({
    data: {
      id, customer, orderType, source, status, total, number, menuVersion: order.menuVersion,
      createdAt: new Date(order.createdAt), promisedAt: new Date(order.promisedAt),
      lines: { create: order.lines.map(({ id, name, notes, quantity, stations, parts, productId }, position) =>
        ({ id, name, notes, quantity, stations, position, productId, ...(parts ? { parts } : {}) })) },
      events: { create: { ...audit, toStatus: status } },
      stationTasks: { create: stations.filter(s => routed.has(s)).map(station => {
        const initial: StationTaskStatus = status === "ready" || status === "completed" ? "ready"
          : status === "preparing" && station !== "Packing" ? "preparing" : "pending"
        return { station, status: initial, events: { create: { ...audit, toStatus: initial } } }
      }) },
    }, include,
  }))
}

export function saveOrder(order: NewRestaurantOrder, audit: Audit, kiosk: boolean) {
  return db.$transaction(async tx => {
    if (kiosk) {
      // Concurrent retries of the same kiosk order share a single confirmation.
      await tx.$queryRaw`SELECT id FROM "Device" WHERE id = ${audit.deviceId} FOR UPDATE`
      const existing = await tx.order.findFirst({
        where: { id: order.id, source: "Kiosk", events: { some: { deviceId: audit.deviceId, fromStatus: null } } },
        include,
      })
      if (existing) return present(existing)
    }
    const state = await tx.serviceState.update({ where: { id: 1 }, data: { lastNumber: { increment: 1 } } })
    const menu = await currentMenu(tx)
    if (menu.version !== order.menuVersion) throw new MenuConflict()
    let priced
    try {
      priced = priceOrder(order, menu.items)
    } catch {
      throw new MenuInvalid("Produto indisponível ou personalização inválida.")
    }
    const delivery = deliveryData(priced)
    if (delivery) priced.total = delivery.fee.plus(priced.total).toNumber()
    const saved = await insert(tx, priced, String(state.lastNumber), audit)
    if (delivery) {
      const row = await tx.delivery.create({ data: { ...delivery, orderId: saved.id }, ...deliveryDetails })
      saved.delivery = presentDelivery(row)
    }
    return saved
  })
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
    await tx.order.deleteMany()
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

type Result = { order: RestaurantOrder } | { error: string, statusCode: number }
type Change = { status: OrderStatus } | { station: Station, status: "preparing" | "ready" }

export function changeOrder(id: string, change: Change, audit: Audit): Promise<Result> {
  return db.$transaction(async tx => {
    // Lock the parent before reading tickets so parallel stations cannot miss the final ready transition.
    const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Order" WHERE id = ${id} FOR UPDATE`
    if (!locked.length) return { error: "Order not found", statusCode: 404 }
    const order = await tx.order.findUniqueOrThrow({ where: { id }, include: { stationTasks: true } })
    const payment = await tx.payment.findFirst({ where: { orderId: id, reversedAt: null }, select: { orderId: true } })
    let status = order.status
    if ("station" in change) {
      const { station, status: next } = change
      const task = order.stationTasks.find(item => item.station === station)
      if (!task) return { error: "Station ticket not found", statusCode: 404 }
      if (status === "completed" || status === "ready" || task.status === "ready" || task.status === next
        || (task.status === "pending" && next !== "preparing"))
        return { error: "Station ticket transition is not allowed", statusCode: 409 }
      const othersReady = order.stationTasks.every(item => item.station === station || item.status === "ready")
      if (station === "Packing" && !othersReady)
        return { error: "Packing waits for the other stations", statusCode: 409 }
      await tx.stationTask.update({
        where: { orderId_station: { orderId: id, station } },
        data: { status: next, events: { create: { ...audit, fromStatus: task.status, toStatus: next } } },
      })
      if (next === "ready" && othersReady) status = "ready"
      else if (status === "new" && next === "preparing") status = "preparing"
    } else {
      if (status !== "ready" || change.status !== "completed")
        return { error: "Order status transition is not allowed", statusCode: 409 }
      if (await tx.delivery.findUnique({ where: { orderId: id } }))
        return { error: "Finalize a entrega em Entregas e confira o acerto no caixa.", statusCode: 409 }
      if (!payment) return { error: "Registre o pagamento antes de finalizar.", statusCode: 409 }
      status = "completed"
    }
    if (status !== order.status) {
      await tx.order.update({ where: { id }, data: {
        status, events: { create: { ...audit, fromStatus: order.status, toStatus: status } },
      } })
    }
    return { order: present(await tx.order.findUniqueOrThrow({ where: { id }, include }), Boolean(payment)) }
  })
}
