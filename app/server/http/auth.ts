import { createHash, randomBytes } from "node:crypto"
import { canSignIn, terminals } from "../../src/terminals.ts"
import { permissions } from "../../src/staff.ts"
import { changePassword, checkAccount, employee, mayEnter, renewSession, requestOutside, signIn, signOut } from "../access.ts"
import { db } from "../db.ts"
import { ordersChanged } from "../live.ts"
import { screenStations } from "../../src/stations.ts"
import { screenAssignment, stationNames } from "../stations.ts"
import { touch } from "../presence.ts"
import { terminalAllows } from "../terminals.ts"
import { createFirstManager, needsManager } from "../manager.ts"
import { dedicatedInput, loginInput, passwordInput, setupInput } from "./access.ts"
import { forbidden, InputError, operator, outside, parse, peer, readJson, type Api, type Door, type RequestContext } from "./context.ts"

function hashToken(token: string): Buffer {
  return createHash("sha256").update(token).digest()
}

function throttle(limit = 5) {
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
    if (next.failures >= limit) next.blockedUntil = now + 10 * 60_000
    attempts.set(ip, next)
  }

  return { rateLimit, recordFailure, clear: (key: string) => attempts.delete(key) }
}

export function registerAccess(app: Api) {
  const { rateLimit, recordFailure, clear } = throttle()
  // Right passwords count too on the internet door: each one costs work and an audit entry.
  const entries = throttle(30)
  const passwords = throttle()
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
    const door = outside(c)
    if (door) return outsideLogin(c, door, device)
    const bucket = device ? "staff:" + device.id : "enroll:" + peer(c)
    // Read first: nothing may wait between the check and the count, or attempts sent at once all pass.
    const credentials = parse(loginInput, await readJson(c), "Confira o usuário e a senha.")
    if (rateLimit(bucket)) return c.json({ error: "Aguarde 10 minutos antes de tentar novamente." }, 429)
    recordFailure(bucket)
    const session = await signIn(device?.id ?? null, credentials.login, credentials.secret, device?.terminal ?? null)
    if (!session) return c.json({ error: "Usuário ou senha inválidos." }, 403)
    clear(bucket)
    ordersChanged()
    return c.json(session)
  }
  // The internet doors. One answer for every refusal, so it never tells which accounts exist or what they can do.
  async function outsideLogin(c: RequestContext, door: Door, device?: RequestContext["var"]["device"]) {
    const credentials = parse(loginInput, await readJson(c), "Confira o usuário e a senha.")
    // Guessing from elsewhere must not lock someone out of the phone already approved for them.
    const known = device?.outside === "approved" && device.outsideLogin === credentials.login
    const buckets = [known ? "outside-device:" + device.id : peer(c), ...(known ? [] : ["outside-login:" + credentials.login])]
    if (buckets.some(rateLimit) || entries.rateLimit(credentials.login)) return c.json({ error: "Aguarde 10 minutos antes de tentar novamente." }, 429)
    buckets.forEach(recordFailure)
    const account = await checkAccount(credentials.login, credentials.secret)
    if (!account || !mayEnter(door, account.permissions)) return c.json({ error: "Usuário ou senha inválidos." }, 403)
    buckets.forEach(clear)
    entries.recordFailure(account.login)
    if (device?.outside === "approved" && device.outsideLogin === account.login) {
      const session = await signIn(device.id, credentials.login, credentials.secret, null)
      return session ? c.json(session) : c.json({ error: "Usuário ou senha inválidos." }, 403)
    }
    const deviceToken = await requestOutside(device?.id ?? null, account.login)
    ordersChanged()
    return c.json({ pending: true, deviceToken }, 202)
  }
  app.post("/api/session", (c, next) => c.req.header("authorization") === undefined ? login(c) : next())

  app.use("/api/*", async (c, next) => {
    const authorization = c.req.header("authorization") ?? ""
    const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : ""
    const device = token && await db.device.findUnique({
      where: { tokenHash: hashToken(token).toString("hex") }, select: { id: true, station: true, otherStations: true, terminal: true, outside: true, outsideLogin: true },
    })
    if (!device) return c.json({ error: "Dispositivo não registrado" }, 401)
    c.set("device", device)
    touch(device.id)
    await next()
  })

  // A screen confirms the stream's heartbeat. Reading the device above already recorded it, whatever its assignment.
  app.post("/api/presence", c => c.body(null, 204))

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
    const stations = screenStations(c.var.device)
    const token = c.req.header("x-staff-session") ?? ""
    const needsStaff = !station && terminal !== "Kiosk"
    const staff = needsStaff ? await employee(id, token) : null
    if (needsStaff && (!staff || !canSignIn(terminal, staff)))
      return c.json({ error: "Entre com sua conta de funcionário." }, 428)
    // Read on every request, so a changed role or a withdrawn approval applies at once.
    const door = outside(c)
    if (door && !(staff && mayEnter(door, staff.permissions) && c.var.device.outside === "approved" && c.var.device.outsideLogin === staff.login))
      return c.json({ error: door === "manager" ? "Entre com uma conta liberada para uso fora do restaurante." : "Entre com sua conta de entregador." }, 428)
    const { method, path } = c.req
    if (terminal && !terminalAllows(terminal, method, path)) forbidden()
    // KDS screens may also mark ingredients Esgotado; the route refuses edits without a staff login. A batch or a loss needs a cook's PIN.
    if (station && !(method === "GET" && ["/api/events", "/api/queue", "/api/orders", "/api/ingredients", "/api/production", "/api/losses"].includes(path))
      && !(method === "POST" && ["/api/ingredients", "/api/production", "/api/losses"].includes(path))
      && !(method === "PATCH" && /^\/api\/orders\/[^/]+\/stations\/[^/]+$/.test(path) && stations.some(own => path.endsWith("/" + own))))
      throw new InputError("Esta tela só pode atualizar as próprias estações.", 403)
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

  // Every signed-in employee, on any screen that takes a login. Counted per account, across its screens.
  app.post("/api/password", async c => {
    const { staff, device, sessionHash } = c.var
    if (!staff) forbidden()
    const { secret, password } = parse(passwordInput, await readJson(c),
      "Use uma senha de 8 a 128 caracteres, sem quebras de linha e não apenas espaços.")
    if (passwords.rateLimit(staff.login)) return c.json({ error: "Aguarde 10 minutos antes de tentar novamente." }, 429)
    passwords.recordFailure(staff.login)
    if (!await changePassword(staff.login, secret, password, device.id, sessionHash)) return c.json({ error: "Senha atual incorreta." }, 403)
    passwords.clear(staff.login)
    ordersChanged()
    return c.json({ ok: true })
  })

  app.post("/api/device/dedicate", async c => {
    const { actor, deviceId } = operator(c, "devices.manage", true)
    const { deviceName, assignment, otherStations } = parse(dedicatedInput, await readJson(c))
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
      const kitchen = station ? await screenAssignment(tx, [station, ...otherStations]) : null
      if (station && !kitchen) throw new InputError("Estação arquivada ou inexistente. Escolha outra.")
      await tx.device.update({ where: { id: deviceId }, data: {
        name: deviceName, terminal: target ?? null, station: null, otherStations: [], ...kitchen, tokenHash: hashToken(token).toString("hex"),
      } })
      await tx.staffSession.deleteMany({ where: { deviceId } })
      const names = await stationNames(tx)
      await tx.managementEvent.create({ data: { actor, deviceId, action: "Tela dedicada", target: deviceName,
        detail: kitchen ? screenStations(kitchen).map(names).join(" + ") : assignment } })
    })
    ordersChanged()
    return c.json({ token })
  })
}
