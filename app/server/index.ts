import { acceptsOrder, canSignIn, terminals } from "../src/terminals.ts"
import { kioskMenu, terminalAllows } from "./terminals.ts"
import { CustomerError, findCustomers, saveCustomer } from "./customers.ts"
import type { ProfileInput } from "../src/customers.ts"
import { deliveryPlan, publishAreas } from "./areas.ts"
import { DeliveryError, dispatch, manageCourier } from "./delivery.ts"
import { manage, ManagementError, managerData } from "./manager.ts"
import { CashError, drawer, history, recordCash } from "./cash.ts"
import { employee, signIn, signOut } from "./access.ts"
import { permissions } from "../src/staff.ts"
import { inventory, changeInventory, InventoryError } from "./inventory.ts"
import { stockMenu } from "./stock.ts"
import { ensureMenu, MenuConflict, MenuInvalid, publish } from "./menu.ts"
import { BlockList } from "node:net"
import { networkInterfaces } from "node:os"
import { closeStreams, ordersChanged, subscribe } from "./live.ts"
import { createServer as createHttpServer } from "node:http"
import { createServer as createHttpsServer } from "node:https"
import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto"
import { existsSync, readFileSync, statSync } from "node:fs"
import { dirname, extname, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"
import { db } from "./db.ts"
import { correctOrder, CorrectionError, changeOrder, listOrders, restoreDemoOrders, saveOrder, stationQueue, stationView } from "./orders.ts"
import type { IncomingMessage, ServerResponse } from "node:http"
import { stations, type NewRestaurantOrder, type OrderSource, type OrderStatus, type RestaurantOrder, type Station } from "../src/domain.ts"

const serverDirectory = dirname(fileURLToPath(import.meta.url))
const appDirectory = resolve(serverDirectory, "..")
const builtAppDirectory = resolve(appDirectory, "dist")
const port = Number(process.env.API_PORT ?? 3001)
const host = process.env.API_HOST ?? "127.0.0.1"
const tlsCertPath = process.env.API_TLS_CERT_PATH ? resolve(process.env.API_TLS_CERT_PATH) : ""
const tlsKeyPath = process.env.API_TLS_KEY_PATH ? resolve(process.env.API_TLS_KEY_PATH) : ""
const loopbackHosts = new Set(["127.0.0.1", "::1", "localhost"])
const isLoopback = loopbackHosts.has(host)
if (Boolean(tlsCertPath) !== Boolean(tlsKeyPath)) throw new Error("Set both API_TLS_CERT_PATH and API_TLS_KEY_PATH")
const testHost = process.argv[2] === "--http-test" ? process.argv[3] : undefined
const allowedPeers = new BlockList()
if (testHost) {
  const lan = Object.values(networkInterfaces()).flat().find(item => item?.address === testHost && item.family === "IPv4")
  if (!lan?.cidr || !/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(testHost)
    || tlsCertPath || !isLoopback) {
    throw new Error("HTTP phone testing requires a private IPv4 interface and a loopback API.")
  }
  allowedPeers.addSubnet(testHost, Number(lan.cidr.split("/")[1]))
}
if (!isLoopback && (!tlsCertPath || !tlsKeyPath)) {
  throw new Error("LAN binding requires trusted TLS files. Set API_TLS_CERT_PATH and API_TLS_KEY_PATH before using a non-loopback API_HOST.")
}
if (tlsCertPath && (!existsSync(tlsCertPath) || !existsSync(tlsKeyPath))) {
  throw new Error("The configured TLS certificate or private key file does not exist")
}
const pairingCode = String(randomInt(0, 100_000_000)).padStart(8, "0")
const pairingCodeHash = createHash("sha256").update(pairingCode).digest()
const pairingAttempts = new Map<string, { failures: number; windowEndsAt: number; blockedUntil: number }>()

const state = await db.serviceState.findUnique({ where: { id: 1 } })
if (!state) throw new Error("Run npm run db:import or npm run db:demo before starting the API.")
const demo = state.origin === "demo"
await ensureMenu()

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Unknown error"
}

function isOrderStatus(value: unknown): value is OrderStatus {
  return typeof value === "string" && orderStatuses.has(value as OrderStatus)
}

const orderSources = new Set<OrderSource>(["Counter", "WhatsApp", "iFood", "Kiosk", "Phone"])
const orderTypes = new Set<RestaurantOrder["orderType"]>(["Dine in", "Pickup", "Delivery"])
const orderStatuses = new Set<OrderStatus>(["new", "preparing", "ready", "completed"])
const kitchenStations = new Set<Station>(stations)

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

async function pairedDevice(request: IncomingMessage) {
  const authorization = request.headers.authorization ?? ""
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : ""
  if (!token) return null

  return db.device.findUnique({
    where: { tokenHash: hashToken(token).toString("hex") }, select: { id: true, station: true, terminal: true },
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
    if (line.notes !== undefined && (typeof line.notes !== "string" || line.notes.length > 140)) return "Order line notes are invalid"
  }
  return null
}

function kitchenView(order: RestaurantOrder) {
  return { ...order, contactPhone: undefined, preferredMethod: undefined, customerId: undefined, corrections: undefined, receipt: undefined, customer: "", total: 0, paid: undefined, delivery: undefined }
}

const serverHandler = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
  if (testHost && request.socket.localAddress === testHost && !allowedPeers.check(request.socket.remoteAddress ?? "")) {
    return send(response, 403, { error: "Acesso restrito à rede local" })
  }
  const url = new URL(request.url ?? "/", `http://${request.headers.host ?? "localhost"}`)
  const path = url.pathname

  if ((request.method === "GET" || request.method === "HEAD") && !path.startsWith("/api/")) {
    const staticResponse = serveBuiltApp(request, response, path)
    if (staticResponse) return
  }

  if (request.method === "GET" && path === "/api/health") {
    await db.serviceState.findUniqueOrThrow({ where: { id: 1 } })
    return send(response, 200, { ok: true, database: "connected", demo, terminals })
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

      const station = [...kitchenStations].find(item => item === pairingBody.station)
      const terminal = terminals.find(item => item === pairingBody.terminal)
      if ((pairingBody.station != null && !station) || (pairingBody.terminal != null && !terminal) || (station && terminal)) {
        return send(response, 400, { error: "Estação inválida" })
      }
      const token = randomBytes(32).toString("base64url")
      const deviceId = randomUUID()
      const deviceName = typeof pairingBody.deviceName === "string" && pairingBody.deviceName.trim()
        ? pairingBody.deviceName.trim().slice(0, 60)
        : "Dispositivo"
      await db.$transaction([
        db.device.create({ data: { id: deviceId, name: deviceName, terminal, station: station ?? null, tokenHash: hashToken(token).toString("hex") } }),
        db.managementEvent.create({ data: { actor: "Código de pareamento", deviceId, action: "Tela pareada", target: deviceName, detail: deviceId } }),
      ])
      ordersChanged()
      pairingAttempts.delete(ip)
      return send(response, 201, { token, deviceId, deviceName })
    } catch (error) {
      if (error instanceof SyntaxError || errorMessage(error) === "Request body is too large") {
        return send(response, 400, { error: errorMessage(error) })
      }
      console.error("Could not pair device:", isRecord(error) ? error.code : "unknown")
      return send(response, 500, { error: "Não foi possível parear este dispositivo" })
    }
  }
  const device = path.startsWith("/api/") ? await pairedDevice(request) : null
  if (path.startsWith("/api/") && !device) {
    return send(response, 401, { error: "Dispositivo não pareado" })
  }
  if (!device) return send(response, 404, { error: "Not found" })
  const assigned = device.station
  const terminal = device.terminal
  const kiosk = terminal === "Kiosk"
  const forbidden = () => send(response, 403, { error: "Esta tela ou função não permite esta operação." })
  const token = String(request.headers["x-staff-session"] ?? "")
  if (!assigned && !kiosk && path === "/api/session") {
    if (request.method === "DELETE") {
      await signOut(device.id, token)
      ordersChanged()
      return send(response, 200, { ok: true })
    }
    if (request.method === "POST") {
      const bucket = "staff:" + device.id
      if (pairingRateLimit(bucket)) return send(response, 429, { error: "Aguarde 10 minutos antes de tentar novamente." })
      let body
      try { body = await readJson(request) } catch { return send(response, 400, { error: "Dados inválidos." }) }
      if (!isRecord(body) || typeof body.login !== "string" || !/^[a-z0-9._-]{2,32}$/.test(body.login)
        || typeof body.secret !== "string" || body.secret.length > 128) {
        return send(response, 400, { error: "Confira o usuário e a senha." })
      }
      recordPairingFailure(bucket)
      const session = await signIn(device.id, body.login, body.secret, terminal)
      if (!session) return send(response, 403, { error: "Usuário ou senha inválidos." })
      pairingAttempts.delete(bucket)
      ordersChanged()
      return send(response, 200, session)
    }
  }
  const staff = assigned || kiosk ? null : await employee(device.id, token)
  if (!assigned && !kiosk && (!staff || !canSignIn(terminal, staff.role))) return send(response, 428, { error: "Entre com sua conta de funcionário." })
  const access = staff && permissions(staff)
  const audit = { actor: staff?.login, deviceId: device.id }
  if (terminal && !terminalAllows(terminal, request.method, path)) return forbidden()
  if (request.method === "GET" && path === "/api/events") {
    subscribe(response, device.id, staff ? hashToken(token).toString("hex") : undefined)
    return
  }
  if (path === "/api/inventory") {
    if (!staff || !access?.manage || terminal) return forbidden()
    try {
      if (request.method === "GET") {
        const number = (key:string) => url.searchParams.has(key) ? Number(url.searchParams.get(key)) : undefined
        return send(response, 200, await inventory(number("before"),url.searchParams.get("kind") ?? "",number("item")))
      }
      if (request.method === "POST") {
        const body = await readJson(request)
        if (!isRecord(body)) return send(response, 400, { error: "Dados inválidos." })
        await changeInventory(body,{ actor:staff.login, deviceId:device.id })
        ordersChanged()
        return send(response, 200, { ok:true })
      }
    } catch (error) {
      if (error instanceof InventoryError) return send(response, 409, { error:error.message })
      if (isRecord(error) && error.code === "P2002") return send(response,409,{ error:"Cadastro já existente." })
      if (error instanceof SyntaxError) return send(response,400,{ error:"Dados inválidos." })
      throw error
    }
  }
  if (request.method === "POST" && path === "/api/customers") {
    if (!staff || !access?.sell || terminal) return forbidden()
    try {
      const body = await readJson(request)
      if (!isRecord(body)) return send(response, 400, { error: "Dados inválidos." })
      if (body.action === "search") return send(response, 200, await findCustomers(body.query, body.offset))
      if (body.action !== "save" || !isRecord(body.profile)) return send(response, 400, { error: "Cadastro inválido." })
      const saved = await saveCustomer(body.profile as ProfileInput, staff.login)
      ordersChanged()
      return send(response, 200, saved)
    } catch (error) {
      if (error instanceof CustomerError) return send(response, 409, { error: error.message })
      if (error instanceof SyntaxError) return send(response, 400, { error: "Dados inválidos." })
      throw error
    }
  }
  if (request.method === "POST" && path === "/api/areas") {
    if (!staff || !access?.manage || terminal) return forbidden()
    try {
      const body = await readJson(request)
      if (!isRecord(body)) return send(response, 400, { error: "Dados inválidos." })
      await publishAreas(body, { actor: staff.login, deviceId: device.id })
      ordersChanged()
      return send(response, 200, { ok: true })
    } catch (error) {
      if (error instanceof DeliveryError) return send(response, 409, { error: error.message })
      if (error instanceof SyntaxError) return send(response, 400, { error: "Dados inválidos." })
      throw error
    }
  }
  if (path === "/api/manager") {
    if (!access?.manage || !staff) return forbidden()
    const operator = { login: staff.login, deviceId: device.id, hash: hashToken(token).toString("hex") }
    if (request.method === "GET") return send(response, 200, await managerData(operator))
    if (request.method === "POST") {
      try {
        const body = await readJson(request)
        if (!isRecord(body)) return send(response, 400, { error: "Dados inválidos." })
        const result = await manage(body, operator)
        ordersChanged()
        return send(response, 200, result)
      } catch (error) {
        if (error instanceof ManagementError) return send(response, 409, { error: error.message })
        if (error instanceof SyntaxError) return send(response, 400, { error: "Dados inválidos." })
        throw error
      }
    }
  }
  const canEdit = !terminal && access?.manage && loopbackHosts.has(request.socket.remoteAddress ?? "")
  if (request.method === "GET" && (path === "/api/orders" || path === "/api/queue")) {
    const stockVersion = (await db.serviceState.findUniqueOrThrow({where:{id:1}})).stockVersion
    if (kiosk) {
      const { version } = await db.menuRevision.findFirstOrThrow({ orderBy: { version: "desc" }, select: { version: true } })
      return send(response, 200, { terminal, version, stockVersion })
    }
    const rows = assigned ? await stationQueue(assigned) : await listOrders(terminal === "Delivery")
    const orders = staff?.role === "kitchen" ? rows.filter(o => !o.canceled && (o.status === "new" || o.status === "preparing")).map(kitchenView) : rows
    if (path === "/api/orders") return send(response, 200, orders)
    const version = assigned || !access?.sell ? null : (await db.menuRevision.findFirstOrThrow({
      orderBy: { version: "desc" }, select: { version: true },
    })).version
    const cash = terminal !== "Delivery" && access?.cash && staff ? await drawer(staff) : null
    const couriers = access?.sell ? await db.courier.findMany({ orderBy: { name: "asc" } }) : []
    const changes = await db.orderCorrection.findMany({
      where: { action: { in: ["cancel", "edit"] }, createdAt: { gt: new Date(Date.now() - 300000) },
        order: assigned ? { stationTasks: { some: { station: assigned } } } : terminal === "Delivery" ? { delivery: { isNot: null } } : {} },
      select: { action: true, order: { select: { number: true, orderType: true } } },
      orderBy: { id: "desc" }, take: 12,
    })
    const notices = changes.map(c => ({ delivery: c.order.orderType === "Delivery",
      message: "#" + c.order.number + (c.action === "cancel" ? " cancelado" : " revisado") }))
    const lowStock = access?.sell && !terminal
      ? (await db.ingredient.findMany({select:{onHand:true,reserved:true,minimum:true}}))
        .filter(i => i.onHand.minus(i.reserved).lte(i.minimum)).length : 0
    const plan = access?.sell ? await deliveryPlan() : undefined
    return send(response, 200, { station: assigned, terminal, orders, version, staff, cash, couriers, notices, plan, stockVersion, lowStock })
  }
  const stationMatch = path.match(/^\/api\/orders\/([^/]+)\/stations\/([^/]+)$/)
  if (assigned && (request.method !== "PATCH" || stationMatch?.[2] !== assigned)) {
    return send(response, 403, { error: "Esta tela só pode atualizar a própria estação." })
  }
  if (request.method === "POST" && path === "/api/delivery") {
    if (!staff || !access?.sell) return forbidden()
    try {
      const body = await readJson(request)
      if (!isRecord(body)) return send(response, 400, { error: "Dados inválidos." })
      const operator = { actor: staff.login, deviceId: device.id }
      if (body.action === "add" || body.action === "availability") {
        if (!access.manage) return forbidden()
        await manageCourier(body, operator)
      } else await dispatch(body, operator)
      ordersChanged()
      return send(response, 200, { ok: true })
    } catch (error) {
      if (error instanceof DeliveryError) return send(response, 409, { error: error.message })
      if (error instanceof SyntaxError) return send(response, 400, { error: "Dados inválidos." })
      if (isRecord(error) && error.code === "P2002") return send(response, 409, { error: "Motoboy já cadastrado." })
      throw error
    }
  }
  if (request.method === "GET" && path === "/api/cash/history") {
    if (!staff || !access?.cash) return forbidden()
    const before = url.searchParams.has("before") ? Number(url.searchParams.get("before")) : undefined
    if (before !== undefined && (!Number.isInteger(before) || before < 1 || before > 2147483647))
      return send(response, 400, { error: "Turno inválido." })
    return send(response, 200, await history(staff, before))
  }
  if (request.method === "POST" && path === "/api/cash") {
    if (!staff || !access?.cash) return forbidden()
    try {
      const body = await readJson(request)
      if (!isRecord(body)) return send(response, 400, { error: "Dados inválidos." })
      if ((body.action === "move" || body.action === "reverse") && !access.manage) return forbidden()
      await recordCash(body, staff, device.id)
      ordersChanged()
      return send(response, 200, { ok: true })
    } catch (error) {
      if (error instanceof CashError) return send(response, 409, { error: error.message })
      if (isRecord(error) && error.code === "P2002") return send(response, 409, { error: "Caixa já aberto ou pagamento já registrado." })
      if (error instanceof SyntaxError) return send(response, 400, { error: "Dados inválidos." })
      throw error
    }
  }
  if (path === "/api/menu" && device) {
    if (!kiosk && !access?.sell) return forbidden()
    if (request.method === "GET") {
      const menu = await stockMenu()
      if (kiosk) return send(response, 200, { version: menu.version, stockVersion: menu.stockVersion, items: kioskMenu(menu.items), canEdit: false })
      return send(response, 200, { ...menu, canEdit })
    }
    if (request.method === "POST") {
      if (!canEdit) return send(response, 403, { error: "Use o painel geral no computador do servidor." })
      try {
        const menu = await publish(await readJson(request), device.id)
        ordersChanged()
        return send(response, 200, { ...menu, canEdit })
      } catch (error) {
        if (error instanceof MenuConflict) return send(response, 409, { error: "O cardápio mudou. Reabra o produto antes de publicar." })
        if (error instanceof MenuInvalid) return send(response, 400, { error: error.message })
        if (error instanceof SyntaxError) return send(response, 400, { error: "Dados inválidos." })
        throw error
      }
    }
  }
  if (request.method === "POST" && path === "/api/demo/reset") {
    if (!access?.manage) return forbidden()
    if (await db.ingredient.count()) return send(response, 409, { error: "O controle de estoque impede a restauração." })
    if (await db.cashShift.count()) return send(response, 409, { error: "O histórico do caixa impede a restauração." })
    if (!demo) return send(response, 403, { error: "A restauração só está disponível na base de demonstração." })
    try {
      const orders = await restoreDemoOrders()
      ordersChanged()
      return send(response, 200, orders)
    } catch (error) {
      console.error("Could not restore demo orders:", isRecord(error) ? error.code : "unknown")
      return send(response, 500, { error: "Could not restore demo orders" })
    }
  }
  if (request.method === "POST" && path === "/api/corrections") {
    if (!staff || !access?.sell || kiosk) return forbidden()
    try {
      const body = await readJson(request)
      if (!isRecord(body) || (body.action === "edit" && body.order !== undefined && validateOrder(body.order)))
        return send(response, 400, { error: "Confira os itens do pedido." })
      if (body.action !== "edit" && (terminal || !access.manage)) return forbidden()
      if (terminal === "Delivery" && body.shiftId !== undefined) return forbidden()
      await correctOrder(body, { actor: staff.login, deviceId: device.id }, access.manage,
        body.action === "edit" ? body.order as NewRestaurantOrder : undefined, terminal === "Delivery")
      ordersChanged()
      return send(response, 200, { ok: true })
    } catch (error) {
      if (error instanceof MenuConflict) return send(response, 409, { error: "O cardápio mudou. Reabra o pedido." })
      if (error instanceof CorrectionError || error instanceof MenuInvalid) return send(response, 409, { error: error.message })
      if (error instanceof SyntaxError) return send(response, 400, { error: "Dados inválidos." })
      throw error
    }
  }

  if (request.method === "POST" && path === "/api/orders") {
    if (!kiosk && !access?.sell) return forbidden()
    try {
      const order = await readJson(request)
      const problem = validateOrder(order)
      if (problem) return send(response, 400, { error: problem })
      const sale = order as NewRestaurantOrder
      if (terminal && (sale.customerId !== undefined || !acceptsOrder(terminal, sale))) return forbidden()
      if (kiosk) {
        sale.customer = "Totem"
        sale.createdAt = new Date().toISOString()
        sale.promisedAt = new Date(Date.now() + 20 * 60_000).toISOString()
      }
      const saved = await saveOrder(sale, audit, kiosk)
      ordersChanged()
      return send(response, 201, kiosk ? { number: saved.number, total: saved.total } : saved)
    } catch (error) {
      if (error instanceof DeliveryError) return send(response, 400, { error: error.message })
      if (error instanceof MenuConflict) return send(response, 409, { error: "O cardápio mudou. Revise o pedido." })
      if (error instanceof MenuInvalid) return send(response, 400, { error: error.message })
      if (isRecord(error) && error.code === "P2002") {
        return send(response, 409, { error: "An order with this id or number already exists" })
      }
      if (error instanceof SyntaxError || errorMessage(error) === "Request body is too large") {
        return send(response, 400, { error: errorMessage(error) })
      }
      console.error("Could not save order:", isRecord(error) ? error.code : "unknown")
      return send(response, 500, { error: "Could not save order" })
    }
  }
  const statusMatch = path.match(/^\/api\/orders\/([^/]+)\/status$/)
  if (request.method === "PATCH" && statusMatch) {
    if (!access?.sell) return forbidden()
    try {
      const body = await readJson(request)
      const nextStatus = isRecord(body) && isOrderStatus(body.status) ? body.status : null
      if (!nextStatus) return send(response, 400, { error: "Unknown order status" })
      const orderId = statusMatch[1]
      if (!orderId) return send(response, 400, { error: "Invalid order id" })
      const result = await changeOrder(decodeURIComponent(orderId), { status: nextStatus }, audit, isRecord(body) ? body.revision : undefined)
      if ("error" in result) return send(response, result.statusCode, { error: result.error })
      ordersChanged()
      return send(response, 200, result.order)
    } catch (error) {
      if (error instanceof SyntaxError || errorMessage(error) === "Request body is too large") {
        return send(response, 400, { error: errorMessage(error) })
      }
      console.error("Could not update order:", isRecord(error) ? error.code : "unknown")
      return send(response, 500, { error: "Could not update order" })
    }
  }
  if (request.method === "PATCH" && stationMatch) {
    if (!assigned && !access?.prepare) return forbidden()
    try {
      const body = await readJson(request)
      const stationValue = decodeURIComponent(stationMatch[2] ?? "")
      const station = [...kitchenStations].find((candidate) => candidate === stationValue)
      if (!station) return send(response, 400, { error: "Unknown kitchen station" })
      const taskStatus = isRecord(body) && (body.status === "preparing" || body.status === "ready") ? body.status : null
      if (!taskStatus) return send(response, 400, { error: "Unknown station ticket status" })
      const stationOrderId = stationMatch[1]
      if (!stationOrderId) return send(response, 400, { error: "Invalid order id" })
      const result = await changeOrder(decodeURIComponent(stationOrderId), { station, status: taskStatus }, audit, isRecord(body) ? body.revision : undefined)
      if ("error" in result) return send(response, result.statusCode, { error: result.error })
      ordersChanged()
      return send(response, 200, assigned ? stationView(result.order, assigned) : staff?.role === "kitchen" ? kitchenView(result.order) : result.order)
    } catch (error) {
      if (error instanceof SyntaxError || errorMessage(error) === "Request body is too large") {
        return send(response, 400, { error: errorMessage(error) })
      }
      console.error("Could not update station ticket:", isRecord(error) ? error.code : "unknown")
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

function handle(request: IncomingMessage, response: ServerResponse) {
  void serverHandler(request, response).catch(() => {
    if (response.headersSent) response.destroy()
    else send(response, 503, { error: "Serviço temporariamente indisponível" })
  })
}

const server = tlsCertPath
  ? createHttpsServer({ cert: readFileSync(tlsCertPath), key: readFileSync(tlsKeyPath) }, handle)
  : createHttpServer(handle)

// Both listeners share the same Prisma client, pairing session and SSE subscribers.
const phoneServer = testHost ? createHttpServer(handle) : undefined
server.listen(port, host, () => {
  phoneServer?.listen(8088, testHost, () => console.log(`Phone (HTTP test only): http://${testHost}:8088`))
  console.log(`Restaurant app listening on ${tlsCertPath ? "https" : "http"}://${host}:${port}`)
  console.log("PostgreSQL connected")
  console.log(`Pairing code for this server session: ${pairingCode}`)
})

function close() {
  closeStreams()
  const listeners = phoneServer ? [server, phoneServer] : [server]
  void Promise.all(listeners.map(listener => new Promise<void>(resolveClose => {
    listener.close(() => resolveClose())
  }))).then(() => db.$disconnect())
}

process.once("SIGINT", close)
process.once("SIGTERM", close)
