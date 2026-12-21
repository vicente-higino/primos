import { DatabaseSync } from "node:sqlite"
import { resolve } from "node:path"
import { db } from "./db.ts"
import { OrderStatus, TaskStatus, Source } from "../generated/prisma/enums.ts"
import { Prisma } from "../generated/prisma/client.ts"
import { defaultStations } from "../src/stations.ts"

const Station = Object.fromEntries(defaultStations.map(s => [s.id, s.id]))

function text(value: unknown) {
  if (typeof value !== "string") throw new Error("Expected text in SQLite")
  return value
}

function integer(value: unknown) {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) throw new Error("Expected integer in SQLite")
  return value
}

function choice<T extends string>(values: Record<string, T>, value: unknown): T {
  const match = Object.values(values).find(item => item === value)
  if (!match) throw new Error("Invalid SQLite enum value")
  return match
}

function snapshot(source: DatabaseSync) {
  source.exec("BEGIN")
  if (source.prepare("PRAGMA user_version").get()?.user_version !== 4)
    throw new Error("Expected Primos SQLite schema version 4")
  const orders = source.prepare("SELECT * FROM orders").all().map(row => {
    const total = new Prisma.Decimal(String(row.total))
    if (!total.isFinite() || total.decimalPlaces() > 2) throw new Error("Amount would lose precision")
    return {
      id: text(row.id), number: text(row.number), customer: text(row.customer),
      source: choice(Source, row.source), orderType: text(row.order_type),
      status: choice(OrderStatus, row.status), total,
      createdAt: text(row.created_at), updatedAt: text(row.updated_at), promisedAt: text(row.promised_at),
    }
  })
  const lines = source.prepare("SELECT * FROM order_lines ORDER BY rowid").all().map((row, position) => {
    const stations: unknown = JSON.parse(text(row.stations_json))
    if (!Array.isArray(stations) || !stations.length) throw new Error("Missing stations")
    return {
      id: text(row.id), orderId: text(row.order_id), name: text(row.name), position,
      notes: row.notes === null ? null : text(row.notes), quantity: integer(row.quantity),
      stations: stations.map(value => choice(Station, value)),
    }
  })
  const devices = source.prepare("SELECT * FROM devices").all().map(row => ({
    id: text(row.id), name: text(row.name), tokenHash: text(row.token_hash), createdAt: text(row.created_at),
  }))
  const tasks = source.prepare("SELECT * FROM station_tasks").all().map(row => ({
    orderId: text(row.order_id), station: choice(Station, row.station),
    status: choice(TaskStatus, row.status), updatedAt: text(row.updated_at),
  }))
  const events = source.prepare("SELECT * FROM order_events").all().map(row => ({
    id: integer(row.id), orderId: text(row.order_id), changedAt: text(row.changed_at),
    fromStatus: row.from_status === null ? null : choice(OrderStatus, row.from_status),
    toStatus: choice(OrderStatus, row.to_status),
  }))
  const taskEvents = source.prepare("SELECT * FROM station_task_events").all().map(row => ({
    id: integer(row.id), orderId: text(row.order_id), changedAt: text(row.changed_at),
    station: choice(Station, row.station),
    fromStatus: row.from_status === null ? null : choice(TaskStatus, row.from_status),
    toStatus: choice(TaskStatus, row.to_status),
  }))
  return { orders, lines, devices, tasks, events, taskEvents }
}

async function migrate() {
  const source = new DatabaseSync(resolve(import.meta.dirname, "../data/restaurant.sqlite"), { readOnly: true })
  const data = (() => {
    try { return snapshot(source) } finally { source.close() }
  })()
  const lastNumber = data.orders.reduce((max, order) => Math.max(max, Number(order.number)), 1047)
  if (!Number.isSafeInteger(lastNumber)) throw new Error("Unexpected order numbering")
  await db.$transaction(async tx => {
    if (await tx.serviceState.count() || await tx.order.count() || await tx.device.count())
      throw new Error("Import requires an empty Primos database. No records replaced.")
    await tx.serviceState.create({ data: { id: 1, origin: "sqlite", lastNumber } })
    await tx.device.createMany({ data: data.devices })
    await tx.order.createMany({ data: data.orders })
    await tx.orderLine.createMany({ data: data.lines })
    await tx.stationTask.createMany({ data: data.tasks })
    await tx.orderEvent.createMany({ data: data.events })
    await tx.stationTaskEvent.createMany({ data: data.taskEvents })
    // Explicit legacy IDs do not advance PostgreSQL sequences.
    await tx.$executeRaw`SELECT setval('"OrderEvent_id_seq"', COALESCE(MAX(id),0)+1, false) FROM "OrderEvent"`
    await tx.$executeRaw`SELECT setval('"StationTaskEvent_id_seq"', COALESCE(MAX(id),0)+1, false) FROM "StationTaskEvent"`
    const counts = {
      orders: await tx.order.count(), lines: await tx.orderLine.count(), devices: await tx.device.count(),
      tasks: await tx.stationTask.count(), events: await tx.orderEvent.count(), taskEvents: await tx.stationTaskEvent.count(),
    }
    for (const [key, rows] of Object.entries(data)) {
      if (counts[key as keyof typeof counts] !== rows.length) throw new Error("Import count mismatch")
    }
    return counts
  }, { timeout: 120000 }).then(counts => console.log("Imported", counts))
}

try {
  await migrate()
} catch (error) {
  console.error(error instanceof Prisma.PrismaClientKnownRequestError ? error.code : "Import failed. Check schema, data and empty target.")
  process.exitCode = 1
} finally {
  await db.$disconnect()
}
