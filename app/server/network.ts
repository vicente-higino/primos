import { createPrivateKey, X509Certificate } from "node:crypto"
import dns from "node:dns/promises"
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { createServer as createHttpServer, request as httpRequest, type IncomingMessage, type Server, type ServerResponse } from "node:http"
import { createServer as createHttpsServer, type Server as SecureServer } from "node:https"
import { networkInterfaces } from "node:os"
import { join } from "node:path"
import { getRequestListener } from "@hono/node-server"
import acme from "acme-client"
import { z } from "zod"
import { cloud, findZone, mark, NetworkError, pointName, recordShape, removeOwn } from "./cloudflare.ts"
import type { NetworkStatus } from "../src/network.ts"
import { tokenMissing } from "../src/settings.ts"
import { lanWays } from "./lan.ts"
import { dataDirectory } from "./paths.ts"
import { settingValues, unreadable } from "./settings.ts"

/*
 * HTTPS for the other screens of the Windows package. The owner's domain, kept in Cloudflare, points to this computer's
 * private address. Let's Encrypt gives the certificate after a temporary DNS record proves the domain, so no router port
 * is opened and nothing here is reachable from the internet. Screens connect straight to this process, never through a
 * proxy: the checks for "only on the server computer" depend on the real address of the connection.
 */
const authority = process.env.PRIMOS_ACME_URL ?? acme.directory.letsencrypt.production
const dnsWait = Number(process.env.PRIMOS_DNS_WAIT ?? 30_000)
const securePort = Number(process.env.PRIMOS_HTTPS_PORT ?? 443)
const plainPort = Number(process.env.PRIMOS_HTTP_PORT ?? 80)
const folder = join(dataDirectory, "https")
const checkEvery = 30 * 60_000
const reopenEvery = Number(process.env.PRIMOS_REOPEN_EVERY ?? 60_000)

type Handler = Parameters<typeof getRequestListener>[0]
let api: Handler | undefined
export const sharedApi = () => api!
/** createApp hands over its routes, so both listeners share the same workers and live screens. */
export const shareApi = (handler: Handler) => { api = handler }

const status: NetworkStatus = { phase: "off", origin: null, lan: null, ways: [], expiresAt: null, problem: "" }
export const networkStatus = (): NetworkStatus => ({ ...status })

type Certificate = { host: string; cert: string; key: string }
const certificateFile = join(folder, "certificate.json")
function savedCertificate(host: string): Certificate | null {
  try {
    const saved = z.object({ host: z.string(), cert: z.string(), key: z.string() }).parse(JSON.parse(readFileSync(certificateFile, "utf8")))
    return saved.host === host && new Date(new X509Certificate(saved.cert).validTo).getTime() > Date.now() ? saved : null
  } catch { return null }
}

/** Renew in the last third of its life, whatever length the authority gives. */
function due({ cert }: Certificate) {
  const { validFrom, validTo } = new X509Certificate(cert)
  const [from, to] = [validFrom, validTo].map(date => new Date(date).getTime())
  return Date.now() > to - (to - from) / 3
}

async function issue(token: string, records: string, host: string): Promise<Certificate> {
  mkdirSync(folder, { recursive: true })
  const accountFile = join(folder, "account.pem")
  // Half a file would refuse every renewal from then on. The account holds nothing: a new one works as well.
  const usable = () => { try { createPrivateKey(readFileSync(accountFile)); return true } catch { return false } }
  if (!usable()) {
    writeFileSync(accountFile + ".part", await acme.crypto.createPrivateEcdsaKey(), { flush: true })
    renameSync(accountFile + ".part", accountFile)
  }
  const client = new acme.Client({ directoryUrl: authority, accountKey: readFileSync(accountFile) })
  const [key, csr] = await acme.crypto.createCsr({ commonName: host, altNames: [host] }, await acme.crypto.createPrivateEcdsaKey())
  const name = "_acme-challenge." + host
  let cert
  try {
    cert = await client.auto({
      csr, termsOfServiceAgreed: true, challengePriority: ["dns-01"], skipChallengeVerification: true,
      challengeCreateFn: async (_authorization, _challenge, content) => {
        // Left over from an attempt cut short.
        await removeOwn(token, records, "TXT", name)
        await cloud(token, records, recordShape, "POST", { type: "TXT", name, content: `"${content}"`, ttl: 60, comment: mark })
        await new Promise(done => setTimeout(done, dnsWait))
      },
      challengeRemoveFn: () => removeOwn(token, records, "TXT", name),
    })
  } catch (error) {
    if (error instanceof NetworkError) throw error
    console.error("Certificate:", error instanceof Error ? error.message : error)
    throw new NetworkError("O certificado não foi emitido. O Primos tenta de novo em até uma hora.")
  }
  const certificate = { host, cert, key: key.toString() }
  writeFileSync(certificateFile + ".part", JSON.stringify(certificate), { flush: true })
  renameSync(certificateFile + ".part", certificateFile)
  return certificate
}

let secure: SecureServer | undefined
let plain: Server | undefined
let serving = ""
/** The certificate is here and only the port was missing. */
let blocked = false

export function pageFromMain(request: IncomingMessage, response: ServerResponse) {
  // The main listener owns the built client. Only plain files travel this way, so it adds no trust.
  // Judge the address as that listener will read it: "/./api/x" and "http://x/api/x" are API calls there.
  // It also receives the address as read here, so the two can never disagree.
  let page = "", path = "/api"
  try { page = new URL(request.url ?? "/", "http://localhost").pathname; path = decodeURIComponent(page) } catch { /* refused below */ }
  if (!request.url?.startsWith("/") || /^[\\/]*api([\\/]|$)/i.test(path)) return void response.writeHead(404).end()
  const upstream = httpRequest({ host: "127.0.0.1", port: Number(process.env.API_PORT ?? 3001), path: page, method: request.method }, file => {
    response.writeHead(file.statusCode ?? 502, file.headers)
    file.pipe(response)
  })
  upstream.once("error", () => { if (response.headersSent) response.destroy(); else response.writeHead(503).end() })
  upstream.end()
}

async function serve({ host, cert, key }: Certificate) {
  const origin = "https://" + host + (securePort === 443 ? "" : ":" + securePort)
  if (secure) secure.setSecureContext({ cert, key })
  else {
    const listener = getRequestListener(api!, { overrideGlobalObjects: false })
    const server = createHttpsServer({ cert, key }, (request, response) => {
      response.setHeader("strict-transport-security", "max-age=31536000")
      const path = (request.url ?? "/").split("?")[0]
      if (path.startsWith("/api/") || !["GET", "HEAD"].includes(request.method ?? "")) void listener(request, response)
      else pageFromMain(request, response)
    })
    blocked = true
    await new Promise<void>((ready, fail) => {
      server.once("error", (error: NodeJS.ErrnoException) => fail(new NetworkError(["EADDRINUSE", "EACCES"].includes(error.code ?? "")
        ? `A porta ${securePort} está em uso por outro programa neste computador.` : "Não foi possível abrir o endereço da rede.")))
      server.listen(securePort, "0.0.0.0", ready)
    })
    blocked = false
    server.on("error", error => console.error("HTTPS:", error.message))
    secure = server
    // Typed without https://. Optional, so a busy port only loses the shortcut.
    plain = createHttpServer((request, response) => response.writeHead(301, { location: serving + (request.url ?? "/") }).end())
      .on("error", () => { plain = undefined })
    plain.listen(plainPort, "0.0.0.0")
  }
  if (serving !== origin) console.log("Telas da rede: " + origin)
  serving = origin
  Object.assign(status, { origin, expiresAt: new Date(new X509Certificate(cert).validTo).toISOString() })
}

/** Where the shortcuts of this computer lead: the domain while it answers and its name leads here, otherwise the local address. */
export async function homeAddress() {
  const { origin, expiresAt } = status
  if (!origin || !expiresAt || Date.parse(expiresAt) <= Date.now()) return "/"
  // Without internet the name may not be found, and the local address always works. The wait keeps the click quick.
  const found = await Promise.race([
    dns.lookup(new URL(origin).hostname, { family: 4 }).then(({ address }) => address, () => ""),
    new Promise<string>(done => setTimeout(done, 2000, "").unref()),
  ])
  const own = Object.values(networkInterfaces()).flat().some(card => card?.address === found)
  return own ? origin + "/" : "/"
}

function stopServing() {
  for (const server of [secure, plain]) {
    server?.close()
    server?.closeAllConnections()
  }
  secure = plain = undefined
  blocked = false
  serving = ""
  Object.assign(status, { origin: null, expiresAt: null })
}

let waysAt = 0
let asking: Promise<void> | undefined
/** Adapters come and go while Gestão is open. Asking Windows takes a second or two, so not on every read, and only once at a time. */
export async function refreshWays(maximumAge = 0) {
  if (!enabled || Date.now() - waysAt < maximumAge) return
  return asking ??= lanWays().then(ways => {
    status.ways = ways.map(({ name, address }) => ({ name, address }))
    waysAt = Date.now()
  }).finally(() => { asking = undefined })
}

let lastTry = 0
async function apply(urgent: boolean) {
  const { NETWORK_DOMAIN: host, NETWORK_ADAPTER: adapter = "auto", CLOUDFLARE_TOKEN: token } = await settingValues()
  await refreshWays()
  const chosen = adapter === "auto" ? status.ways[0] : status.ways.find(way => way.name === adapter)
  status.lan = chosen?.address ?? null
  // The other screens keep the address they have while someone looks into it.
  if (!host && await unreadable("NETWORK_DOMAIN")) throw new NetworkError("Não foi possível ler o endereço salvo. Digite de novo os dados em Gestão → Integrações.")
  if (!host) {
    stopServing()
    Object.assign(status, { phase: "off", problem: "" })
    return
  }
  // What is already on disk works without internet.
  let certificate = savedCertificate(host)
  if (certificate) await serve(certificate)
  else {
    // A new name starts from nothing, even while the old one was working.
    stopServing()
    Object.assign(status, { phase: "working", problem: "" })
  }
  if (!token) throw new NetworkError(tokenMissing)
  // Keep the published address: the cable may be out for a minute, and another adapter would be the wrong place.
  if (!status.lan && adapter !== "auto") throw new NetworkError(`A placa ${adapter} não está conectada. Escolha outro endereço.`)
  if (!status.lan) throw new NetworkError("Este computador não está conectado à rede do restaurante.")
  const { records } = await findZone(token, host)
  await pointName(token, records, host, { type: "A", content: status.lan, ttl: 3600, proxied: false })
  if (certificate && !due(certificate)) return
  // The authority blocks a name after a few failures in one hour.
  if (!urgent && Date.now() - lastTry < 55 * 60_000) return
  lastTry = Date.now()
  certificate = await issue(token, records, host)
  await serve(certificate)
}

let enabled = false
let current: Promise<void> | undefined
let again = false
/** Brings the address, certificate and listener in line with the saved settings. Calls made meanwhile run once more after. */
export function syncNetwork(urgent = true): Promise<void> | undefined {
  if (!enabled) return
  if (current) { again ||= urgent; return current }
  if (urgent && !status.origin) Object.assign(status, { phase: "working", problem: "" })
  return current = apply(urgent).then(() => {
    status.phase = status.origin ? "ready" : status.phase === "off" ? "off" : "failed"
    if (status.origin) status.problem = ""
  }).catch(error => {
    if (!(error instanceof NetworkError)) console.error("Network:", error instanceof Error ? error.message : error)
    status.problem = error instanceof NetworkError ? error.message : "Não foi possível preparar o acesso das outras telas."
    status.phase = status.origin ? "ready" : "failed"
  }).finally(() => {
    current = undefined
    if (again) { again = false; return syncNetwork() }
  })
}

export function startNetwork() {
  enabled = true
  void syncNetwork()
  const timer = setInterval(() => void syncNetwork(false), checkEvery).unref()
  // Another program may let go of the port, or the settings may be readable again. This needs no internet.
  const reopen = setInterval(() => { if (blocked && !secure && !current) void syncNetwork(false) }, reopenEvery).unref()
  const stop = () => { enabled = false; clearInterval(timer); clearInterval(reopen); stopServing() }
  process.once("SIGTERM", stop)
  return stop
}
