import { createHash, randomBytes, randomUUID } from "node:crypto"
import { stations } from "../../src/domain.ts"
import { canSignIn, terminals } from "../../src/terminals.ts"
import { permissions } from "../../src/staff.ts"
import { employee, renewSession, signIn, signOut } from "../access.ts"
import { db } from "../db.ts"
import { ordersChanged } from "../live.ts"
import { terminalAllows } from "../terminals.ts"
import { assignmentInput, dedicatedInput, loginInput, pairingCodeInput } from "./access.ts"
import type { PairingCode } from "./pairing.ts"
import { forbidden, InputError, operator, parse, peer, readJson, type Api, type RequestContext } from "./context.ts"

function hashToken(token: string): Buffer {
  return createHash("sha256").update(token).digest()
}

function throttle() {
  const pairingAttempts = new Map<string, { failures: number; windowEndsAt: number; blockedUntil: number }>()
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

  return { pairingRateLimit, recordPairingFailure, clear: (key: string) => pairingAttempts.delete(key) }
}

export function registerAccess(app: Api, pairing: PairingCode) {
  const { pairingRateLimit, recordPairingFailure, clear } = throttle()
  app.post("/api/pair", async c => {
    const ip = peer(c)
    if (pairingRateLimit(ip)) return c.json({ error: "Muitas tentativas. Aguarde alguns minutos antes de tentar novamente." }, 429)
    const body = await readJson(c)
    const code = pairingCodeInput.safeParse(body)
    if (!pairing.matches(code.success ? code.data.pairingCode : "")) {
      recordPairingFailure(ip)
      return c.json({ error: "Código de pareamento inválido" }, 401)
    }
    const { station, terminal, deviceName } = parse(assignmentInput, body, "Estação inválida")
    const token = randomBytes(32).toString("base64url")
    const deviceId = randomUUID()
    try {
      await db.$transaction([
        db.device.create({ data: { id: deviceId, name: deviceName, terminal, station: station ?? null, tokenHash: hashToken(token).toString("hex") } }),
        db.managementEvent.create({ data: { actor: "Código de pareamento", deviceId, action: "Tela pareada", target: deviceName, detail: deviceId } }),
      ])
    } catch {
      return c.json({ error: "Não foi possível parear este dispositivo" }, 500)
    }
    ordersChanged()
    clear(ip)
    return c.json({ token, deviceId, deviceName }, 201)
  })

  // Only a request without a bearer can enroll. Never downgrade a rejected
  // device credential or a dedicated terminal to a new general screen.
  async function login(c: RequestContext, device?: RequestContext["var"]["device"]) {
    if (device?.station || device?.terminal === "Kiosk") forbidden()
    const bucket = device ? "staff:" + device.id : "enroll:" + peer(c)
    if (pairingRateLimit(bucket)) return c.json({ error: "Aguarde 10 minutos antes de tentar novamente." }, 429)
    const credentials = parse(loginInput, await readJson(c), "Confira o usuário e a senha.")
    recordPairingFailure(bucket)
    const session = await signIn(device?.id ?? null, credentials.login, credentials.secret, device?.terminal ?? null)
    if (!session) return c.json({ error: "Usuário ou senha inválidos." }, 403)
    clear(bucket)
    ordersChanged()
    return c.json(session)
  }
  app.post("/api/session", (c, next) => c.req.header("authorization") === undefined ? login(c) : next())

  app.use("/api/*", async (c, next) => {
    const authorization = c.req.header("authorization") ?? ""
    const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : ""
    const device = token && await db.device.findUnique({
      where: { tokenHash: hashToken(token).toString("hex") }, select: { id: true, station: true, terminal: true },
    })
    if (!device) return c.json({ error: "Dispositivo não registrado" }, 401)
    c.set("device", device)
    await next()
  })

  app.post("/api/session", c => login(c, c.var.device))
  app.delete("/api/session", async c => {
    const { device } = c.var
    if (device.station || device.terminal === "Kiosk") forbidden()
    await signOut(device.id, c.req.header("x-staff-session") ?? "")
    ordersChanged()
    return c.json({ ok: true })
  })

  app.use("/api/*", async (c, next) => {
    const { id, station, terminal } = c.var.device
    const token = c.req.header("x-staff-session") ?? ""
    const needsStaff = !station && terminal !== "Kiosk"
    const staff = needsStaff ? await employee(id, token) : null
    if (needsStaff && (!staff || !canSignIn(terminal, staff)))
      return c.json({ error: "Entre com sua conta de funcionário." }, 428)
    const { method, path } = c.req
    if (terminal && !terminalAllows(terminal, method, path)) forbidden()
    // KDS screens may also mark ingredients Esgotado; the route refuses edits without a staff login.
    if (station && !(method === "GET" && ["/api/events", "/api/queue", "/api/orders", "/api/ingredients"].includes(path))
      && !(method === "POST" && path === "/api/ingredients")
      && !(method === "PATCH" && /^\/api\/orders\/[^/]+\/stations\/[^/]+$/.test(path) && path.endsWith("/" + station)))
      throw new InputError("Esta tela só pode atualizar a própria estação.", 403)
    c.set("staff", staff)
    c.set("sessionHash", hashToken(token).toString("hex"))
    c.set("access", staff && permissions(staff))
    c.set("audit", { actor: staff?.login, deviceId: id })
    await next()
  })

  app.post("/api/session/renew", async c => {
    if (!c.var.staff) forbidden()
    if (!await renewSession(c.var.device.id, c.var.sessionHash))
      return c.json({ error: "Entre com sua conta de funcionário." }, 428)
    return c.json({ ok: true })
  })

  app.post("/api/device/dedicate", async c => {
    const { actor, deviceId } = operator(c, "devices.manage", true)
    const { deviceName, assignment } = parse(dedicatedInput, await readJson(c))
    const token = randomBytes(32).toString("base64url")
    const target = terminals.find(t => t === assignment)
    const station = target ? null : stations.find(s => s === assignment)
    await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "ServiceState" WHERE id = 1 FOR UPDATE`
      const valid = await tx.staffSession.findFirst({ where: {
        hash: c.var.sessionHash, deviceId, login: actor, expiresAt: { gt: new Date() },
        staff: { enabled: true, role: { OR: [{ system: true }, { permissions: { has: "devices.manage" } }] } },
      } })
      if (!valid) forbidden()
      await tx.device.update({ where: { id: deviceId }, data: {
        name: deviceName, terminal: target ?? null, station, tokenHash: hashToken(token).toString("hex"),
      } })
      await tx.staffSession.deleteMany({ where: { deviceId } })
      await tx.managementEvent.create({ data: { actor, deviceId, action: "Tela dedicada", target: deviceName, detail: assignment } })
    })
    ordersChanged()
    return c.json({ token })
  })
}
