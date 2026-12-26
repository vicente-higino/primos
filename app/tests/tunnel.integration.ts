// The couriers' internet door, against a local stand-in for Cloudflare and its tunnel program. Nothing leaves this computer.
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createServer, request, type IncomingMessage } from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { isolated } from "./operations.ts"

const host = "entregas.exemplo-primos.com.br", token = "token-ficticio-de-teste-1234567890"
async function text(incoming: IncomingMessage) { let body = ""; for await (const chunk of incoming) body += chunk; return body }

test("couriers reach only their own deliveries from the internet", { skip: !isolated, timeout: 90_000 }, async t => {
  const home = mkdtempSync(join(tmpdir(), "primos-entregador-"))
  type Dns = { id: string; type: string; name: string; content: string; comment?: string; proxied?: boolean }
  const world = { records: [] as Dns[], tunnels: [] as string[], allowTunnel: false }
  const cloud = createServer(async (incoming, response) => {
    const url = new URL(incoming.url!, "http://x"), body = await text(incoming), input = body ? JSON.parse(body) : {}, { method } = incoming
    const json = (status: number, result: unknown) => response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify({ result }))
    if (incoming.headers.authorization !== "Bearer " + token) return json(403, null)
    if (url.pathname === "/zones") return json(200, url.searchParams.get("name") === "exemplo-primos.com.br" ? [{ id: "z1", name: "exemplo-primos.com.br", account: { id: "a1" } }] : [])
    if (url.pathname === "/accounts/a1/cfd_tunnel") {
      if (!world.allowTunnel) return json(403, null)
      if (method === "GET") return json(200, world.tunnels.filter(id => id === url.searchParams.get("uuid")).map(id => ({ id })))
      assert.equal(Buffer.from(input.tunnel_secret, "base64").length, 32)
      const id = randomUUID(); world.tunnels.push(id); return json(200, { id })
    }
    const id = url.pathname.split("/")[4]
    if (method === "POST") { world.records.push({ ...input, id: "r" + world.records.length }); return json(200, world.records.at(-1)) }
    if (method === "DELETE") { world.records = world.records.filter(r => r.id !== id); return json(200, { id }) }
    const { name, type } = Object.fromEntries(url.searchParams)
    return json(200, world.records.filter(r => r.name === name && (!type || r.type === type)))
  })
  const page = createServer((incoming, response) => incoming.url!.includes("api") ? response.writeHead(500).end("API REACHED") : response.writeHead(200).end("<div id=root>"))
  for (const server of [cloud, page]) await new Promise<void>(done => server.listen(0, "127.0.0.1", done))
  const port = (server: typeof cloud) => (server.address() as AddressInfo).port
  // Stands for the tunnel program: reads the same configuration and answers its health address.
  const script = join(home, "fake.mjs")
  writeFileSync(script, `import { readFileSync, writeFileSync } from "node:fs"; import { createServer } from "node:http"
    const config = JSON.parse(readFileSync(process.argv[process.argv.indexOf("--config") + 1], "utf8"))
    writeFileSync(${JSON.stringify(join(home, "env.json"))}, JSON.stringify(process.env))
    createServer((_, r) => r.writeHead(200).end()).listen(Number(config.metrics.split(":")[1]), "127.0.0.1")`)
  Object.assign(process.env, { PRIMOS_HOME: home, PRIMOS_CLOUDFLARE_URL: "http://127.0.0.1:" + port(cloud), API_PORT: String(port(page)) })

  const { db } = await import("../server/db.ts")
  const { createApp } = await import("../server/http/app.ts")
  const { startTunnel, syncTunnel, tunnelStatus, watch } = await import("../server/tunnel.ts")
  const { program } = await import("../server/tunnelEngine.ts")
  const { saveSettings } = await import("../server/settings.ts")
  const { manage } = await import("../server/manager.ts")
  const { saveOrder } = await import("../server/orders.ts")
  const { audit, sale, setup } = await import("./operations.ts")
  Object.assign(program, { file: process.execPath, args: [script] })
  const managerSecret = await setup()
  const app = createApp({ demo: true, tls: false, checkDatabase: async () => ({}) })
  const by = { actor: "teste", deviceId: "teste" }
  const config = () => JSON.parse(readFileSync(join(home, "https", "tunnel-config.yml"), "utf8"))
  const settle = async () => { await syncTunnel(); for (let i = 0; i < 12 && tunnelStatus().phase === "working"; i++) { await new Promise(done => setTimeout(done, Math.min(1000, 100 * 2 ** i))); await watch() } return tunnelStatus() }

  function open(path: string, { method = "GET", headers = {}, body = undefined as object | undefined } = {}) {
    const door = Number(new URL(config().ingress[0].service).port)
    return new Promise<{ status: number; body: string; json: () => any }>((done, fail) => { // eslint-disable-line
      const call = request({ host: "127.0.0.1", port: door, path, method, agent: false, headers: { host, "cf-connecting-ip": "203.0.113.5", ...headers } }, async response => {
        if (path === "/api/events") { response.destroy(); return done({ status: response.statusCode!, body: "", json: () => null }) }
        const answer = await text(response)
        done({ status: response.statusCode!, body: answer, json: () => JSON.parse(answer) })
      })
      call.once("error", fail)
      call.end(body && JSON.stringify(body))
    })
  }
  const enter = (login: string, secret: string, headers = {}) => open("/api/session", { method: "POST", body: { login, secret }, headers })
  /** As the button in Gestão → Dispositivos sends it. */
  let desk = {} as Record<string, string>
  async function approve(id: string, login: string) {
    if (!desk.authorization) {
      const session = await (await app.request("/api/session", { method: "POST", body: JSON.stringify({ login: "gerente", secret: managerSecret }) })).json()
      desk = { authorization: "Bearer " + session.deviceToken, "x-staff-session": session.token }
    }
    return (await app.request("/api/manager", { method: "POST", headers: desk, body: JSON.stringify({ action: "approveOutside", id, login }) })).status
  }
  const stop = startTunnel()
  try {
    const role = await db.role.create({ data: { name: "Entregador", nameKey: "entregador", permissions: ["delivery.own"] } })
    const wide = await db.role.create({ data: { name: "Entregador e balcão", nameKey: "entregador e balcão", permissions: ["delivery.own", "orders.view"] } })
    const secrets: Record<string, string> = {}
    for (const [login, roleId] of [["joao", role.id], ["rita", role.id], ["bia", wide.id]] as const) secrets[login] = (await manage({ action: "add", login, roleId }, "terminal")).secret!
    const [joao, rita] = await Promise.all(["joao", "rita"].map(login => db.courier.create({ data: { name: login, login } })))
    for (const courier of [joao, rita]) {
      const order = await saveOrder(await sale(), audit, false)
      await db.order.update({ where: { id: order.id }, data: { orderType: "Delivery", customer: "Cliente de " + courier.name } })
      await db.delivery.create({ data: { orderId: order.id, address: "Rua de " + courier.name, phone: "11900000000", reference: "", fee: 5, collection: "cash", state: "dispatched", courierId: courier.id, areaName: "Centro", arrival: new Date() } as never })
    }

    await t.test("stays closed until everything is right", async () => {
      assert.equal((await settle()).phase, "off")
      for (const [name, reason] of [["entregas.loja.exemplo-primos.com.br", /logo abaixo/], [host, /Cloudflare Tunnel → Editar/]] as const) {
        await saveSettings({ COURIER_DOMAIN: name, CLOUDFLARE_TOKEN: token }, by)
        assert.match((await settle()).problem, reason)
      }
      world.allowTunnel = true
      world.records = [{ id: "site", type: "A", name: host, content: "203.0.113.9" }]
      assert.match((await settle()).problem, /já é usado/)
      assert.match((await settle()).problem, /já é usado/)
      assert.equal(world.tunnels.length, 1, "each retry keeps the same tunnel")
      assert.deepEqual(world.records.map(r => r.id), ["site"])
      assert.equal(existsSync(join(home, "https", "tunnel-config.yml")), false)
      world.records = []
    })
    await t.test("connects without a router port or our secrets", async () => {
      assert.deepEqual(await settle(), { phase: "ready", origin: "https://" + host, problem: "" })
      assert.deepEqual(world.records.map(r => [r.type, r.content, r.proxied]), [["CNAME", world.tunnels[0] + ".cfargotunnel.com", true]])
      assert.deepEqual(config().ingress[1], { service: "http_status:404" })
      const names = Object.keys(JSON.parse(readFileSync(join(home, "env.json"), "utf8"))).map(name => name.toUpperCase())
      for (const secret of ["DATABASE_URL", "PRIMOS_HOME"]) assert.ok(!names.includes(secret), secret)
    })
    await t.test("only the courier screen's routes exist", async () => {
      const allowed = ["POST /api/session", "DELETE /api/session", "POST /api/session/renew", "POST /api/password", "GET /api/health", "GET /api/events", "GET /api/queue", "POST /api/delivery", "GET /api/setup"]
      const known = new Set(app.routes.filter(route => route.path.startsWith("/api/") && !route.path.includes("*") && route.method !== "ALL").map(route => route.method + " " + route.path))
      assert.ok(known.size > 60, "route list " + known.size)
      for (const entry of known) {
        if (allowed.includes(entry)) continue
        const [method, path] = entry.split(" ")
        assert.equal((await open(path.replace(/:\w+/g, "1"), { method })).status, 404, entry)
      }
      assert.equal((await open("/")).body, "<div id=root>")
      assert.deepEqual((await open("/api/setup")).json(), { needed: false })
      assert.equal((await open("/api/setup", { method: "POST", body: { login: "eu", secret: "senha de teste" } })).status, 404)
      for (const path of ["/./api/settings", "//api/settings", "/%61pi/settings", "/x/../api/settings", "/\\api/settings", "/API/settings", "http://localhost/api/settings", "/%2e/api/settings", "/api%2fsettings"]) {
        const answer = await open(path)
        assert.ok(!answer.body.includes("API REACHED"), path)
      }
    })
    await t.test("managers and wider roles are refused like a wrong password", async () => {
      const wrong = await enter("ninguem", "errada")
      for (const [login, secret] of [["gerente", managerSecret], ["bia", secrets.bia], ["joao", "errada"]]) {
        const answer = await enter(login, secret, { "cf-connecting-ip": "203.0.113." + login.length })
        assert.deepEqual([answer.status, answer.body], [403, wrong.body], login)
      }
      assert.equal(await db.device.count({ where: { outside: { not: null } } }), 0)
      // A real manager session from inside opens nothing here, whatever the headers claim.
      const inside = await (await app.request("/api/session", { method: "POST", body: JSON.stringify({ login: "gerente", secret: managerSecret }) })).json()
      const headers = { authorization: "Bearer " + inside.deviceToken, "x-staff-session": inside.token, "x-forwarded-for": "127.0.0.1" }
      for (const path of ["/api/queue", "/api/events"]) assert.equal((await open(path, { headers })).status, 428)
    })
    let phone = {} as Record<string, string>
    await t.test("a phone waits for a manager, then sees only its own deliveries", async () => {
      const first = await enter("joao", secrets.joao)
      assert.equal(first.status, 202)
      const { pending, deviceToken, token: none } = first.json()
      assert.deepEqual([pending, none], [true, undefined])
      const bearer = { authorization: "Bearer " + deviceToken }
      assert.equal((await open("/api/queue", { headers: bearer })).status, 428)
      assert.equal((await enter("joao", secrets.joao, bearer)).status, 202)
      const device = await db.device.findFirstOrThrow({ where: { outside: "pending" } })
      assert.equal(await approve(device.id, "rita"), 409)
      assert.equal(await approve(device.id, "joao"), 200)
      const shown = await (await app.request("/api/manager", { headers: desk })).json()
      assert.deepEqual(shown.devices.filter((d: { outside: string }) => d.outside).map((d: { outside: string; outsideLogin: string }) => [d.outside, d.outsideLogin]), [["approved", "joao"]])
      const session = (await enter("joao", secrets.joao, bearer)).json()
      phone = { ...bearer, "x-staff-session": session.token }
      await saveSettings({ RESTAURANT_POINT: "-22.81, -43.321" }, by)
      const queue = (await open("/api/queue", { headers: phone })).json()
      assert.deepEqual(queue.restaurant, { lat: -22.81, lng: -43.321 })
      await saveSettings({ RESTAURANT_POINT: null }, by)
      assert.equal((await open("/api/queue", { headers: phone })).json().restaurant, undefined)
      assert.deepEqual(queue.orders.map((o: { customer: string }) => o.customer), ["Cliente de joao"])
      assert.ok(!JSON.stringify(queue).includes("rita"))
      assert.equal((await open("/api/events", { headers: phone })).status, 200)
      const other = await db.delivery.findFirstOrThrow({ where: { courierId: rita.id } })
      assert.equal((await open("/api/delivery", { method: "POST", headers: phone, body: { action: "fail", orderId: other.orderId, version: other.version, reason: "x" } })).status, 409)
      const own = await db.delivery.findFirstOrThrow({ where: { courierId: joao.id } })
      assert.equal((await open("/api/delivery", { method: "POST", headers: phone, body: { action: "fail", orderId: own.orderId, version: own.version, reason: "Ninguém atendeu" } })).status, 200)
      // Recorded without signal and sent later: the door takes it once, and answers a repeat the same way.
      const back = { id: randomUUID(), owner: { login: "joao", device: queue.device }, action: "return", orderId: own.orderId, version: own.version + 1, reason: "Devolvido à loja" }
      assert.equal(queue.device, device.id)
      const answers = [await open("/api/delivery", { method: "POST", headers: phone, body: back }), await open("/api/delivery", { method: "POST", headers: phone, body: back })]
      assert.deepEqual(answers.map(answer => [answer.status, answer.json()]), Array(2).fill([200, { ok: true, id: back.id, state: "returned" }]))
      assert.equal(await db.deliveryEvent.count({ where: { orderId: own.orderId, state: "returned" } }), 1)
      const foreign = await open("/api/delivery", { method: "POST", headers: phone, body: { ...back, id: randomUUID(), orderId: other.orderId, version: other.version } })
      assert.deepEqual([foreign.status, foreign.json().code], [409, "reassigned"])
      for (const action of ["assign", "depart", "batch"])
        assert.equal((await open("/api/delivery", { method: "POST", headers: phone, body: { ...back, id: randomUUID(), action, courierId: joao.id } })).status, 409, action)
      await db.delivery.update({ where: { orderId: own.orderId }, data: { state: "dispatched" } })
      // Another courier on the same phone asks again and ends the first one's approval.
      assert.equal((await enter("rita", secrets.rita, bearer)).status, 202)
      assert.equal((await open("/api/queue", { headers: phone })).status, 428)
      assert.equal((await open("/api/delivery", { method: "POST", headers: phone, body: back })).status, 428, "not even a repeat")
      assert.equal((await enter("joao", secrets.joao, bearer)).status, 202)
      assert.equal(await approve(device.id, "joao"), 200)
      phone["x-staff-session"] = (await enter("joao", secrets.joao, bearer)).json().token
      for (let i = 0; i < 6; i++) await enter("rita", secrets.rita)
      assert.ok(await db.device.count({ where: { outsideLogin: "rita" } }) <= 3, "requests do not pile up")
    })
    await t.test("a courier changes the password from an approved phone only", async () => {
      const change = (secret: string, password: string, headers = {}) => open("/api/password", { method: "POST", headers, body: { secret, password } })
      assert.equal((await change(secrets.joao, "senha nova do joao")).status, 401)
      assert.equal((await change("errada", "senha nova do joao", phone)).status, 403)
      assert.equal((await change(secrets.joao, "senha nova do joao", phone)).status, 200)
      secrets.joao = "senha nova do joao"
      assert.equal((await open("/api/queue", { headers: phone })).status, 200, "the phone stays signed in and approved")
    })
    await t.test("guessing is slowed and does not lock out an approved phone", async () => {
      const codes = []
      for (let i = 0; i < 6; i++) codes.push((await enter("joao", "chute " + i, { "cf-connecting-ip": "198.51.100." + i })).status)
      assert.deepEqual(codes, [403, 403, 403, 403, 403, 429])
      assert.equal((await enter("joao", secrets.joao, { authorization: phone.authorization })).status, 200)
      const right = new Set<number>()
      for (let i = 0; i < 32; i++) right.add((await enter("rita", secrets.rita)).status)
      assert.ok(right.has(429), "right passwords are limited too")
    })
    await t.test("a wider role or a revoked phone loses access at once", async () => {
      phone["x-staff-session"] = (await enter("joao", secrets.joao, { authorization: phone.authorization })).json().token
      assert.equal((await open("/api/queue", { headers: phone })).status, 200)
      await db.role.update({ where: { id: role.id }, data: { permissions: ["delivery.own", "cash.operate"] } })
      assert.equal((await open("/api/queue", { headers: phone })).status, 428)
      await db.role.update({ where: { id: role.id }, data: { permissions: ["delivery.own"] } })
      assert.equal((await open("/api/queue", { headers: phone })).status, 200)
      const device = await db.device.findFirstOrThrow({ where: { outside: "approved" } })
      await manage({ action: "revokeDevice", id: device.id }, "terminal")
      assert.equal((await open("/api/delivery", { method: "POST", headers: phone, body: { id: randomUUID(), owner: { login: "joao", device: device.id }, action: "fail", orderId: "x", version: 0, reason: "x" } })).status, 401)
      assert.equal((await open("/api/queue", { headers: phone })).status, 401)
    })
    await t.test("the program is started again, and turning it off closes everything", async () => {
      const pid = Number(readFileSync(join(home, "https", "tunnel.pid"), "utf8"))
      process.kill(pid)
      await new Promise(done => setTimeout(done, 300))
      await watch()
      assert.notEqual(Number(readFileSync(join(home, "https", "tunnel.pid"), "utf8")), pid)
      assert.equal((await settle()).phase, "ready")
      const last = Number(readFileSync(join(home, "https", "tunnel.pid"), "utf8"))
      await saveSettings({ COURIER_DOMAIN: null }, by)
      assert.deepEqual(await settle(), { phase: "off", origin: null, problem: "" })
      assert.deepEqual(world.records, [])
      await new Promise(done => setTimeout(done, 300))
      assert.throws(() => process.kill(last, 0))
      await assert.rejects(open("/"))
    })
  } finally {
    stop()
    for (const server of [cloud, page]) { server.close(); server.closeAllConnections() }
    await db.$disconnect()
    rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
})
