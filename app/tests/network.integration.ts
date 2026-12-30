// HTTPS for other screens, against a local stand-in for Cloudflare and Let's Encrypt. Nothing leaves this computer.
import "reflect-metadata"
import assert from "node:assert/strict"
import { webcrypto, X509Certificate } from "node:crypto"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import dns from "node:dns/promises"
import { createServer, type IncomingMessage } from "node:http"
import { request } from "node:https"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { getRequestListener } from "@hono/node-server"
import * as x509 from "@peculiar/x509"
import { isolated } from "./operations.ts"

const host = "caixa.exemplo-primos.com.br", token = "token-ficticio-de-teste-1234567890"

type Dns = { id: string; type: string; name: string; content: string; comment?: string; proxied?: boolean }
async function text(incoming: IncomingMessage) { let body = ""; for await (const chunk of incoming) body += chunk; return body }

async function standIn() {
  x509.cryptoProvider.set(webcrypto as Crypto)
  const algorithm = { name: "ECDSA", namedCurve: "P-256", hash: "SHA-256" }
  const caKeys = await webcrypto.subtle.generateKey(algorithm, true, ["sign", "verify"])
  const day = 86_400_000
  const ca = await x509.X509CertificateGenerator.createSelfSigned({ serialNumber: "01", name: "CN=Teste", keys: caKeys as CryptoKeyPair, signingAlgorithm: algorithm,
    notBefore: new Date(Date.now() - day), notAfter: new Date(Date.now() + 365 * day), extensions: [new x509.BasicConstraintsExtension(true, 1, true)] })
  const world = { records: [] as Dns[], issued: 0, proofs: [] as string[], refuse: false, life: 90, age: 0, ca: ca.toString("pem"), url: "" }
  let valid = false, certificate = "", next = 1
  const server = createServer(async (incoming, response) => {
    const url = new URL(incoming.url!, world.url), path = url.pathname, body = await text(incoming)
    const json = (status: number, value: unknown, headers = {}) => response.writeHead(status, { "content-type": "application/json", "replay-nonce": "n" + next++, ...headers }).end(JSON.stringify(value))
    if (path.startsWith("/cf/")) {
      if (incoming.headers.authorization !== "Bearer " + token) return json(403, { result: null })
      if (path === "/cf/zones") return json(200, { result: url.searchParams.get("name") === "exemplo-primos.com.br" ? [{ id: "z1", name: "exemplo-primos.com.br", account: { id: "a1" } }] : [] })
      const id = path.split("/")[5], input = body ? JSON.parse(body) : {}
      if (incoming.method === "POST") { world.records.push({ ...input, id: "r" + next++ }); return json(200, { result: world.records.at(-1) }) }
      if (incoming.method === "PUT") { Object.assign(world.records.find(r => r.id === id)!, input); return json(200, { result: { ...input, id } }) }
      if (incoming.method === "DELETE") { world.records = world.records.filter(r => r.id !== id); return json(200, { result: { id } }) }
      const { name, type } = Object.fromEntries(url.searchParams)
      return json(200, { result: world.records.filter(r => r.name === name && (!type || r.type === type)) })
    }
    const at = world.url + "/acme/"
    const payload = () => JSON.parse(Buffer.from(JSON.parse(body).payload, "base64url").toString() || "{}")
    const order = () => ({ status: certificate ? "valid" : valid ? "ready" : "pending", identifiers: [{ type: "dns", value: host }], authorizations: [at + "authz"], finalize: at + "finalize", certificate: at + "cert" })
    switch (path.slice(6)) {
      case "directory": return json(200, { newNonce: at + "nonce", newAccount: at + "account", newOrder: at + "order", revokeCert: at + "revoke", keyChange: at + "change" })
      case "nonce": return json(200, {})
      case "account": return payload().termsOfServiceAgreed || payload().onlyReturnExisting ? json(201, { status: "valid" }, { location: at + "account/1" }) : json(200, { status: "valid" }, { location: at + "account/1" })
      case "order": valid = false; certificate = ""; return world.refuse ? json(403, { type: "urn:ietf:params:acme:error:rejectedIdentifier", detail: "refused" }) : json(201, order(), { location: at + "order/1" })
      case "order/1": return json(200, order(), { location: at + "order/1" })
      case "authz": return json(200, { status: valid ? "valid" : "pending", identifier: { type: "dns", value: host }, challenges: [{ type: "dns-01", url: at + "challenge", token: "prova", status: valid ? "valid" : "pending" }] })
      case "challenge": {
        const proof = world.records.find(r => r.type === "TXT" && r.name === "_acme-challenge." + host)
        if (proof) { world.proofs.push(proof.content); valid = true }
        return json(200, { type: "dns-01", url: at + "challenge", token: "prova", status: valid ? "valid" : "invalid" })
      }
      case "finalize": {
        const csr = new x509.Pkcs10CertificateRequest(Buffer.from(payload().csr, "base64url"))
        const from = Date.now() - world.age * day
        const made = await x509.X509CertificateGenerator.create({ serialNumber: String(10 + ++world.issued), subject: "CN=" + host, issuer: ca.subject, publicKey: csr.publicKey, signingKey: caKeys.privateKey as CryptoKey,
          signingAlgorithm: algorithm, notBefore: new Date(from), notAfter: new Date(from + world.life * day), extensions: [new x509.SubjectAlternativeNameExtension([{ type: "dns", value: host }])] })
        certificate = made.toString("pem") + "\n" + world.ca + "\n"
        return json(200, order(), { location: at + "order/1" })
      }
      case "cert": return response.writeHead(200, { "content-type": "application/pem-certificate-chain", "replay-nonce": "n" + next++ }).end(certificate)
      default: return json(404, {})
    }
  })
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done))
  world.url = "http://127.0.0.1:" + (server.address() as AddressInfo).port
  return { world, close: () => { server.close(); server.closeAllConnections() } }
}

test("other screens connect over HTTPS with the owner's domain", { skip: !isolated, timeout: 240_000 }, async t => {
  const home = mkdtempSync(join(tmpdir(), "primos-rede-"))
  const { world, close } = await standIn()
  const page = createServer((_, response) => response.writeHead(200, { "content-type": "text/html" }).end("<div id=root>"))
  await new Promise<void>(done => page.listen(0, "127.0.0.1", done))
  const securePort = 34443
  Object.assign(process.env, { PRIMOS_HOME: home, PRIMOS_CLOUDFLARE_URL: world.url + "/cf", PRIMOS_ACME_URL: world.url + "/acme/directory", PRIMOS_DNS_WAIT: "10", PRIMOS_REOPEN_EVERY: "500",
    PRIMOS_HTTPS_PORT: String(securePort), PRIMOS_HTTP_PORT: "34080", API_PORT: String((page.address() as AddressInfo).port) })
  const { db } = await import("../server/db.ts")
  const { createApp } = await import("../server/http/app.ts")
  const { networkStatus, startNetwork, syncNetwork } = await import("../server/network.ts")
  const { ensureMenu } = await import("../server/menu.ts")
  const { initialize } = await import("../server/initialize.ts")
  const { saveSettings } = await import("../server/settings.ts")
  const by = { actor: "teste", deviceId: "teste" }
  await initialize()
  await ensureMenu()
  const app = createApp({ demo: false, tls: false, checkDatabase: async () => ({}) })

  /** A request as another computer makes it (127.0.0.2), or as this one opening its own network address. */
  function open(path: string, { from = "127.0.0.2", to = "127.0.0.1", method = "GET", headers = {}, body = "" } = {}) {
    return new Promise<{ status: number; body: string; headers: IncomingMessage["headers"]; serial: string }>((done, fail) => {
      const call = request({ host: to, localAddress: from, port: securePort, servername: host, ca: world.ca, path, method, agent: false, headers: { host, ...headers } }, async response => {
        const serial = (response.socket as import("node:tls").TLSSocket).getPeerCertificate().serialNumber
        done({ status: response.statusCode!, body: await text(response), headers: response.headers, serial })
      })
      call.once("error", fail)
      call.end(body)
    })
  }
  /** Where the clock icon of this computer ends up. */
  const local = createServer(getRequestListener(app.fetch, { overrideGlobalObjects: false }))
  await new Promise<void>(done => local.listen(0, "127.0.0.1", done))
  const shortcut = async () => {
    const response = await fetch(`http://127.0.0.1:${(local.address() as AddressInfo).port}/api/open`, { redirect: "manual" })
    assert.equal(response.headers.get("cache-control"), "no-store")
    return [response.status, response.headers.get("location")]
  }
  const settled = async () => { await syncNetwork(); return networkStatus() }
  const stop = startNetwork()
  try {
    await t.test("nothing listens without a domain", async () => {
      await settled()
      assert.equal(networkStatus().phase, "off")
      await assert.rejects(open("/"))
      assert.deepEqual(await shortcut(), [302, "/"])
    })
    await t.test("wrong tokens, foreign domains and used names explain themselves and change nothing", async () => {
      await saveSettings({ NETWORK_DOMAIN: host, CLOUDFLARE_TOKEN: token + "x" }, by)
      assert.match((await settled()).problem, /recusou o token/)
      await saveSettings({ NETWORK_DOMAIN: "caixa.outro.com", CLOUDFLARE_TOKEN: token }, by)
      assert.match((await settled()).problem, /não dá acesso/)
      world.records = [{ id: "site", type: "A", name: host, content: "203.0.113.9" }]
      await saveSettings({ NETWORK_DOMAIN: host }, by)
      assert.match((await settled()).problem, /já é usado/)
      assert.deepEqual(world.records.map(r => r.content), ["203.0.113.9"])
      assert.equal(world.issued, 0)
      world.records = []
    })
    await t.test("saving a good token gives a trusted address", async () => {
      const status = await settled()
      assert.deepEqual([status.phase, status.origin, status.problem], ["ready", `https://${host}:${securePort}`, ""])
      const [address, ...others] = world.records
      assert.deepEqual([address.type, address.content, address.proxied, others.length], ["A", status.lan, false, 0], "the proof record is removed")
      assert.match(world.proofs[0], /^"[\w-]{43}"$/)
      const health = await open("/api/health")
      assert.equal(JSON.parse(health.body).ok, true)
      assert.ok(health.headers["strict-transport-security"])
      assert.match((await open("/pedidos")).body, /id=root/)
      const redirect = await fetch("http://127.0.0.1:34080/x", { redirect: "manual" })
      assert.deepEqual([redirect.status, redirect.headers.get("location")], [301, `https://${host}:${securePort}/x`])
    })
    await t.test("shortcuts open the domain only while its name leads here", async t => {
      const lookup = t.mock.method(dns, "lookup", async () => ({ address: networkStatus().lan!, family: 4 }))
      assert.deepEqual(await shortcut(), [302, `https://${host}:${securePort}/`])
      assert.equal((await open("/api/open")).headers.location, "/", "other computers are not told")
      lookup.mock.mockImplementation(async () => ({ address: "203.0.113.9", family: 4 }))
      assert.deepEqual(await shortcut(), [302, "/"])
      lookup.mock.mockImplementation(async () => { throw new Error("ENOTFOUND") })
      assert.deepEqual(await shortcut(), [302, "/"])
      lookup.mock.mockImplementation(() => new Promise(() => {}))
      assert.deepEqual(await shortcut(), [302, "/"])
    })
    await t.test("only this computer counts as the server computer", async () => {
      const post = (path: string, body: object, headers = {}) => open("/api/" + path, { method: "POST", body: JSON.stringify(body), headers })
      const login = { login: "ana", secret: "senha de teste" }
      assert.equal((await post("setup", login)).status, 201)
      const session = JSON.parse((await post("session", login)).body)
      const headers = { authorization: "Bearer " + session.deviceToken, "x-staff-session": session.token }
      const forged = { ...headers, "x-forwarded-for": "127.0.0.1", "x-real-ip": "127.0.0.1", forwarded: "for=127.0.0.1" }
      for (const from of [headers, forged]) {
        assert.equal(JSON.parse((await open("/api/settings", { headers: from })).body).local, false)
        assert.equal((await post("data/backup", {}, from)).status, 403)
        assert.equal((await post("settings", { values: { CLOUDFLARE_TOKEN: null } }, from)).status, 403)
      }
      const { lan } = networkStatus()
      const own = JSON.parse((await open("/api/settings", { from: lan!, to: lan!, headers })).body)
      assert.equal(own.local, true)
      assert.equal(own.network.phase, "ready")
      assert.deepEqual(JSON.parse((await open("/api/settings/network", { headers })).body), { ways: networkStatus().ways })
      assert.ok(!JSON.stringify(own).includes(token))
      assert.equal(await db.device.count(), 1)
    })
    await t.test("the chosen adapter decides the address, and a missing one changes nothing", async () => {
      const { ways, lan } = networkStatus(), chosen = ways.at(-1)!
      assert.ok(ways.length > 0 && ways[0].address === lan, "automatic uses the first")
      await saveSettings({ NETWORK_ADAPTER: chosen.name }, by)
      assert.equal((await settled()).lan, ways.find(way => way.name === chosen.name)!.address)
      assert.equal(world.records[0].content, networkStatus().lan)
      await saveSettings({ NETWORK_ADAPTER: "Placa que não existe" }, by)
      const before = world.records[0].content, status = await settled()
      assert.match(status.problem, /não está conectada/)
      assert.deepEqual([status.phase, status.lan, world.records[0].content], ["ready", null, before])
      await saveSettings({ NETWORK_ADAPTER: "auto" }, by)
      assert.equal((await settled()).lan, lan)
    })
    await t.test("without internet the saved certificate keeps working", async () => {
      await saveSettings({ CLOUDFLARE_TOKEN: token + "x" }, by)
      const status = await settled()
      assert.equal(status.phase, "ready")
      assert.match(status.problem, /recusou/)
      assert.equal((await open("/api/health")).status, 200)
      await saveSettings({ CLOUDFLARE_TOKEN: token }, by)
    })
    await t.test("renews near the end without closing, and moves with the computer's address", async () => {
      const file = join(home, "https", "certificate.json"), before = (await open("/api/health")).serial
      world.records[0].content = "192.168.77.77"
      await settled()
      assert.equal(world.records[0].content, networkStatus().lan)
      assert.equal(world.issued, 1, "a fresh certificate is kept")
      // Pretend the saved one is old: make one that is 80 of 90 days old, then let the next check replace it.
      world.age = 80
      const saved = readFileSync(file, "utf8")
      rmSync(file)
      await settled()
      assert.notEqual(readFileSync(file, "utf8"), saved)
      world.age = 0
      await settled()
      const after = await open("/api/health")
      assert.notEqual(after.serial, before)
      assert.ok(new Date(new X509Certificate(JSON.parse(readFileSync(file, "utf8")).cert).validTo).getTime() > Date.now() + 80 * 86_400_000)
      assert.equal(world.issued, 3)
      assert.equal(world.records.length, 1)
    })
    await t.test("a damaged key keeps the other screens connected and says so", async () => {
      const file = join(home, "settings.key"), key = readFileSync(file)
      writeFileSync(file, key.subarray(0, 10))
      const status = await settled()
      assert.match(status.problem, /Não foi possível ler o endereço salvo/)
      assert.equal((await open("/api/health")).status, 200)
      writeFileSync(file, key)
      assert.equal((await settled()).problem, "")
    })
    await t.test("a busy port is taken as soon as the other program lets go", async () => {
      await saveSettings({ NETWORK_DOMAIN: null }, by)
      await settled()
      const other = createServer().listen(securePort, "0.0.0.0")
      await new Promise(done => other.once("listening", done))
      await saveSettings({ NETWORK_DOMAIN: host }, by)
      assert.match((await settled()).problem, /em uso por outro programa/)
      await new Promise(done => other.close(done))
      for (const limit = Date.now() + 20_000; networkStatus().phase !== "ready"; await new Promise(done => setTimeout(done, 100))) assert.ok(Date.now() < limit, "nobody tried again: " + networkStatus().problem)
      assert.equal((await open("/api/health")).status, 200)
    })
    await t.test("a damaged certificate account is made again", async () => {
      writeFileSync(join(home, "https", "account.pem"), "-----BEGIN PRI")
      world.age = 80
      rmSync(join(home, "https", "certificate.json"))
      world.age = 0
      await settled()
      assert.equal(networkStatus().phase, "ready")
      assert.match(readFileSync(join(home, "https", "account.pem"), "utf8"), /END/)
    })
    await t.test("a refused renewal keeps the address and reports it; removing the domain closes it", async () => {
      const file = join(home, "https", "certificate.json")
      const saved = readFileSync(file, "utf8")
      writeFileSync(file, saved.replace(host, "outro.exemplo-primos.com.br"))
      world.refuse = true
      assert.match((await settled()).problem, /não foi emitido/)
      writeFileSync(file, saved)
      world.refuse = false
      await settled()
      assert.equal(networkStatus().phase, "ready")
      // Changing the name shows progress instead of the old state.
      await saveSettings({ NETWORK_DOMAIN: "caixa2.exemplo-primos.com.br" }, by)
      world.refuse = true
      const phases = new Set<string>()
      const watch = setInterval(() => phases.add(networkStatus().phase), 1)
      await settled()
      clearInterval(watch)
      assert.ok(phases.has("working"))
      assert.deepEqual([networkStatus().phase, networkStatus().origin], ["failed", null])
      await saveSettings({ NETWORK_DOMAIN: null }, by)
      await settled()
      assert.equal(networkStatus().phase, "off")
      await assert.rejects(open("/api/health"))
    })
  } finally {
    stop()
    local.close()
    local.closeAllConnections()
    page.close()
    page.closeAllConnections()
    close()
    void app
    await db.$disconnect()
    rmSync(home, { recursive: true, force: true })
  }
})
