import { createServer as createHttpServer } from "node:http"
import { createServer as createHttpsServer } from "node:https"
import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs"
import { dirname, extname, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"
import { DatabaseSync } from "node:sqlite"
import type { IncomingMessage, ServerResponse } from "node:http"
import type { NewRestaurantOrder, OrderSource, OrderStatus, RestaurantOrder, Station, StationTaskStatus } from "../src/domain.ts"
import type { SQLOutputValue } from "node:sqlite"

const serverDirectory = dirname(fileURLToPath(import.meta.url))
const appDirectory = resolve(serverDirectory, "..")
const dataDirectory = resolve(appDirectory, "data")
const databasePath = resolve(dataDirectory, "restaurant.sqlite")
const demoOrdersPath = resolve(appDirectory, "shared", "demo-orders.json")
const builtAppDirectory = resolve(appDirectory, "dist")
const port = Number(process.env.API_PORT ?? 3001)
const host = process.env.API_HOST ?? "127.0.0.1"
const tlsCertPath = process.env.API_TLS_CERT_PATH ? resolve(process.env.API_TLS_CERT_PATH) : ""
const tlsKeyPath = process.env.API_TLS_KEY_PATH ? resolve(process.env.API_TLS_KEY_PATH) : ""
const loopbackHosts = new Set(["127.0.0.1", "::1", "localhost"])
const isLoopback = loopbackHosts.has(host)
if (Boolean(tlsCertPath) !== Boolean(tlsKeyPath)) throw new Error("Set both API_TLS_CERT_PATH and API_TLS_KEY_PATH")
if (!isLoopback && (!tlsCertPath || !tlsKeyPath)) {
  throw new Error("LAN binding requires trusted TLS files. Set API_TLS_CERT_PATH and API_TLS_KEY_PATH before using a non-loopback API_HOST.")
}
if (tlsCertPath && (!existsSync(tlsCertPath) || !existsSync(tlsKeyPath))) {
  throw new Error("The configured TLS certificate or private key file does not exist")
}
const pairingCode = String(randomInt(0, 100_000_000)).padStart(8, "0")
const pairingCodeHash = createHash("sha256").update(pairingCode).digest()
const pairingAttempts = new Map<string, { failures: number; windowEndsAt: number; blockedUntil: number }>()

mkdirSync(dataDirectory, { recursive: true })

const database = new DatabaseSync(databasePath)
database.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;")

const migrations = [
  `
    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      number TEXT NOT NULL UNIQUE,
      source TEXT NOT NULL,
      customer TEXT NOT NULL,
      order_type TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      promised_at TEXT NOT NULL,
      total REAL NOT NULL CHECK (total >= 0),
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS order_lines (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      quantity INTEGER NOT NULL CHECK (quantity > 0),
      notes TEXT,
      stations_json TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS order_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      from_status TEXT,
      to_status TEXT NOT NULL,
      changed_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS order_events_order_id_idx ON order_events(order_id, id);
    CREATE INDEX IF NOT EXISTS orders_created_at_idx ON orders(created_at);
  `,
  `
    CREATE TABLE IF NOT EXISTS devices (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL
    );
  `,
  `
    CREATE TABLE IF NOT EXISTS station_tasks (
      order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      station TEXT NOT NULL,
      status TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY(order_id, station)
    );
    CREATE INDEX IF NOT EXISTS station_tasks_queue_idx ON station_tasks(station, status, updated_at);
  `,
  `
    CREATE TABLE IF NOT EXISTS station_task_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      station TEXT NOT NULL,
      from_status TEXT,
      to_status TEXT NOT NULL,
      changed_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS station_task_events_order_idx ON station_task_events(order_id, station, id);
  `,
]

function withTransaction<T>(work: () => T): T {
  if (database.isTransaction) return work()
  database.exec("BEGIN IMMEDIATE")
  try {
    const result = work()
    database.exec("COMMIT")
    return result
  } catch (error) {
    database.exec("ROLLBACK")
    throw error
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function readString(value: SQLOutputValue, field: string): string {
  if (typeof value !== "string") throw new Error(`Invalid database value for ${field}`)
  return value
}

function readNumber(value: SQLOutputValue, field: string): number {
  if (typeof value !== "number") throw new Error(`Invalid database value for ${field}`)
  return value
}

function requiredRow(row: Record<string, SQLOutputValue> | undefined, label: string): Record<string, SQLOutputValue> {
  if (!row) throw new Error(`${label} was not found`)
  return row
}

function isConstraintError(error: unknown): boolean {
  return isRecord(error) && (error.code === "ERR_SQLITE_CONSTRAINT_PRIMARYKEY" || error.code === "ERR_SQLITE_CONSTRAINT_UNIQUE")
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Unknown error"
}

function isOrderStatus(value: unknown): value is OrderStatus {
  return typeof value === "string" && orderStatuses.has(value as OrderStatus)
}

const currentSchemaVersion = readNumber(requiredRow(database.prepare("PRAGMA user_version").get(), "Schema version").user_version, "user_version")
for (let index = currentSchemaVersion; index < migrations.length; index += 1) {
  const migration = migrations[index]
  if (!migration) throw new Error(`Missing database migration ${index + 1}`)
  database.exec("BEGIN IMMEDIATE")
  try {
    database.exec(migration)
    database.exec(`PRAGMA user_version = ${index + 1}`)
    database.exec("COMMIT")
  } catch (error) {
    database.exec("ROLLBACK")
    throw error
  }
}

const orderSources = new Set<OrderSource>(["Counter", "WhatsApp", "iFood", "Kiosk", "Phone"])
const orderTypes = new Set<RestaurantOrder["orderType"]>(["Dine in", "Pickup", "Delivery"])
const orderStatuses = new Set<OrderStatus>(["new", "preparing", "ready", "completed"])
const kitchenStations = new Set<Station>(["Grill", "Fryer", "Drinks", "Packing"])
const transitions: Partial<Record<OrderStatus, OrderStatus>> = { ready: "completed" }

function send(response: ServerResponse, statusCode: number, value: unknown): void {
  const body = JSON.stringify(value)
  response.writeHead(statusCode, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "x-frame-options": "SAMEORIGIN",
    ...(tlsCertPath ? { "strict-transport-security": "max-age=31536000" } : {}),
  })
  response.end(body)
}

function hashToken(token: string): Buffer {
  return createHash("sha256").update(token).digest()
}

function hasValidDeviceToken(request: IncomingMessage): boolean {
  const authorization = request.headers.authorization ?? ""
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : ""
  if (!token) return false

  const candidate = hashToken(token)
  const devices = database.prepare("SELECT token_hash FROM devices").all()
  return devices.some((device) => {
    const tokenHash = device.token_hash
    return typeof tokenHash === "string" && timingSafeEqual(candidate, Buffer.from(tokenHash, "hex"))
  })
}

function pairingRateLimit(ip: string): number {
  const attempt = pairingAttempts.get(ip)
  if (!attempt) return 0
  const now = Date.now()
  if (attempt.blockedUntil > now) return attempt.blockedUntil - now
  if (attempt.windowEndsAt <= now) pairingAttempts.delete(ip)
  return 0
}

function recordPairingFailure(ip: string): void {
  const now = Date.now()
  const attempt = pairingAttempts.get(ip)
  const next = !attempt || attempt.windowEndsAt <= now
    ? { failures: 1, windowEndsAt: now + 10 * 60_000, blockedUntil: 0 }
    : { ...attempt, failures: attempt.failures + 1 }
  if (next.failures >= 5) next.blockedUntil = now + 10 * 60_000
  pairingAttempts.set(ip, next)
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buffer.length
    if (size > 1_000_000) throw new Error("Request body is too large")
    chunks.push(buffer)
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown
}

function mapOrder(row: Record<string, SQLOutputValue>): RestaurantOrder {
  const lines = database.prepare(`
    SELECT id, name, quantity, notes, stations_json
    FROM order_lines WHERE order_id = ? ORDER BY rowid
  `).all(row.id)
  const stationTasks = database.prepare(`
    SELECT station, status FROM station_tasks WHERE order_id = ? ORDER BY rowid
  `).all(row.id)

  return {
    id: readString(row.id, "orders.id"),
    number: readString(row.number, "orders.number"),
    source: readString(row.source, "orders.source") as OrderSource,
    customer: readString(row.customer, "orders.customer"),
    orderType: readString(row.order_type, "orders.order_type") as RestaurantOrder["orderType"],
    status: readString(row.status, "orders.status") as OrderStatus,
    createdAt: readString(row.created_at, "orders.created_at"),
    promisedAt: readString(row.promised_at, "orders.promised_at"),
    total: readNumber(row.total, "orders.total"),
    stationTasks: stationTasks.map((task) => ({
      station: readString(task.station, "station_tasks.station") as Station,
      status: readString(task.status, "station_tasks.status") as StationTaskStatus,
    })),
    lines: lines.map((line) => ({
      id: readString(line.id, "order_lines.id"),
      name: readString(line.name, "order_lines.name"),
      quantity: readNumber(line.quantity, "order_lines.quantity"),
      ...(typeof line.notes === "string" && line.notes ? { notes: line.notes } : {}),
      stations: JSON.parse(readString(line.stations_json, "order_lines.stations_json")) as Station[],
    })),
  }
}

function listOrders() {
  return database.prepare("SELECT * FROM orders ORDER BY created_at DESC, number DESC").all().map(mapOrder)
}

withTransaction(() => {
  const ordersWithoutTasks = database.prepare(`
    SELECT id, status FROM orders o
    WHERE NOT EXISTS (SELECT 1 FROM station_tasks s WHERE s.order_id = o.id)
  `).all()
  for (const order of ordersWithoutTasks) {
    const lines = database.prepare("SELECT stations_json FROM order_lines WHERE order_id = ?").all(order.id)
    const routedStations = new Set(lines.flatMap((line) => JSON.parse(readString(line.stations_json, "order_lines.stations_json")) as Station[]))
    const now = new Date().toISOString()
    for (const station of kitchenStations) {
      if (!routedStations.has(station)) continue
      const taskStatus = order.status === "ready" || order.status === "completed"
        ? "ready"
        : order.status === "preparing" && station !== "Packing"
          ? "preparing"
          : "pending"
      database.prepare("INSERT INTO station_tasks(order_id, station, status, updated_at) VALUES (?, ?, ?, ?)")
        .run(order.id, station, taskStatus, now)
      database.prepare(`
        INSERT INTO station_task_events(order_id, station, from_status, to_status, changed_at)
        VALUES (?, ?, NULL, ?, ?)
      `).run(order.id, station, taskStatus, now)
    }
  }
})

function validateOrder(order: unknown): string | null {
  if (!isRecord(order)) return "Order body must be an object"
  if (typeof order.id !== "string" || !order.id || order.id.length > 100) return "Order id is required"
  if (order.number !== undefined && (typeof order.number !== "string" || !order.number || order.number.length > 30)) return "Order number is invalid"
  if (typeof order.source !== "string" || !orderSources.has(order.source as OrderSource)) return "Unknown order source"
  if (typeof order.customer !== "string" || order.customer.length > 160) return "Customer is invalid"
  if (typeof order.orderType !== "string" || !orderTypes.has(order.orderType as RestaurantOrder["orderType"])) return "Unknown order type"
  if (order.status !== "new") return "New orders must start in the new state"
  if (typeof order.createdAt !== "string" || typeof order.promisedAt !== "string" || !Number.isFinite(Date.parse(order.createdAt)) || !Number.isFinite(Date.parse(order.promisedAt))) return "Order timestamps are invalid"
  if (typeof order.total !== "number" || !Number.isFinite(order.total) || order.total < 0) return "Order total is invalid"
  if (!Array.isArray(order.lines) || order.lines.length < 1 || order.lines.length > 100) return "An order must have between 1 and 100 lines"

  for (const line of order.lines) {
    if (!isRecord(line) || typeof line.id !== "string" || !line.id || typeof line.name !== "string" || !line.name) return "Order line is invalid"
    if (typeof line.quantity !== "number" || !Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 1000) return "Order line quantity is invalid"
    if (!Array.isArray(line.stations) || line.stations.length < 1 || !line.stations.every((station) => typeof station === "string" && kitchenStations.has(station as Station))) return "Order line stations are invalid"
    if (line.notes !== undefined && (typeof line.notes !== "string" || line.notes.length > 500)) return "Order line notes are invalid"
  }
  return null
}

function saveOrder(order: NewRestaurantOrder & { number?: string }, preserveNumber = false): RestaurantOrder {
 return withTransaction(() => {
  const now = new Date().toISOString()
  const highestNumber = requiredRow(database.prepare("SELECT MAX(CAST(number AS INTEGER)) AS value FROM orders").get(), "Order number").value
  const number = preserveNumber && order.number ? order.number : String(Math.max(1047, Number(highestNumber) || 0) + 1)
  database.prepare(`
    INSERT INTO orders(id, number, source, customer, order_type, status, created_at, promised_at, total, updated_at)
    VALUES (@id, @number, @source, @customer, @orderType, @status, @createdAt, @promisedAt, @total, @updatedAt)
  `).run({
    id: order.id,
    number,
    source: order.source,
    customer: order.customer,
    orderType: order.orderType,
    status: order.status,
    createdAt: order.createdAt,
    promisedAt: order.promisedAt,
    total: order.total,
    updatedAt: now,
  })

  const insertLine = database.prepare(`
    INSERT INTO order_lines(id, order_id, name, quantity, notes, stations_json)
    VALUES (@id, @orderId, @name, @quantity, @notes, @stations)
  `)
  for (const line of order.lines) {
    insertLine.run({
      id: line.id,
      orderId: order.id,
      name: line.name,
      quantity: line.quantity,
      notes: line.notes ?? null,
      stations: JSON.stringify(line.stations),
    })
  }

  database.prepare(`
    INSERT INTO order_events(order_id, from_status, to_status, changed_at)
    VALUES (?, NULL, ?, ?)
  `).run(order.id, order.status, now)

  const routedStations = new Set(order.lines.flatMap((line) => line.stations))
  const insertStationTask = database.prepare(`
    INSERT INTO station_tasks(order_id, station, status, updated_at) VALUES (?, ?, ?, ?)
  `)
  for (const station of kitchenStations) {
    if (!routedStations.has(station)) continue
    const taskStatus = order.status === "ready" || order.status === "completed"
      ? "ready"
      : order.status === "preparing" && station !== "Packing"
        ? "preparing"
        : "pending"
    insertStationTask.run(order.id, station, taskStatus, now)
    database.prepare(`
      INSERT INTO station_task_events(order_id, station, from_status, to_status, changed_at)
      VALUES (?, ?, NULL, ?, ?)
    `).run(order.id, station, taskStatus, now)
  }

  const saved = database.prepare("SELECT * FROM orders WHERE id = ?").get(order.id)
  if (!saved) throw new Error("Saved order could not be read back")
  return mapOrder(saved)
 })
}

function makeDemoOrders(): Array<NewRestaurantOrder & { number?: string }> {
  const now = Date.now()
  const fixture = JSON.parse(readFileSync(demoOrdersPath, "utf8")) as Array<NewRestaurantOrder & { number: string; ageMinutes: number; promiseInMinutes: number }>
  return fixture.map(({ ageMinutes, promiseInMinutes, ...order }) => ({
    ...order,
    createdAt: new Date(now - ageMinutes * 60_000).toISOString(),
    promisedAt: new Date(now + promiseInMinutes * 60_000).toISOString(),
  }))
}

function restoreDemoOrders(): RestaurantOrder[] {
  return withTransaction(() => {
  database.exec("DELETE FROM orders")
  const demoOrders = makeDemoOrders()
  for (const order of demoOrders) saveOrder(order, true)
  return listOrders()
  })
}

if (readNumber(requiredRow(database.prepare("SELECT COUNT(*) AS count FROM orders").get(), "Order count").count, "order count") === 0) {
  restoreDemoOrders()
}

function advanceOrder(id: string, status: OrderStatus) {
 return withTransaction(() => {
  const order = database.prepare("SELECT status FROM orders WHERE id = ?").get(id)
  if (!order) return { error: "Order not found", statusCode: 404 }
  const currentStatus = readString(order.status, "orders.status") as OrderStatus
  if (transitions[currentStatus] !== status) return { error: "Order status transition is not allowed", statusCode: 409 }

  const now = new Date().toISOString()
  database.prepare("UPDATE orders SET status = ?, updated_at = ? WHERE id = ?").run(status, now, id)
  database.prepare(`
    INSERT INTO order_events(order_id, from_status, to_status, changed_at)
    VALUES (?, ?, ?, ?)
  `).run(id, currentStatus, status, now)
  const updated = database.prepare("SELECT * FROM orders WHERE id = ?").get(id)
  if (!updated) return { error: "Order not found", statusCode: 404 }
  return { order: mapOrder(updated) }
 })
}

function updateStationTask(id: string, station: Station, nextTaskStatus: StationTaskStatus) {
 return withTransaction(() => {
  const order = database.prepare("SELECT status FROM orders WHERE id = ?").get(id)
  if (!order) return { error: "Order not found", statusCode: 404 }
  if (order.status === "completed") return { error: "Completed order cannot be changed", statusCode: 409 }

  const task = database.prepare("SELECT status FROM station_tasks WHERE order_id = ? AND station = ?").get(id, station)
  if (!task) return { error: "Station ticket not found", statusCode: 404 }
  const allowed = nextTaskStatus === "preparing"
    ? task.status === "pending"
    : nextTaskStatus === "ready" && (task.status === "pending" || task.status === "preparing")
  if (!allowed) return { error: "Station ticket transition is not allowed", statusCode: 409 }

  if (station === "Packing") {
    const unfinishedPrep = readNumber(requiredRow(database.prepare(`
      SELECT COUNT(*) AS count FROM station_tasks
      WHERE order_id = ? AND station != 'Packing' AND status != 'ready'
    `).get(id), "Station task count").count, "station task count")
    if (unfinishedPrep > 0) return { error: "Packing waits for the other stations", statusCode: 409 }
  }

  const now = new Date().toISOString()
  database.prepare("UPDATE station_tasks SET status = ?, updated_at = ? WHERE order_id = ? AND station = ?")
    .run(nextTaskStatus, now, id, station)
  database.prepare(`
    INSERT INTO station_task_events(order_id, station, from_status, to_status, changed_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(id, station, task.status, nextTaskStatus, now)

  if (nextTaskStatus === "preparing" && order.status === "new") {
    database.prepare("UPDATE orders SET status = 'preparing', updated_at = ? WHERE id = ?").run(now, id)
    database.prepare("INSERT INTO order_events(order_id, from_status, to_status, changed_at) VALUES (?, 'new', 'preparing', ?)")
      .run(id, now)
  }

  if (nextTaskStatus === "ready") {
    const unfinishedTasks = readNumber(requiredRow(database.prepare("SELECT COUNT(*) AS count FROM station_tasks WHERE order_id = ? AND status != 'ready'").get(id), "Station task count").count, "station task count")
    if (unfinishedTasks === 0 && order.status !== "ready") {
      database.prepare("UPDATE orders SET status = 'ready', updated_at = ? WHERE id = ?").run(now, id)
      database.prepare("INSERT INTO order_events(order_id, from_status, to_status, changed_at) VALUES (?, ?, 'ready', ?)")
        .run(id, order.status, now)
    }
  }

  const updated = database.prepare("SELECT * FROM orders WHERE id = ?").get(id)
  if (!updated) return { error: "Order not found", statusCode: 404 }
  return { order: mapOrder(updated) }
 })
}

const serverHandler = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
  const url = new URL(request.url ?? "/", `http://${request.headers.host ?? "localhost"}`)
  const path = url.pathname

  if ((request.method === "GET" || request.method === "HEAD") && !path.startsWith("/api/")) {
    const staticResponse = serveBuiltApp(request, response, path)
    if (staticResponse) return
  }

  if (request.method === "GET" && path === "/api/health") {
    return send(response, 200, { ok: true, database: "connected" })
  }
  if (request.method === "POST" && path === "/api/pair") {
    const ip = request.socket.remoteAddress ?? "unknown"
    const waitMs = pairingRateLimit(ip)
    if (waitMs) return send(response, 429, { error: "Muitas tentativas. Aguarde alguns minutos antes de tentar novamente." })
    try {
      const body = await readJson(request)
      const pairingBody = isRecord(body) ? body : {}
      const submittedCode = typeof pairingBody.pairingCode === "string" ? pairingBody.pairingCode : ""
      const submittedHash = hashToken(submittedCode)
      if (!timingSafeEqual(submittedHash, pairingCodeHash)) {
        recordPairingFailure(ip)
        return send(response, 401, { error: "Código de pareamento inválido" })
      }

      const token = randomBytes(32).toString("base64url")
      const deviceId = randomUUID()
      const deviceName = typeof pairingBody.deviceName === "string" && pairingBody.deviceName.trim()
        ? pairingBody.deviceName.trim().slice(0, 60)
        : "Dispositivo"
      database.prepare("INSERT INTO devices(id, name, token_hash, created_at) VALUES (?, ?, ?, ?)")
        .run(deviceId, deviceName, hashToken(token).toString("hex"), new Date().toISOString())
      pairingAttempts.delete(ip)
      return send(response, 201, { token, deviceId, deviceName })
    } catch (error) {
      if (error instanceof SyntaxError || errorMessage(error) === "Request body is too large") {
        return send(response, 400, { error: errorMessage(error) })
      }
      console.error("Could not pair device:", error)
      return send(response, 500, { error: "Não foi possível parear este dispositivo" })
    }
  }
  if (path.startsWith("/api/") && !hasValidDeviceToken(request)) {
    return send(response, 401, { error: "Dispositivo não pareado" })
  }
  if (request.method === "GET" && path === "/api/orders") {
    return send(response, 200, listOrders())
  }
  if (request.method === "POST" && path === "/api/demo/reset") {
    try {
      return send(response, 200, restoreDemoOrders())
    } catch (error) {
      console.error("Could not restore demo orders:", error)
      return send(response, 500, { error: "Could not restore demo orders" })
    }
  }
  if (request.method === "POST" && path === "/api/orders") {
    try {
      const order = await readJson(request)
      const problem = validateOrder(order)
      if (problem) return send(response, 400, { error: problem })
      const saved = saveOrder(order as NewRestaurantOrder & { number?: string })
      return send(response, 201, saved)
    } catch (error) {
      if (isConstraintError(error)) {
        return send(response, 409, { error: "An order with this id or number already exists" })
      }
      if (error instanceof SyntaxError || errorMessage(error) === "Request body is too large") {
        return send(response, 400, { error: errorMessage(error) })
      }
      console.error("Could not save order:", error)
      return send(response, 500, { error: "Could not save order" })
    }
  }
  const statusMatch = path.match(/^\/api\/orders\/([^/]+)\/status$/)
  if (request.method === "PATCH" && statusMatch) {
    try {
      const body = await readJson(request)
      const nextStatus = isRecord(body) && isOrderStatus(body.status) ? body.status : null
      if (!nextStatus) return send(response, 400, { error: "Unknown order status" })
      const orderId = statusMatch[1]
      if (!orderId) return send(response, 400, { error: "Invalid order id" })
      const result = advanceOrder(decodeURIComponent(orderId), nextStatus)
      if (result.error) return send(response, result.statusCode, { error: result.error })
      return send(response, 200, result.order)
    } catch (error) {
      if (error instanceof SyntaxError || errorMessage(error) === "Request body is too large") {
        return send(response, 400, { error: errorMessage(error) })
      }
      console.error("Could not update order:", error)
      return send(response, 500, { error: "Could not update order" })
    }
  }
  const stationMatch = path.match(/^\/api\/orders\/([^/]+)\/stations\/([^/]+)$/)
  if (request.method === "PATCH" && stationMatch) {
    try {
      const body = await readJson(request)
      const stationValue = decodeURIComponent(stationMatch[2] ?? "")
      const station = [...kitchenStations].find((candidate) => candidate === stationValue)
      if (!station) return send(response, 400, { error: "Unknown kitchen station" })
      const taskStatus = isRecord(body) && (body.status === "preparing" || body.status === "ready") ? body.status : null
      if (!taskStatus) return send(response, 400, { error: "Unknown station ticket status" })
      const stationOrderId = stationMatch[1]
      if (!stationOrderId) return send(response, 400, { error: "Invalid order id" })
      const result = updateStationTask(decodeURIComponent(stationOrderId), station, taskStatus)
      if (result.error) return send(response, result.statusCode, { error: result.error })
      return send(response, 200, result.order)
    } catch (error) {
      if (error instanceof SyntaxError || errorMessage(error) === "Request body is too large") {
        return send(response, 400, { error: errorMessage(error) })
      }
      console.error("Could not update station ticket:", error)
      return send(response, 500, { error: "Could not update station ticket" })
    }
  }

  return send(response, 404, { error: "Not found" })
}

function serveBuiltApp(request: IncomingMessage, response: ServerResponse, requestPath: string): boolean {
  const indexPath = resolve(builtAppDirectory, "index.html")
  if (!existsSync(indexPath)) return false

  let decodedPath
  try {
    decodedPath = decodeURIComponent(requestPath)
  } catch {
    send(response, 400, { error: "Invalid URL path" })
    return true
  }
  const candidate = resolve(builtAppDirectory, `.${decodedPath}`)
  if (candidate !== builtAppDirectory && !candidate.startsWith(`${builtAppDirectory}${sep}`)) {
    send(response, 403, { error: "Forbidden" })
    return true
  }

  let filePath = candidate
  if (!existsSync(filePath) || !statSync(filePath).isFile()) filePath = indexPath
  const contentTypes: Record<string, string> = {
    ".css": "text/css; charset=utf-8",
    ".html": "text/html; charset=utf-8",
    ".ico": "image/x-icon",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".png": "image/png",
    ".svg": "image/svg+xml",
    ".webp": "image/webp",
    ".woff2": "font/woff2",
  }
  const body = readFileSync(filePath)
  response.writeHead(200, {
    "content-type": contentTypes[extname(filePath)] ?? "application/octet-stream",
    "content-length": body.length,
    "cache-control": filePath === indexPath ? "no-cache" : "public, max-age=3600",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "x-frame-options": "SAMEORIGIN",
    ...(tlsCertPath ? { "strict-transport-security": "max-age=31536000" } : {}),
  })
  response.end(request.method === "HEAD" ? undefined : body)
  return true
}

const server = tlsCertPath
  ? createHttpsServer({ cert: readFileSync(tlsCertPath), key: readFileSync(tlsKeyPath) }, serverHandler)
  : createHttpServer(serverHandler)

server.listen(port, host, () => {
  console.log(`Restaurant app listening on ${tlsCertPath ? "https" : "http"}://${host}:${port}`)
  console.log(`SQLite database: ${databasePath}`)
  console.log(`Pairing code for this server session: ${pairingCode}`)
})

function close() {
  server.close(() => {
    database.close()
    process.exit(0)
  })
}

process.once("SIGINT", close)
process.once("SIGTERM", close)
