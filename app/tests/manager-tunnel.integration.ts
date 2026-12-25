// The managers' internet door, against local stand-ins for Cloudflare, its tunnel program and Access. Nothing leaves this computer.
import assert from "node:assert/strict"
import { generateKeyPairSync, randomUUID, sign } from "node:crypto"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createServer, request, type IncomingMessage } from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { isolated } from "./operations.ts"

const host = "gestao.exemplo-primos.com.br", token = "token-ficticio-de-teste-1234567890"
const team = "exemplo-primos.cloudflareaccess.com", audience = "ab".repeat(32)
async function text(incoming: IncomingMessage) { let body = ""; for await (const chunk of incoming) body += chunk; return body }

test("managers work from the internet behind three locks", { skip: !isolated, timeout: 120_000 }, async t => {
  const home = mkdtempSync(join(tmpdir(), "primos-gerencia-"))
  type Dns = { id: string; type: string; name: string; content: string; comment?: string; proxied?: boolean }
  const world = { records: [] as Dns[], tunnels: [] as string[] }
  const [ours, foreign, next] = [1, 2, 3].map(() => generateKeyPairSync("rsa", { modulusLength: 2048 }))
  const jwk = (pair: typeof ours, kid: string) => ({ ...pair.publicKey.export({ format: "jwk" }), kid, alg: "RS256", use: "sig" })
  const published = [jwk(ours, "k1")]
  let looked = 0
  const cloud = createServer(async (incoming, response) => {
    const url = new URL(incoming.url!, "http://x"), body = await text(incoming), input = body ? JSON.parse(body) : {}, { method } = incoming
    const json = (status: number, value: unknown) => response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(value))
    if (url.pathname === "/cdn-cgi/access/certs") { looked++; return json(200, { keys: published }) }
    if (incoming.headers.authorization !== "Bearer " + token) return json(403, { result: null })
    if (url.pathname === "/zones") return json(200, { result: url.searchParams.get("name") === "exemplo-primos.com.br" ? [{ id: "z1", name: "exemplo-primos.com.br", account: { id: "a1" } }] : [] })
    if (url.pathname === "/accounts/a1/cfd_tunnel") {
      if (method === "GET") return json(200, { result: world.tunnels.filter(id => id === url.searchParams.get("uuid")).map(id => ({ id })) })
      const id = randomUUID(); world.tunnels.push(id); return json(200, { result: { id } })
    }
    const id = url.pathname.split("/")[4]
    if (method === "POST") { world.records.push({ ...input, id: "r" + world.records.length }); return json(200, { result: world.records.at(-1) }) }
    if (method === "DELETE") { world.records = world.records.filter(r => r.id !== id); return json(200, { result: { id } }) }
    const { name, type } = Object.fromEntries(url.searchParams)
    return json(200, { result: world.records.filter(r => r.name === name && (!type || r.type === type)) })
  })
  const page = createServer((incoming, response) => incoming.url!.includes("api") ? response.writeHead(500).end("API REACHED") : response.writeHead(200).end("<div id=root>"))
  for (const server of [cloud, page]) await new Promise<void>(done => server.listen(0, "127.0.0.1", done))
  const port = (server: typeof cloud) => (server.address() as AddressInfo).port
  const script = join(home, "fake.mjs")
  writeFileSync(script, `import { readFileSync } from "node:fs"; import { createServer } from "node:http"
    const config = JSON.parse(readFileSync(process.argv[process.argv.indexOf("--config") + 1], "utf8"))
    createServer((_, r) => r.writeHead(200).end()).listen(Number(config.metrics.split(":")[1]), "127.0.0.1")`)
  const address = "http://127.0.0.1:" + port(cloud)
  Object.assign(process.env, { PRIMOS_HOME: home, PRIMOS_CLOUDFLARE_URL: address, PRIMOS_ACCESS_URL: address, API_PORT: String(port(page)) })

  const { db } = await import("../server/db.ts")
  const { createApp } = await import("../server/http/app.ts")
  const { startManagerTunnel, syncManagerTunnel, managerTunnelStatus, watchManagerTunnel } = await import("../server/managerTunnel.ts")
  const { program } = await import("../server/tunnelEngine.ts")
  const { saveSettings } = await import("../server/settings.ts")
  const { manage } = await import("../server/manager.ts")
  const { setup } = await import("./operations.ts")
  Object.assign(program, { file: process.execPath, args: [script] })
  const managerSecret = await setup()
  const app = createApp({ demo: true, tls: false, checkDatabase: async () => ({}) })
  const by = { actor: "teste", deviceId: "teste" }, configFile = join(home, "https", "manager-tunnel-config.yml")
  const settle = async () => { await syncManagerTunnel(); for (let i = 0; i < 12 && managerTunnelStatus().phase === "working"; i++) { await new Promise(done => setTimeout(done, Math.min(1000, 100 * 2 ** i))); await watchManagerTunnel() } return managerTunnelStatus() }

  const pass = (claims: object = {}, { kid = "k1", alg = "RS256", pair = ours } = {}) => {
    const now = Math.floor(Date.now() / 1000), part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url")
    const signed = part({ alg, kid, typ: "JWT" }) + "." + part({ iss: "https://" + team, aud: [audience], iat: now, nbf: now, exp: now + 3600, email: "gerente@exemplo.com.br", ...claims })
    return signed + "." + (alg === "none" ? "" : sign("RSA-SHA256", Buffer.from(signed), pair.privateKey).toString("base64url"))
  }
  type Options = { method?: string; headers?: Record<string, string>; body?: object; visit?: string | null }
  const call = (path: string, { method = "GET", headers = {}, body, visit = pass() }: Options, answered: (response: IncomingMessage) => void, failed: (error: Error) => void) =>
    request({ host: "127.0.0.1", port: Number(new URL(JSON.parse(readFileSync(configFile, "utf8")).ingress[0].service).port), path, method, agent: false,
      headers: { host, "cf-connecting-ip": "203.0.113.5", ...(visit === null ? {} : { "cf-access-jwt-assertion": visit }), ...headers } }, answered).once("error", failed).end(body && JSON.stringify(body))
  const open = (path: string, options: Options = {}) => new Promise<{ status: number; body: string; json: () => any }>((done, fail) => { // eslint-disable-line
    call(path, options, async response => { const answer = await text(response); done({ status: response.statusCode!, body: answer, json: () => JSON.parse(answer) }) }, fail)
  })
  const enter = (login: string, secret: string, headers = {}) => open("/api/session", { method: "POST", body: { login, secret }, headers })
  let desk = {} as Record<string, string>
  const inside = async (path: string, body?: object) => app.request(path, { headers: desk, ...(body && { method: "POST", body: JSON.stringify(body) }) })
  const stop = startManagerTunnel()
  try {
    const session = await (await app.request("/api/session", { method: "POST", body: JSON.stringify({ login: "gerente", secret: managerSecret }) })).json()
    desk = { authorization: "Bearer " + session.deviceToken, "x-staff-session": session.token }
    const roles = { chefe: ["orders.view", "menu.edit", "settings.manage", "remote.access"], balcao: ["orders.view", "menu.edit"], entregador: ["delivery.own"] }
    const secrets: Record<string, string> = {}, ids: Record<string, number> = {}
    for (const [name, permissions] of Object.entries(roles)) {
      ids[name] = (await db.role.create({ data: { name, nameKey: name, permissions } })).id
      secrets[name] = (await manage({ action: "add", login: name, roleId: ids[name] }, "terminal")).secret!
    }

    await t.test("stays closed until it knows whose signature to accept", async () => {
      assert.equal((await settle()).phase, "off")
      for (const values of [{ MANAGER_DOMAIN: host, CLOUDFLARE_TOKEN: token }, { MANAGER_TEAM: team }]) {
        await saveSettings(values, by)
        assert.match((await settle()).problem, /código AUD/)
        assert.equal(existsSync(configFile), false)
        assert.deepEqual(world.records, [])
      }
      await saveSettings({ MANAGER_AUDIENCE: audience }, by)
      assert.deepEqual(await settle(), { phase: "ready", origin: "https://" + host, problem: "" })
      assert.deepEqual(world.records.map(r => [r.type, r.name, r.proxied]), [["CNAME", host, true]])
    })
    await t.test("nothing answers without Cloudflare's signature for this address", async () => {
      const other = pass().split("."), changed = [other[0], Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(other[1], "base64url").toString()), email: "outro@exemplo.com.br" })).toString("base64url"), other[2]].join(".")
      const past = Math.floor(Date.now() / 1000) - 5
      const bad: [string, string | null][] = [["none", null], ["garbage", "a.b.c"], ["empty", ""], ["another key", pass({}, { pair: foreign })], ["unknown key", pass({}, { kid: "k9", pair: foreign })],
        ["unsigned", pass({}, { alg: "none" })], ["changed", changed], ["expired", pass({ exp: past })], ["another app", pass({ aud: ["cd".repeat(32)] })], ["another team", pass({ iss: "https://outra.cloudflareaccess.com" })],
        ["a machine", pass({ email: undefined, common_name: "robo" })], ["not yet", pass({ nbf: past + 3600 })]]
      for (const [name, visit] of bad) for (const path of ["/", "/api/health", "/api/setup", "/api/queue"]) assert.equal((await open(path, { visit })).status, 403, name + " " + path)
      assert.ok(looked <= 2, "strangers cannot make this computer ask again and again: " + looked)
      assert.equal((await open("/")).body, "<div id=root>")
      assert.equal((await open("/api/health")).status, 200)
    })
    await t.test("what belongs inside does not exist here", async () => {
      assert.deepEqual((await open("/api/setup")).json(), { needed: false })
      for (const path of ["/api/setup", "/api/./setup", "/api/x/../setup", "/api/%73etup", "/api/print-agent/enroll", "/api/print-agent/poll", "/api/print%2dagent/poll", "/api/device/dedicate"])
        assert.equal((await open(path, { method: "POST", body: { login: "eu", secret: "senha de teste" } })).status, 404, path)
      assert.equal((await open("/api/open")).status, 404)
      for (const path of ["/./api/settings", "//api/settings", "/%61pi/settings", "/x/../api/settings", "/API/settings", "http://localhost/api/settings", "/api%2fsettings"])
        assert.ok(!(await open(path)).body.includes("API REACHED"), path)
    })
    await t.test("only roles allowed outside may ask, and all others look like a wrong password", async () => {
      const wrong = await enter("ninguem", "errada")
      for (const [login, secret] of [["balcao", secrets.balcao], ["entregador", secrets.entregador], ["chefe", "errada"]]) {
        const answer = await enter(login, secret, { "cf-connecting-ip": "203.0.113." + login.length })
        assert.deepEqual([answer.status, answer.body], [403, wrong.body], login)
      }
      assert.equal(await db.device.count({ where: { outside: { not: null } } }), 0)
      // A session from inside opens nothing here: that screen was never approved for outside.
      assert.equal((await open("/api/settings", { headers: desk })).status, 428)
    })
    let phone = {} as Record<string, string>
    const signIn = async (login: string) => {
      const asked = await enter(login, login === "gerente" ? managerSecret : secrets[login])
      assert.equal(asked.status, 202)
      const bearer = { authorization: "Bearer " + asked.json().deviceToken }
      for (const path of ["/api/queue", "/api/settings", "/api/data"]) assert.equal((await open(path, { headers: bearer })).status, 428)
      const { devices } = await (await inside("/api/manager")).json(), waiting = devices.find((d: { outside: string }) => d.outside === "pending")
      assert.deepEqual([waiting.outsideLogin, waiting.manager], [login, true])
      assert.equal((await inside("/api/manager", { action: "approveOutside", id: waiting.id, login })).status, 200)
      const { token: signed } = (await enter(login, login === "gerente" ? managerSecret : secrets[login], bearer)).json()
      return { id: waiting.id as string, headers: { ...bearer, "x-staff-session": signed as string } }
    }
    await t.test("an approved manager reaches what only the server computer had", async () => {
      phone = (await signIn("gerente")).headers
      const settings = (await open("/api/settings", { headers: phone })).json()
      assert.deepEqual([settings.local, settings.remote], [true, true])
      assert.equal(JSON.stringify(settings).includes(token), false)
      const post = (path: string, body: object) => open(path, { method: "POST", headers: phone, body })
      assert.equal((await post("/api/settings", { values: { GOOGLE_GEOCODER_DAILY_LIMIT: "123" } })).status, 200)
      const data = (await open("/api/data", { headers: phone })).json()
      assert.deepEqual([data.local, data.remote], [true, true])
      assert.equal((await open("/api/data/export?name=customers&from=2026-12-01&to=2026-12-02", { headers: phone })).status, 200)
      assert.equal((await open("/api/menu", { headers: phone })).json().canEdit, true)
      assert.equal((await open("/api/menu/sheet?format=csv", { headers: phone })).status, 200)
      assert.equal((await open("/api/printers", { headers: phone })).json().localSetup, true)
      assert.equal((await post("/api/data/update/check", {})).status !== 403, true)
      // The restaurant's network keeps its limits.
      const lan = await (await inside("/api/settings")).json()
      assert.deepEqual([lan.local, lan.remote], [false, false])
      assert.equal((await inside("/api/settings", { values: { GOOGLE_GEOCODER_DAILY_LIMIT: "9" } })).status, 403)
      assert.equal((await inside("/api/data/backup", {})).status, 403)
      assert.equal((await (await inside("/api/menu")).json()).canEdit, false)
    })
    await t.test("one name leads to one place", async () => {
      const answer = await open("/api/settings", { method: "POST", headers: phone, body: { values: { STORE_DOMAIN: host } } })
      assert.equal(answer.status, 400)
      assert.match(answer.json().error, /já é usado/)
    })
    await t.test("each role keeps its limits, and loses access at once", async () => {
      const chief = await signIn("chefe")
      assert.equal((await open("/api/settings", { headers: chief.headers })).status, 200)
      assert.equal((await open("/api/data", { headers: chief.headers })).status, 403)
      await db.role.update({ where: { id: ids.chefe }, data: { permissions: roles.balcao } })
      assert.equal((await open("/api/menu", { headers: chief.headers })).status, 428)
      await db.role.update({ where: { id: ids.chefe }, data: { permissions: roles.chefe } })
      assert.equal((await open("/api/menu", { headers: chief.headers })).status, 200)
      assert.equal((await open("/api/menu", { headers: chief.headers, visit: null })).status, 403, "the phone alone is not enough")
      await manage({ action: "revokeDevice", id: chief.id }, "terminal")
      assert.equal((await open("/api/menu", { headers: chief.headers })).status, 401)
    })
    await t.test("the live connection ends with Cloudflare's visit", async () => {
      const began = Date.now()
      await new Promise<void>((done, fail) => call("/api/events", { headers: phone, visit: pass({ exp: Math.floor(began / 1000) + 3 }) }, response => {
        assert.equal(response.statusCode, 200)
        response.resume().once("error", () => {}).once("close", done)
      }, fail))
      assert.ok(Date.now() - began < 6000)
    })
    await t.test("new signing keys are followed", async () => {
      published.unshift(jwk(next, "k2"))
      t.mock.timers.enable({ apis: ["Date"], now: Date.now() + 60_000 })
      try { assert.equal((await open("/api/health", { visit: pass({}, { kid: "k2", pair: next }) })).status, 200) } finally { t.mock.timers.reset() }
    })
    await t.test("removing the code or the address closes everything", async () => {
      await saveSettings({ MANAGER_AUDIENCE: null }, by)
      assert.match((await settle()).problem, /código AUD/)
      await assert.rejects(open("/"))
      await saveSettings({ MANAGER_DOMAIN: null }, by)
      assert.deepEqual(await settle(), { phase: "off", origin: null, problem: "" })
      assert.deepEqual(world.records, [])
    })
  } finally {
    stop()
    for (const server of [cloud, page]) { server.close(); server.closeAllConnections() }
    await db.$disconnect()
    rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
})
