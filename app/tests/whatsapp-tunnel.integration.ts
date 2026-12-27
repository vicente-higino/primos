// The provider's way in, against a local stand-in for Cloudflare and its program. Nothing leaves this computer.
import assert from "node:assert/strict"
import { createHmac, randomUUID } from "node:crypto"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createServer, request, type IncomingMessage } from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { isolated } from "./operations.ts"

const name = "whatsapp.exemplo-primos.com.br", shop = "pedidos.exemplo-primos.com.br", token = "token-ficticio-de-teste-1234567890"
async function text(incoming: IncomingMessage) { let body = ""; for await (const chunk of incoming) body += chunk; return body }

test("the webhook reaches this computer by a tunnel of its own", { skip: !isolated, timeout: 60_000 }, async t => {
  const home = mkdtempSync(join(tmpdir(), "primos-zap-"))
  const cloud = { records: [] as { id: string; type: string; name: string; content: string }[], tunnels: [] as string[], calls: 0 }
  const panel = createServer(async (incoming, response) => {
    const url = new URL(incoming.url!, "http://x"), body = await text(incoming), input = body ? JSON.parse(body) : {}, { method } = incoming
    const json = (result: unknown) => response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ result }))
    cloud.calls++
    assert.equal(incoming.headers.authorization, "Bearer " + token)
    if (url.pathname === "/zones") return json(url.searchParams.get("name") === "exemplo-primos.com.br" ? [{ id: "z1", name: "exemplo-primos.com.br", account: { id: "a1" } }] : [])
    if (url.pathname === "/accounts/a1/cfd_tunnel") {
      if (method === "GET") return json(cloud.tunnels.filter(id => id === url.searchParams.get("uuid")).map(id => ({ id })))
      cloud.tunnels.push(randomUUID()); return json({ id: cloud.tunnels.at(-1) })
    }
    const id = url.pathname.split("/")[4]
    if (method === "POST") { cloud.records.push({ ...input, id: randomUUID() }); return json(cloud.records.at(-1)) }
    if (method === "DELETE") { cloud.records = cloud.records.filter(r => r.id !== id); return json({ id }) }
    return json(cloud.records.filter(r => r.name === url.searchParams.get("name")))
  })
  await new Promise<void>(done => panel.listen(0, "127.0.0.1", done))
  const script = join(home, "fake.mjs")
  writeFileSync(script, `import { readFileSync } from "node:fs"; import { createServer } from "node:http"
    const config = JSON.parse(readFileSync(process.argv[process.argv.indexOf("--config") + 1], "utf8"))
    createServer((_, r) => r.writeHead(200).end()).listen(Number(config.metrics.split(":")[1]), "127.0.0.1")`)
  Object.assign(process.env, { PRIMOS_HOME: home, PRIMOS_CLOUDFLARE_URL: "http://127.0.0.1:" + (panel.address() as AddressInfo).port })
  const { db } = await import("../server/db.ts"), { program } = await import("../server/tunnelEngine.ts"), { saveSettings } = await import("../server/settings.ts")
  const mine = await import("../server/messaging/live/tunnel.ts"), { beginRun, endRun } = await import("../server/messaging/live/state.ts"), { ana, world } = await import("./whatsapp-live-tools.ts")
  Object.assign(program, { file: process.execPath, args: [script] })
  const w = await world({ WA_LIVE_DOMAIN: name }), file = (part: string) => join(home, "https", "whatsapp-tunnel" + part)
  const put = async (values: Parameters<typeof saveSettings>[0]) => {
    await saveSettings(values, { actor: "teste", deviceId: "teste" }); await mine.syncWhatsappTunnel()
    for (let i = 0; i < 12 && mine.whatsappTunnelStatus().phase === "working"; i++) { await new Promise(done => setTimeout(done, Math.min(1000, 100 * 2 ** i))); await mine.watchWhatsappTunnel() }
    return mine.whatsappTunnelStatus()
  }
  /** As a notice arrives through the tunnel, at the only address its program knows. */
  const visit = (path: string, { host = name, headers = {}, method = "POST", body = "" } = {}) => new Promise<number>((done, fail) => {
    const call = request({ host: "127.0.0.1", port: Number(new URL(JSON.parse(readFileSync(file("-config.yml"), "utf8")).ingress[0].service).port), path, method, agent: false, headers: { host, "x-forwarded-proto": "https", ...headers } }, response => { response.resume(); done(response.statusCode!) })
    call.once("error", fail); call.end(body)
  })
  const deliver = (message: string, more: Parameters<typeof visit>[1] = {}) => { const body = JSON.stringify(w.message(message)); return visit("/action-connect", { body, ...more, headers: { "X-Action-Signature": createHmac("sha256", w.config.secret).update(body).digest("hex"), ...more.headers } }) }
  const stop = mine.startWhatsappTunnel()
  try {
    await t.test("nothing exists while the agent is off, or on a demonstration", async () => {
      const { WA_LIVE_MODE: _, ...rest } = w.values
      assert.equal((await put({ ...rest, CLOUDFLARE_TOKEN: token })).phase, "off")
      // On, but this process does not answer customers, as on a demonstration.
      assert.equal((await put({ WA_LIVE_MODE: "review" })).phase, "off")
      assert.equal(cloud.calls, 0); assert.equal(existsSync(file(".json")), false)
      beginRun()
    })
    await t.test("it opens one route, to signed notices for this address", async () => {
      assert.deepEqual(await put({}), { phase: "ready", origin: "https://" + name, problem: "" })
      assert.equal(cloud.records[0].name, name)
      const { ingress } = JSON.parse(readFileSync(file("-config.yml"), "utf8"))
      assert.equal(ingress.length, 2); assert.deepEqual(ingress[1], { service: "http_status:404" })
      assert.equal(await deliver("oi"), 204)
      assert.equal((await db.waMessage.findFirstOrThrow({ include: { chat: true } })).chat.phone, ana)
      assert.equal(await deliver("oi", { headers: { "X-Action-Signature": "0".repeat(64) } }), 403)
      assert.equal(await deliver("oi", { host: "outro.com.br" }), 421)
      assert.equal(await deliver("oi", { headers: { "x-forwarded-proto": "http" } }), 403)
      for (const path of ["/", "/api/orders", "/api/session", "/api/settings", "/api/whatsapp", "/api/store/menu", "/action-connect/x"]) for (const method of ["GET", "POST"]) assert.equal(await visit(path, { method }), 404, path)
      assert.equal(await visit("/action-connect", { method: "GET" }), 404)
      assert.equal(await db.waMessage.count(), 1)
    })
    await t.test("restoring data keeps the notice at the provider", async () => {
      endRun(); assert.equal(await deliver("durante"), 503); beginRun(); assert.equal(await deliver("depois"), 204)
      assert.equal(await db.waMessage.count(), 2)
    })
    await t.test("another door's name is refused, and off closes it at once", async () => {
      assert.match((await put({ STORE_DOMAIN: name })).problem, /endereço da loja/)
      assert.equal((await put({ STORE_DOMAIN: shop })).phase, "ready")
      assert.equal((await put({ WA_LIVE_MODE: "off" })).phase, "off")
      assert.equal(existsSync(file(".pid")), false)
      await assert.rejects(deliver("oi"))
      assert.equal((await put({ WA_LIVE_MODE: "on" })).phase, "ready"); assert.equal(cloud.tunnels.length, 1, "the same tunnel comes back")
      await put({ WA_LIVE_DOMAIN: null }); assert.equal(cloud.records.length, 0)
    })
  } finally {
    stop(); endRun(); panel.close(); panel.closeAllConnections(); await db.$disconnect()
    rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
})
