import { existsSync } from "node:fs"
import { readdir, readFile } from "node:fs/promises"
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http"
import { gzipSync } from "node:zlib"
import { extname, join, normalize, sep } from "node:path"
import { getRequestListener } from "@hono/node-server"
import type { StoreDoor } from "../../src/store/admin.ts"
import { appDirectory } from "../paths.ts"
import { settingValues } from "../settings.ts"
import { closeFollowers } from "./follow.ts"
import { createStore, type Site } from "./public.ts"
import { allow, visitorOf } from "./limits.ts"
import { setSite } from "./origin.ts"
import { headOf, manifest, robots, sitemap } from "./seo.ts"

/*
 * The online store's own listener. It answers on this computer only, is off until switched on in Gestão → Integrações, and
 * shares nothing with the listeners of the staff app except the database: other app, other files, other cookie, other
 * port. A tunnel or reverse proxy may stand in front of this one. Never put one in front of the others.
 */
export const storePort = Number(process.env.PRIMOS_STORE_PORT ?? 3080)
const folder = join(appDirectory, "dist-store")
const types: Record<string, string> = { ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp", ".woff2": "font/woff2", ".ico": "image/x-icon" }
const policy = "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
export const headers = (site: Site) => ({ "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "x-frame-options": "DENY", "permissions-policy": "camera=(), microphone=(), payment=(), geolocation=(self), publickey-credentials-get=(self), publickey-credentials-create=(self)", "content-security-policy": policy, ...(site.secure ? { "strict-transport-security": "max-age=31536000" } : {}) })

/** A file of the store's bundle, by an address under /loja/. Shared with the staff listener, which shows the preview. */
export async function storeAsset(path: string) {
  let name
  try { name = decodeURIComponent(path) } catch { return null }
  const file = normalize(join(folder, name.replace(/^\/loja\//, "/")))
  if (!file.startsWith(folder + sep) || !types[extname(file)]) return null
  try { return { body: await readFile(file), type: types[extname(file)] } } catch { return null }
}
export const storePage = () => readFile(join(folder, "index.html"), "utf8").catch(() => null)
/** The addresses of the files the page uses. The worker is not one of them. */
export const storeFiles = async () => (await readdir(folder, { recursive: true }).catch(() => [])).map(name => "/loja/" + name.replaceAll("\\", "/")).filter(path => types[extname(path)] && path !== "/loja/sw.js")
/** The page of one address, with its own title and sharing data. */
export async function pageOf(path: string, site: Site) {
  const page = await storePage()
  if (!page) return null
  const meta = await headOf(path, site)
  return { ...meta, html: page.replace(/<title>.*?<\/title>/, () => meta.html) }
}

let domain = ""
/** Names this listener answers for. Any other is refused, so no other site can point a name here. */
function siteOf(request: IncomingMessage, port: number): Site | null {
  const host = (request.headers.host ?? "").toLowerCase()
  if (domain && host === domain) return { origin: "https://" + domain, host: domain, secure: true }
  return ["localhost:" + port, "127.0.0.1:" + port].includes(host) ? { origin: "http://" + host, host: host.split(":")[0], secure: false } : null
}

const small = new Map<string, { size: number; body: Buffer }>()
/** Each file of the bundle is compressed once. There are a few dozen. */
function squeezed(path: string, body: Buffer) {
  const kept = small.get(path)
  if (kept?.size === body.length) return kept.body
  const next = gzipSync(body)
  small.set(path, { size: body.length, body: next })
  return next
}
async function pages(request: IncomingMessage, response: ServerResponse, site: Site) {
  const { pathname: path } = new URL(request.url ?? "/", "http://localhost"), head = request.method === "HEAD"
  const answer = (code: number, type: string, body: string | Buffer, cache: string, more: Record<string, string> = {}) => { response.writeHead(code, { ...headers(site), "content-type": type, "content-length": Buffer.byteLength(body), "cache-control": cache, ...more }); response.end(head ? undefined : body) }
  if (path.startsWith("/loja/") || path === "/sw.js") {
    const file = await storeAsset(path)
    const smaller = file && /^text\//.test(file.type) && request.headers["accept-encoding"]?.includes("gzip") ? squeezed(path, file.body) : null
    return file ? answer(200, file.type, smaller ?? file.body, path.startsWith("/loja/assets/") ? "public, max-age=31536000, immutable" : "no-cache", smaller ? { "content-encoding": "gzip", vary: "accept-encoding" } : {}) : answer(404, "text/plain", "", "no-store")
  }
  if (path === "/robots.txt") return answer(200, "text/plain; charset=utf-8", await robots(site), "public, max-age=3600")
  if (path === "/sitemap.xml") { const map = await sitemap(site); return map ? answer(200, "application/xml; charset=utf-8", map, "public, max-age=3600") : answer(404, "text/plain", "", "no-store") }
  if (path === "/manifest.webmanifest") return answer(200, "application/manifest+json; charset=utf-8", await manifest(), "no-cache")
  const page = await pageOf(path, site)
  if (!page) return answer(503, "text/plain; charset=utf-8", "A loja não foi preparada neste computador.", "no-store")
  return answer(page.found ? 200 : 404, "text/html; charset=utf-8", page.html, "no-cache", page.indexed ? {} : { "x-robots-tag": "noindex, nofollow" })
}

let door: Server | undefined
export const doorPort = () => door ? (door.address() as { port: number }).port : null
export async function openStoreDoor(port = storePort) {
  if (door) return doorPort()!
  const app = createStore()
  const server = createServer({ requestTimeout: 30_000, headersTimeout: 15_000, maxHeaderSize: 16_384 }, (request, response) => {
    const site = siteOf(request, (server.address() as { port: number } | null)?.port ?? port), path = (request.url ?? "/").split("?")[0]
    if (!site) return void response.writeHead(421, { "content-type": "text/plain" }).end()
    // Typed without https, the address would carry names and phones in the clear. Only ever makes a visit safer, so the header may be believed.
    if (site.secure && request.headers["x-forwarded-proto"] === "http") return void (request.method === "GET" || request.method === "HEAD" ? response.writeHead(308, { location: site.origin + (request.url?.startsWith("/") ? request.url : "/"), "cache-control": "no-store" }) : response.writeHead(403)).end()
    if (path.startsWith("/api/")) return void getRequestListener((r, env) => app.fetch(r, { ...env, site }), { overrideGlobalObjects: false })(request, response)
    if (!["GET", "HEAD"].includes(request.method ?? "")) return void response.writeHead(405).end()
    if (!allow(visitorOf(request, site), "pages", 240)) return void response.writeHead(429, { "content-type": "text/plain; charset=utf-8", "retry-after": "30" }).end("Muitas solicitações. Aguarde um minuto.")
    pages(request, response, site).catch(() => { if (response.headersSent) response.destroy(); else response.writeHead(503, { "content-type": "text/plain; charset=utf-8" }).end("Tente de novo em instantes.") })
  })
  server.maxConnections = 1_000
  await new Promise<void>((ready, fail) => server.once("error", fail).listen(port, "127.0.0.1", ready))
  server.on("error", error => console.error("Store:", error.message))
  door = server
  setSite({ open: true })
  return doorPort()!
}
export function closeStoreDoor() {
  closeFollowers()
  door?.close()
  door?.closeAllConnections()
  door = undefined
  setSite({ open: false })
}

let problem = "", enabled = false, current: Promise<void> | undefined
/** Opens or closes the listener as the saved settings say. */
export function syncStoreDoor() {
  if (!enabled) return
  return current = (current ?? Promise.resolve()).then(async () => {
    const { STORE_LISTENER: on = "off", STORE_DOMAIN: name = "" } = await settingValues()
    setStoreDomain(name)
    if (on !== "on") { problem = ""; closeStoreDoor(); return }
    try { await openStoreDoor(); problem = "" } catch (error) { problem = (error as NodeJS.ErrnoException).code === "EADDRINUSE" ? `A porta ${storePort} está em uso por outro programa neste computador.` : "Não foi possível abrir a loja neste computador." }
  }).catch(() => { problem = "Não foi possível ler as configurações da loja." })
}
/** The address customers use, once the owner set one. No QR code or link is offered without it. */
export async function storeDoor(): Promise<Omit<StoreDoor, "tunnel">> {
  const { STORE_LISTENER: on = "off", STORE_DOMAIN: name = "" } = await settingValues()
  return { on: on === "on", local: doorPort() ? "http://localhost:" + doorPort() : null, origin: name ? "https://" + name : null, problem, built: existsSync(join(folder, "index.html")) }
}
/** For tests, which have no settings to save. */
export const setStoreDomain = (name: string) => { domain = name; setSite({ domain }) }
export function startStoreDoor() {
  enabled = true
  void syncStoreDoor()
  const stop = () => { enabled = false; closeStoreDoor() }
  process.once("SIGTERM", stop)
  process.once("SIGINT", stop)
}
