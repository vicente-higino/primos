import { createHash, randomBytes } from "node:crypto"
import { canSignIn, terminals } from "../../src/terminals.ts"
import { permissions } from "../../src/staff.ts"
import { employee, renewSession, signIn, signOut } from "../access.ts"
import { db } from "../db.ts"
import { ordersChanged } from "../live.ts"
import { activeStations, stationNames } from "../stations.ts"
import { terminalAllows } from "../terminals.ts"
import { createFirstManager, needsManager } from "../manager.ts"
import { dedicatedInput, loginInput, setupInput } from "./access.ts"
import { forbidden, InputError, operator, parse, peer, readJson, type Api, type RequestContext } from "./context.ts"

function hashToken(token: string): Buffer {
  return createHash("sha256").update(token).digest()
}

function throttle() {
  const attempts = new Map<string, { failures: number; windowEndsAt: number; blockedUntil: number }>()
  function rateLimit(ip: string): number {
    const attempt = attempts.get(ip)
    if (!attempt) return 0
    const now = Date.now()
    if (attempt.blockedUntil > now) return attempt.blockedUntil - now
    if (attempt.windowEndsAt <= now) attempts.delete(ip)
    return 0
  }

  function recordFailure(ip: string): void {
    const now = Date.now()
    const attempt = attempts.get(ip)
    const next = !attempt || attempt.windowEndsAt <= now
      ? { failures: 1, windowEndsAt: now + 10 * 60_000, blockedUntil: 0 }
      : { ...attempt, failures: attempt.failures + 1 }
    if (next.failures >= 5) next.blockedUntil = now + 10 * 60_000
    attempts.set(ip, next)
  }

  return { rateLimit, recordFailure, clear: (key: string) => attempts.delete(key) }
}

export function registerAccess(app: Api) {
  const { rateLimit, recordFailure, clear } = throttle()
  // First run: while no staff account exists, whoever opens the app creates the manager.
  app.get("/api/setup", async c => c.json({ needed: await needsManager() }))
  app.post("/api/setup", async c => {
    const { login, secret } = parse(setupInput, await readJson(c),
      "Use um usuário de 2 a 32 letras minúsculas, números, pontos, traços ou sublinhados e uma senha de 8 a 128 caracteres.")
    await createFirstManager(login, secret)
    return c.json({ ok: true }, 201)
  })

  // Only a request without a bearer can enroll. Never downgrade a rejected
  // device credential or a dedicated terminal to a new general screen.
  async function login(c: RequestContext, device?: RequestContext["var"]["device"]) {
    if (device?.station || device?.terminal === "Kiosk") forbidden()
    const bucket = device ? "staff:" + device.id : "enroll:" + peer(c)
    if (rateLimit(bucket)) return c.json({ error: "Aguarde 10 minutos antes de tentar novamente." }, 429)
    const credentials = parse(loginInput, await readJson(c), "Confira o usuário e a senha.")
    recordFailure(bucket)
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
    const station = target ? null : assignment
    await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "ServiceState" WHERE id = 1 FOR UPDATE`
      const valid = await tx.staffSession.findFirst({ where: {
        hash: c.var.sessionHash, deviceId, login: actor, expiresAt: { gt: new Date() },
        staff: { enabled: true, role: { OR: [{ system: true }, { permissions: { has: "devices.manage" } }] } },
      } })
      if (!valid) forbidden()
      if (station && !(await activeStations(tx)).has(station)) throw new InputError("Estação arquivada ou inexistente. Escolha outra.")
      await tx.device.update({ where: { id: deviceId }, data: {
        name: deviceName, terminal: target ?? null, station, tokenHash: hashToken(token).toString("hex"),
      } })
      await tx.staffSession.deleteMany({ where: { deviceId } })
      await tx.managementEvent.create({ data: { actor, deviceId, action: "Tela dedicada", target: deviceName,
        detail: station ? (await stationNames(tx))(station) : assignment } })
    })
    ordersChanged()
    return c.json({ token })
  })
}
