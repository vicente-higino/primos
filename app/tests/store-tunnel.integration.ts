// The online store on the internet, against a local stand-in for Cloudflare and its program. Nothing leaves this computer.
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createServer, request, type IncomingMessage } from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { isolated } from "./operations.ts"

const shop = "pedidos.exemplo-primos.com.br", riders = "entregas.exemplo-primos.com.br", token = "token-ficticio-de-teste-1234567890"
async function text(incoming: IncomingMessage) { let body = ""; for await (const chunk of incoming) body += chunk; return body }

test("the store reaches the internet by a tunnel of its own", { skip: !isolated, timeout: 90_000 }, async t => {
  const home = mkdtempSync(join(tmpdir(), "primos-loja-"))
  type Dns = { id: string; type: string; name: string; content: string; comment?: string; proxied?: boolean }
  const world = { records: [] as Dns[], tunnels: [] as string[], calls: 0, down: false, hold: undefined as Promise<void> | undefined }
  const cloud = createServer(async (incoming, response) => {
    const url = new URL(incoming.url!, "http://x"), body = await text(incoming), input = body ? JSON.parse(body) : {}, { method } = incoming
    const json = (status: number, result: unknown) => response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify({ result }))
    world.calls++
    if (world.hold) await world.hold
    if (world.down) return void incoming.socket.destroy()
    if (incoming.headers.authorization !== "Bearer " + token) return json(403, null)
    if (url.pathname === "/zones") return json(200, url.searchParams.get("name") === "exemplo-primos.com.br" ? [{ id: "z1", name: "exemplo-primos.com.br", account: { id: "a1" } }] : [])
    if (url.pathname === "/accounts/a1/cfd_tunnel") {
      if (method === "GET") return json(200, world.tunnels.filter(id => id === url.searchParams.get("uuid")).map(id => ({ id })))
      const id = randomUUID(); world.tunnels.push(id); return json(200, { id })
    }
    const id = url.pathname.split("/")[4]
    if (method === "POST") { world.records.push({ ...input, id: "r" + randomUUID() }); return json(200, world.records.at(-1)) }
    if (method === "PUT") { world.records = world.records.map(r => r.id === id ? { ...input, id } : r); return json(200, world.records.find(r => r.id === id)) }
    if (method === "DELETE") { world.records = world.records.filter(r => r.id !== id); return json(200, { id }) }
    const { name, type } = Object.fromEntries(url.searchParams)
    return json(200, world.records.filter(r => r.name === name && (!type || r.type === type)))
  })
  const page = createServer((_, response) => response.writeHead(200).end("STAFF APP"))
  for (const server of [cloud, page]) await new Promise<void>(done => server.listen(0, "127.0.0.1", done))
  const port = (server: typeof cloud) => (server.address() as AddressInfo).port
  const script = join(home, "fake.mjs")
  writeFileSync(script, `import { readFileSync } from "node:fs"; import { createServer } from "node:http"
    const config = JSON.parse(readFileSync(process.argv[process.argv.indexOf("--config") + 1], "utf8"))
    createServer((_, r) => r.writeHead(200).end()).listen(Number(config.metrics.split(":")[1]), "127.0.0.1")`)
  Object.assign(process.env, { PRIMOS_HOME: home, PRIMOS_CLOUDFLARE_URL: "http://127.0.0.1:" + port(cloud), API_PORT: String(port(page)), PRIMOS_STORE_PORT: "0" })

  const { store } = await import("./store-tools.ts"), s = await store({}, true)
  const { closeStoreDoor, doorPort, startStoreDoor, syncStoreDoor } = await import("../server/store/door.ts")
  closeStoreDoor()
  const { program } = await import("../server/tunnelEngine.ts")
  const couriers = await import("../server/tunnel.ts"), mine = await import("../server/store/tunnel.ts")
  const { saveSettings } = await import("../server/settings.ts")
  Object.assign(program, { file: process.execPath, args: [script] })
  type Values = Parameters<typeof saveSettings>[0]
  const put = async (values: Values) => { await saveSettings(values, { actor: "teste", deviceId: "teste" }); await syncStoreDoor(); await Promise.all([couriers.syncTunnel(), mine.syncStoreTunnel()]) }
  // It gives up after a few looks without an answer. Longer between them, so a busy computer has time to start the program.
  const settle = async (one: { status: () => { phase: string; origin: string | null; problem: string }; watch: () => Promise<void>; sync: () => Promise<void> | undefined }) => { await one.sync(); for (let i = 0; i < 12 && one.status().phase === "working"; i++) { await new Promise(done => setTimeout(done, Math.min(1000, 100 * 2 ** i))); await one.watch() } return one.status() }
  const shopTunnel = { status: mine.storeTunnelStatus, watch: mine.watchStoreTunnel, sync: mine.syncStoreTunnel }, riderTunnel = { status: couriers.tunnelStatus, watch: couriers.watch, sync: couriers.syncTunnel }
  const file = (name: string) => JSON.parse(readFileSync(join(home, "https", name), "utf8")), pid = (name: string) => Number(readFileSync(join(home, "https", name), "utf8")), alive = (id: number) => { try { process.kill(id, 0); return true } catch { return false } }
  /** As a visitor arrives through the tunnel, at the only address its program knows. */
  const visit = (path: string, { host = shop, headers = {}, method = "GET" } = {}) => new Promise<{ status: number; body: string; headers: Record<string, unknown> }>((done, fail) => {
    const call = request({ host: "127.0.0.1", port: Number(new URL(file("store-tunnel-config.yml").ingress[0].service).port), path, method, agent: false, headers: { host, "x-forwarded-proto": "https", "cf-connecting-ip": "203.0.113.5", ...headers } }, async response => done({ status: response.statusCode!, body: await text(response), headers: response.headers }))
    call.once("error", fail); call.end()
  })
  const stops = [couriers.startTunnel(), mine.startStoreTunnel()]
  startStoreDoor()
  try {
    await t.test("nothing is created without both the switch and an address", async () => {
      await put({ CLOUDFLARE_TOKEN: token }); assert.equal((await settle(shopTunnel)).phase, "off")
      await put({ STORE_LISTENER: "on" }); assert.equal((await settle(shopTunnel)).phase, "off"); assert.ok(doorPort(), "the store still opens on this computer")
      await put({ STORE_LISTENER: "off", STORE_DOMAIN: shop }); assert.equal((await settle(shopTunnel)).phase, "off")
      assert.equal(world.calls, 0, "Cloudflare was not even asked"); assert.equal(existsSync(join(home, "https", "store-tunnel.json")), false)
    })
    await t.test("a name in use by someone else, or too deep, is refused", async () => {
      await put({ STORE_LISTENER: "on", STORE_DOMAIN: "pedidos.loja.exemplo-primos.com.br" }); assert.match((await settle(shopTunnel)).problem, /como pedidos\.exemplo/)
      world.records = [{ id: "site", type: "A", name: shop, content: "203.0.113.9" }]
      await put({ STORE_DOMAIN: shop }); assert.match((await settle(shopTunnel)).problem, /já é usado/); assert.deepEqual(world.records.map(r => r.id), ["site"]); world.records = []
    })
    await t.test("it opens only the store, over HTTPS", async () => {
      assert.deepEqual(await settle(shopTunnel), { phase: "ready", origin: "https://" + shop, problem: "" })
      assert.deepEqual(world.records.map(r => [r.type, r.name, r.content, r.proxied]), [["CNAME", shop, file("store-tunnel.json").id + ".cfargotunnel.com", true]])
      const { ingress } = file("store-tunnel-config.yml"); assert.equal(ingress[0].service, "http://127.0.0.1:" + doorPort()); assert.deepEqual(ingress[1], { service: "http_status:404" }); assert.equal(ingress.length, 2)
      assert.equal((await visit("/api/store/menu")).status, 200)
      for (const path of ["/api/orders", "/api/settings", "/api/session", "/api/online", "/api/delivery"]) assert.equal((await visit(path)).status, 404, path)
      assert.doesNotMatch((await visit("/")).body, /STAFF APP/); assert.equal((await visit("/api/store/menu", { host: "outro.com.br" })).status, 421)
      const plain = await visit("/p/x?y=1", { headers: { "x-forwarded-proto": "http" } }); assert.equal(plain.status, 308); assert.equal(plain.headers.location, "https://" + shop + "/p/x?y=1")
      assert.equal((await visit("//outro.com.br/", { headers: { "x-forwarded-proto": "http" } })).headers.location, "https://" + shop + "//outro.com.br/", "never leads to another site")
      assert.equal((await visit("/api/store/check", { method: "POST", headers: { "x-forwarded-proto": "http" } })).status, 403)
      const seen = await s.ok<{ door: { tunnel: { phase: string } } }>("GET", "online/store"); assert.equal(seen.door.tunnel.phase, "ready")
    })
    await t.test("couriers and customers never share a tunnel, a program or a name", async () => {
      await put({ COURIER_DOMAIN: riders }); assert.equal((await settle(riderTunnel)).phase, "ready"); assert.equal((await settle(shopTunnel)).phase, "ready")
      assert.notEqual(file("tunnel.json").id, file("store-tunnel.json").id); assert.notEqual(file("tunnel.json").secret, file("store-tunnel.json").secret); assert.notEqual(pid("tunnel.pid"), pid("store-tunnel.pid"))
      assert.notEqual(file("tunnel-config.yml").ingress[0].service, file("store-tunnel-config.yml").ingress[0].service); assert.equal((await visit("/api/store/menu", { host: riders })).status, 421)
      const save = (values: object) => s.app.request("/api/settings", { method: "POST", headers: s.boss, body: JSON.stringify({ values }) }, { incoming: { socket: { remoteAddress: "127.0.0.1" } } })
      for (const values of [{ STORE_DOMAIN: riders }, { COURIER_DOMAIN: shop }, { NETWORK_DOMAIN: shop }]) { const reply = await save(values); assert.equal(reply.status, 400, JSON.stringify(values)); assert.match((await reply.json()).error, /já é usado por outro endereço/) }
      // Even written past the screen's own check, neither takes the other's name.
      await put({ STORE_DOMAIN: riders }); assert.match((await settle(shopTunnel)).problem, /endereço dos entregadores/)
      assert.equal(world.records.find(r => r.name === riders)?.content, file("tunnel.json").id + ".cfargotunnel.com");
      await put({ STORE_DOMAIN: shop }); assert.equal((await settle(shopTunnel)).phase, "ready"); assert.equal((await settle(riderTunnel)).phase, "ready")
    })
    await t.test("a name handed from one to the other is not deleted by the first", async () => {
      const spare = "novo.exemplo-primos.com.br"
      await put({ STORE_DOMAIN: spare }); await settle(shopTunnel)
      await saveSettings({ STORE_DOMAIN: shop, COURIER_DOMAIN: spare }, { actor: "teste", deviceId: "teste" }); await couriers.syncTunnel(); await mine.syncStoreTunnel()
      assert.equal((await settle(riderTunnel)).phase, "ready"); assert.equal((await settle(shopTunnel)).phase, "ready")
      assert.deepEqual(Object.fromEntries(world.records.map(r => [r.name, r.content.split(".")[0]])), { [spare]: file("tunnel.json").id, [shop]: file("store-tunnel.json").id })
      assert.equal(world.tunnels.length, 2, "the same two tunnels all along")
    })
    await t.test("it comes back by itself, also when Cloudflare's panel is away", async () => {
      const first = pid("store-tunnel.pid"); process.kill(first); await new Promise(done => setTimeout(done, 300)); await mine.watchStoreTunnel(); assert.notEqual(pid("store-tunnel.pid"), first)
      assert.equal((await settle(shopTunnel)).phase, "ready")
      world.down = true; const status = await settle(shopTunnel); assert.equal(status.origin, "https://" + shop); assert.match(status.problem, /Sem resposta da Cloudflare/); world.down = false
      assert.equal((await settle(shopTunnel)).problem, "")
    })
    await t.test("switched off while Cloudflare is still answering, it closes at once and stays closed", async () => {
      const hold = () => { let release = () => {}; world.hold = new Promise(done => { release = () => { world.hold = undefined; done() } }); return release }, pause = (ms: number) => new Promise(done => setTimeout(done, ms)), gone = () => existsSync(join(home, "https", "store-tunnel.pid"))
      const id = pid("store-tunnel.pid"); let release = hold(); const work = mine.syncStoreTunnel(); await pause(200)
      await saveSettings({ STORE_LISTENER: "off" }, { actor: "teste", deviceId: "teste" }); await syncStoreDoor(); void mine.syncStoreTunnel(); await pause(500)
      assert.equal(alive(id), false, "without waiting for Cloudflare"); assert.equal(mine.storeTunnelStatus().phase, "off"); release(); await work; await pause(300); assert.equal(gone(), false); assert.equal((await settle(shopTunnel)).phase, "off")
      // On again halfway through, the last word counts.
      release = hold(); await saveSettings({ STORE_LISTENER: "on" }, { actor: "teste", deviceId: "teste" }); await syncStoreDoor(); void mine.syncStoreTunnel(); await pause(100)
      for (const on of ["off", "on"] as const) { await saveSettings({ STORE_LISTENER: on }, { actor: "teste", deviceId: "teste" }); await syncStoreDoor(); void mine.syncStoreTunnel() }
      release(); assert.equal((await settle(shopTunnel)).phase, "ready"); await pause(300)
      // Several checks at once after the program died start a single one.
      process.kill(pid("store-tunnel.pid")); await pause(300); await Promise.all([mine.watchStoreTunnel(), mine.syncStoreTunnel(), mine.watchStoreTunnel()]); const [only] = [pid("store-tunnel.pid")]; await pause(300)
      const { execFileSync } = await import("node:child_process"), count = execFileSync("powershell", ["-NoProfile", "-Command", "@(Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -like '*store-tunnel-config.yml*' -and $_.CommandLine -like '*" + home.split("\\").at(-1) + "*' }).Count"], { encoding: "utf8" }).trim()
      assert.equal(count, "1"); assert.ok(alive(only)); assert.equal((await settle(shopTunnel)).phase, "ready")
    })
    await t.test("the switch takes it off the internet at once, and only it", async () => {
      const mineId = pid("store-tunnel.pid"), rider = pid("tunnel.pid")
      await put({ STORE_LISTENER: "off" }); assert.deepEqual(await settle(shopTunnel), { phase: "off", origin: null, problem: "" }); await new Promise(done => setTimeout(done, 300))
      assert.equal(alive(mineId), false); assert.equal(doorPort(), null); assert.equal(alive(rider), true); assert.equal(riderTunnel.status().phase, "ready")
      await mine.watchStoreTunnel(); assert.equal(existsSync(join(home, "https", "store-tunnel.pid")), false, "nothing starts it again")
      await put({ STORE_LISTENER: "on" }); assert.equal((await settle(shopTunnel)).phase, "ready")
      await put({ STORE_DOMAIN: null }); assert.equal((await settle(shopTunnel)).phase, "off"); assert.ok(!world.records.some(r => r.name === shop)); assert.ok(world.records.length === 1); assert.ok(doorPort(), "and stays open here")
    })
    await t.test("the server stopping halfway leaves no program behind", async () => {
      let release = () => {}; world.hold = new Promise(done => { release = () => { world.hold = undefined; done() } })
      await saveSettings({ STORE_DOMAIN: shop }, { actor: "teste", deviceId: "teste" }); await syncStoreDoor(); const work = mine.syncStoreTunnel(); await new Promise(done => setTimeout(done, 200))
      stops[1](); release(); await work; await new Promise(done => setTimeout(done, 400)); assert.equal(existsSync(join(home, "https", "store-tunnel.pid")), false)
    })
  } finally {
    stops.forEach(stop => stop()); closeStoreDoor()
    for (const server of [cloud, page]) { server.close(); server.closeAllConnections() }
    await s.close()
    rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
})
