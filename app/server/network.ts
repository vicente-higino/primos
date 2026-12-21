import { createSocket } from "node:dgram"
import { X509Certificate } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { createServer as createHttpServer, request as httpRequest, type IncomingMessage, type Server, type ServerResponse } from "node:http"
import { createServer as createHttpsServer, type Server as SecureServer } from "node:https"
import { isIPv4 } from "node:net"
import { join } from "node:path"
import { getRequestListener } from "@hono/node-server"
import acme from "acme-client"
import { z } from "zod"
import type { NetworkStatus } from "../src/network.ts"
import { privateIPv4 } from "../src/printing.ts"
import { dataDirectory } from "./paths.ts"
import { settingValues } from "./settings.ts"

/*
 * HTTPS for the other screens of the Windows package. The owner's domain, kept in Cloudflare, points to this computer's
 * private address. Let's Encrypt gives the certificate after a temporary DNS record proves the domain, so no router port
 * is opened and nothing here is reachable from the internet. Screens connect straight to this process, never through a
 * proxy: the checks for "only on the server computer" depend on the real address of the connection.
 */
const cloudflare = process.env.PRIMOS_CLOUDFLARE_URL ?? "https://api.cloudflare.com/client/v4"
const authority = process.env.PRIMOS_ACME_URL ?? acme.directory.letsencrypt.production
const dnsWait = Number(process.env.PRIMOS_DNS_WAIT ?? 30_000)
const securePort = Number(process.env.PRIMOS_HTTPS_PORT ?? 443)
const plainPort = Number(process.env.PRIMOS_HTTP_PORT ?? 80)
const folder = join(dataDirectory, "https")
const mark = "Primos: servidor do restaurante"
const checkEvery = 30 * 60_000

/** A problem the operator can act on. Its message goes to the screen. */
class NetworkError extends Error {}

type Handler = Parameters<typeof getRequestListener>[0]
let api: Handler | undefined
/** createApp hands over its routes, so both listeners share the same workers and live screens. */
export const shareApi = (handler: Handler) => { api = handler }

const status: NetworkStatus = { phase: "off", origin: null, lan: null, expiresAt: null, problem: "" }
export const networkStatus = (): NetworkStatus => ({ ...status })

const recordShape = z.object({ id: z.string(), type: z.string(), content: z.string().optional(), comment: z.string().nullish(), proxied: z.boolean().optional() })
async function dns<T>(token: string, path: string, shape: z.ZodType<T>, method = "GET", body?: object): Promise<T> {
  let response
  try {
    response = await fetch(cloudflare + path, { method, signal: AbortSignal.timeout(20_000), body: body && JSON.stringify(body),
      headers: { authorization: "Bearer " + token, "content-type": "application/json" } })
  } catch { throw new NetworkError("Sem resposta da Cloudflare. Confira a internet.") }
  // Cloudflare also answers 400 to a malformed token, but only for a read is that the likely reason.
  if ([401, 403].includes(response.status) || (response.status === 400 && method === "GET")) throw new NetworkError("A Cloudflare recusou o token. Confira o token e as permissões dele.")
  if (!response.ok) throw new NetworkError("A Cloudflare não aceitou a alteração do domínio (erro " + response.status + "). Confira os registros deste nome.")
  return z.object({ result: shape }).parse(await response.json()).result
}

async function findZone(token: string, host: string) {
  const parts = host.split(".")
  for (let i = 0; i < parts.length - 1; i++) {
    const [zone] = await dns(token, "/zones?name=" + parts.slice(i).join("."), z.array(z.object({ id: z.string() })))
    if (zone) return "/zones/" + zone.id + "/dns_records"
  }
  throw new NetworkError("O token não dá acesso a este domínio.")
}

/** Points the name here. A record someone else made, such as the restaurant's website, is never changed. */
async function pointAddress(token: string, records: string, host: string, lan: string) {
  const found = await dns(token, records + "?name=" + host, z.array(recordShape))
  const used = found.filter(record => ["A", "AAAA", "CNAME"].includes(record.type))
  if (used.length === 1 && used[0].type === "A" && used[0].content === lan && !used[0].proxied) return
  const own = used.find(record => record.type === "A" && record.comment === mark)
  if (used.some(record => record !== own)) throw new NetworkError(`${host} já é usado na Cloudflare. Escolha outro nome, como caixa.${host.split(".").slice(-2).join(".")}.`)
  const record = { type: "A", name: host, content: lan, ttl: 3600, proxied: false, comment: mark }
  await dns(token, records + (own ? "/" + own.id : ""), recordShape, own ? "PUT" : "POST", record)
}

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
  if (!existsSync(accountFile)) writeFileSync(accountFile, await acme.crypto.createPrivateEcdsaKey(), { flag: "wx" })
  const client = new acme.Client({ directoryUrl: authority, accountKey: readFileSync(accountFile) })
  const [key, csr] = await acme.crypto.createCsr({ commonName: host, altNames: [host] }, await acme.crypto.createPrivateEcdsaKey())
  const name = "_acme-challenge." + host
  let cert
  try {
    cert = await client.auto({
      csr, termsOfServiceAgreed: true, challengePriority: ["dns-01"], skipChallengeVerification: true,
      challengeCreateFn: async (_authorization, _challenge, content) => {
        // Left over from an attempt cut short.
        for (const old of await dns(token, records + "?type=TXT&name=" + name, z.array(recordShape)))
          if (old.comment === mark) await dns(token, records + "/" + old.id, z.unknown(), "DELETE")
        await dns(token, records, recordShape, "POST", { type: "TXT", name, content: `"${content}"`, ttl: 60, comment: mark })
        await new Promise(done => setTimeout(done, dnsWait))
      },
      challengeRemoveFn: async () => {
        for (const old of await dns(token, records + "?type=TXT&name=" + name, z.array(recordShape)))
          if (old.comment === mark) await dns(token, records + "/" + old.id, z.unknown(), "DELETE")
      },
    })
  } catch (error) {
    if (error instanceof NetworkError) throw error
    console.error("Certificate:", error instanceof Error ? error.message : error)
    throw new NetworkError("O certificado não foi emitido. O Primos tenta de novo em até uma hora.")
  }
  const certificate = { host, cert, key: key.toString() }
  writeFileSync(certificateFile + ".part", JSON.stringify(certificate))
  renameSync(certificateFile + ".part", certificateFile)
  return certificate
}

/** The address this computer uses to reach the network. Connecting a UDP socket sends nothing. */
function lanAddress() {
  return new Promise<string | null>(done => {
    const socket = createSocket("udp4")
    const finish = (address: string | null) => { socket.close(); done(address && isIPv4(address) && privateIPv4(address) ? address : null) }
    socket.once("error", () => finish(null))
    socket.connect(53, "1.1.1.1", () => finish(socket.address().address))
  })
}

let secure: SecureServer | undefined
let plain: Server | undefined
let serving = ""

function pageFromMain(request: IncomingMessage, response: ServerResponse) {
  // The main listener owns the built client. Only plain files travel this way, so it adds no trust.
  const upstream = httpRequest({ host: "127.0.0.1", port: Number(process.env.API_PORT ?? 3001), path: request.url, method: request.method }, page => {
    response.writeHead(page.statusCode ?? 502, page.headers)
    page.pipe(response)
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
    await new Promise<void>((ready, fail) => {
      server.once("error", (error: NodeJS.ErrnoException) => fail(new NetworkError(["EADDRINUSE", "EACCES"].includes(error.code ?? "")
        ? `A porta ${securePort} está em uso por outro programa neste computador.` : "Não foi possível abrir o endereço da rede.")))
      server.listen(securePort, "0.0.0.0", ready)
    })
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

function stopServing() {
  for (const server of [secure, plain]) {
    server?.close()
    server?.closeAllConnections()
  }
  secure = plain = undefined
  serving = ""
  Object.assign(status, { origin: null, expiresAt: null })
}

let lastTry = 0
async function apply(urgent: boolean) {
  const { NETWORK_DOMAIN: host, CLOUDFLARE_TOKEN: token } = await settingValues()
  status.lan = await lanAddress() ?? status.lan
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
  if (!token) throw new NetworkError("Informe o token da Cloudflare.")
  if (!status.lan) throw new NetworkError("Este computador não está conectado à rede do restaurante.")
  const records = await findZone(token, host)
  await pointAddress(token, records, host, status.lan)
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
  const stop = () => { enabled = false; clearInterval(timer); stopServing() }
  process.once("SIGTERM", stop)
  return stop
}
