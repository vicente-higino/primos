import { createHash } from "node:crypto"
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { z } from "zod"
import type { CopyStatus } from "../../src/network.ts"
import { fold } from "../../src/store/fold.ts"
import { permissionsFor, tokenMissing } from "../../src/settings.ts"
import { cloud, findZone, NetworkError } from "../cloudflare.ts"
import { appDirectory, dataDirectory } from "../paths.ts"
import { settingValues } from "../settings.ts"
import { storeView } from "./catalog.ts"
import { headers, pageOf, storeAsset, storeFiles } from "./door.ts"
import { imageFile, picturesOf } from "./images.ts"
import type { Site } from "./public.ts"
import { manifest } from "./seo.ts"
import { liveConfig } from "./state.ts"
import { storeTunnelStatus } from "./tunnel.ts"

/*
 * The store while this computer is off (owner request, 2026-12-25). A small program in the owner's Cloudflare account
 * (edge.js) answers with a copy of the page, the menu and the photos when the tunnel does not. Only what any visitor can
 * already see is copied: never an order, an account or a setting. Off by default, and turning it off removes everything.
 */
const file = join(dataDirectory, "https", "store-copy.json")
const shape = z.object({ account: z.string(), zone: z.string(), host: z.string(), name: z.string(), space: z.string(),
  /** Pattern and id of each route Primos made. */
  routes: z.record(z.string(), z.string()), /** What each address had when it was last sent. */ sent: z.record(z.string(), z.string()) })
type Saved = z.infer<typeof shape>
const read = (): Saved | null => { try { return shape.parse(JSON.parse(readFileSync(file, "utf8"))) } catch { return null } }
const write = (saved: Saved) => { mkdirSync(join(dataDirectory, "https"), { recursive: true }); writeFileSync(file, JSON.stringify(saved)) }

const hash = (value: string | Buffer) => createHash("sha256").update(value).digest("base64url").slice(0, 22)
const more = { denied: "O token da Cloudflare também precisa das permissões " + permissionsFor("copy").join(", ") + ".",
  refused: "A Cloudflare não aceitou a cópia do cardápio" }
const ask = <T>(token: string, path: string, answer: z.ZodType<T>, method = "GET", body?: object, timeout = 20_000) => cloud(token, path, answer, method, body, more.denied, { refused: more.refused, timeout })
const gone = (error: unknown) => { if (error instanceof NetworkError && error.status === 404) return null; throw error }

/** What should be in Cloudflare now, by address. `mark` changes when the content does; files are only read when they must be sent. */
type Item = { mark: string; body: () => Promise<{ type: string; data: Buffer } | null> }
export async function publicCopy(host: string): Promise<Map<string, Item>> {
  const site: Site = { origin: "https://" + host, host, secure: true }, items = new Map<string, Item>()
  const text = (key: string, type: string, value: string, mark = hash(value)) => items.set(key, { mark, body: async () => ({ type, data: Buffer.from(value) }) })
  for (const path of await storeFiles()) {
    // The newer format of each font is enough.
    if (path.endsWith(".woff")) continue
    const asset = await storeAsset(path)
    if (asset) items.set(path, { mark: hash(asset.body), body: async () => ({ type: asset.type, data: asset.body }) })
  }
  // One size of each photo. A photo never changes under its id, so it is read only to be sent.
  for (const id of new Set(picturesOf((await liveConfig())?.config))) items.set("/api/store/images/" + id, { mark: "1", body: async () => { const found = await imageFile(id, 640); return found && { type: found.type, data: Buffer.from(found.data) } } })
  text("/manifest.webmanifest", "application/manifest+json; charset=utf-8", await manifest())
  const view = await storeView(), page = await pageOf("/", site)
  if (!view || !page) throw new NetworkError("A loja não foi preparada neste computador.")
  // Opening times and the queue move by themselves, and the page ignores them in a copy. Once a day its date is renewed.
  const { at, kinds: _k, estimate: _e, ...content } = view
  text("/api/store/menu", "application/json; charset=utf-8", JSON.stringify(fold(view)), hash(JSON.stringify(content) + at.slice(0, 10)))
  // Last, so it never names a file that is not there yet.
  text("/", "text/html; charset=utf-8", page.html)
  return items
}

const done = z.object({ unsuccessful_keys: z.array(z.string()).nullish() }).nullish()
async function send(token: string, saved: Saved) {
  const items = await publicCopy(saved.host), space = `/accounts/${saved.account}/storage/kv/namespaces/${saved.space}`
  let pack: { key: string; value: string; base64: true; metadata: { type: string } }[] = [], size = 0
  const post = async () => {
    if (!pack.length) return
    // Slow uplinks are common, and a sale must not wait behind a photo: small packs, with time to spare.
    const failed = (await ask(token, space + "/bulk", done, "PUT", pack, 120_000))?.unsuccessful_keys ?? []
    for (const { key } of pack) if (!failed.includes(key)) saved.sent[key] = items.get(key)!.mark
    write(saved)
    if (failed.length) throw new NetworkError(more.refused + ". O Primos continua tentando.")
    pack = []; size = 0
  }
  for (const [key, { mark, body }] of items) {
    if (saved.sent[key] === mark) continue
    if (key === "/") await post()
    const found = await body()
    if (!found) continue
    const { type, data } = found
    pack.push({ key, value: data.toString("base64"), base64: true, metadata: { type } }); size += data.length
    if (size > 1_500_000 || pack.length >= 50) await post()
  }
  await post()
  const old = Object.keys(saved.sent).filter(key => !items.has(key))
  if (old.length) { await ask(token, space + "/bulk/delete", z.unknown(), "POST", old); for (const key of old) delete saved.sent[key]; write(saved) }
}

const routeShape = z.array(z.object({ id: z.string(), pattern: z.string(), script: z.string().nullish() }))
/** The more exact address wins. The one without a program comes first, so an order never goes through it, not even for a moment. */
const patterns = (host: string, name: string): [string, string | undefined][] => [[host + "/api/*", undefined], [host + "/api/store/menu", name], [host + "/api/store/images/*", name], [host + "/*", name]]

/** Puts everything in place, or finds it there. */
async function install(token: string, host: string, saved: Saved | null) {
  const { id: zone, account } = await findZone(token, host), name = "primos-loja-" + createHash("sha256").update(host).digest("hex").slice(0, 12)
  const routes = await ask(token, `/zones/${zone}/workers/routes`, routeShape), wanted = patterns(host, name)
  if (routes.some(r => wanted.some(([pattern, script]) => r.pattern === pattern && (r.script || undefined) !== script))) throw new NetworkError(`Já existe um Worker em ${host} na Cloudflare. Remova a rota dele ou escolha outro nome.`)
  const spaces = `/accounts/${account}/storage/kv/namespaces`, spaceShape = z.object({ id: z.string(), title: z.string() })
  let space = saved?.space && saved.account === account ? await ask(token, spaces + "/" + saved.space, spaceShape).catch(gone) : null
  const known = !!space
  if (!space) {
    // The file of this computer was lost: the space may still be there.
    for (let page = 1, full = true; full && !space; page++) { const list = await ask(token, `${spaces}?per_page=100&page=${page}`, z.array(spaceShape)); space = list.find(s => s.title === name) ?? null; full = list.length === 100 }
    space ??= await ask(token, spaces, spaceShape, "POST", { title: name })
  }
  const next: Saved = { account, zone, host, name, space: space.id, routes: saved?.routes ?? {}, sent: known ? saved!.sent : {} }
  write(next)
  await send(token, next)
  const form = new FormData()
  form.set("metadata", new Blob([JSON.stringify({ main_module: "edge.js", compatibility_date: "2026-11-01",
    bindings: [{ type: "kv_namespace", name: "COPY", namespace_id: next.space }, { type: "plain_text", name: "HEADERS", text: JSON.stringify(headers({ origin: "https://" + host, host, secure: true })) }] })], { type: "application/json" }))
  form.set("edge.js", new File([readFileSync(join(appDirectory, "server", "store", "edge.js"))], "edge.js", { type: "application/javascript+module" }))
  await ask(token, `/accounts/${account}/workers/scripts/${name}`, z.unknown(), "PUT", form, 60_000)
  for (const [pattern, script] of wanted) {
    // Turned off, or moved to another name, while the files were on their way.
    if ((await target()).host !== host) return
    const there = routes.find(r => r.pattern === pattern)
    if (there) { if (script) next.routes[pattern] = there.id }
    else next.routes[pattern] = (await ask(token, `/zones/${zone}/workers/routes`, z.object({ id: z.string() }), "POST", { pattern, ...(script ? { script } : {}) })).id
    write(next)
  }
}

/** Takes everything back. The routes go first: without them visitors no longer reach the copy. */
async function remove(token: string, { zone, account, name, space, routes }: Saved) {
  for (const id of Object.values(routes).reverse()) await ask(token, `/zones/${zone}/workers/routes/${id}`, z.unknown(), "DELETE").catch(gone)
  await ask(token, `/accounts/${account}/workers/scripts/${name}?force=true`, z.unknown(), "DELETE").catch(gone)
  await ask(token, `/accounts/${account}/storage/kv/namespaces/${space}`, z.unknown(), "DELETE").catch(gone)
  rmSync(file, { force: true })
}

async function target() {
  const { STORE_COPY: copy, STORE_LISTENER: on, STORE_DOMAIN: host, CLOUDFLARE_TOKEN: token } = await settingValues()
  return { host: copy === "on" && on === "on" && host && await liveConfig() ? host : undefined, token }
}

const status: CopyStatus = { phase: "off", problem: "", at: null }
const often = 5 * 60_000, whole = 6 * 60 * 60_000
let enabled = false, sentAt = 0, checkedAt = 0, waiting = false
async function apply(all: boolean) {
  const { host, token } = await target()
  let saved = read()
  waiting = false
  if (!host && !saved) return void Object.assign(status, { phase: "off", problem: "", at: null })
  if (!token) throw new NetworkError(tokenMissing)
  if (saved && saved.host !== host) { await remove(token, saved); saved = null; status.at = null }
  if (!host) return void Object.assign(status, { phase: "off", problem: "", at: null })
  // The tunnel proves that the name is the store's. Until then it may be someone's website.
  if (!saved && storeTunnelStatus().origin !== "https://" + host) { waiting = true; return void Object.assign(status, { phase: "working", problem: "" }) }
  if (all || !saved || !checkedAt) { await install(token, host, saved); checkedAt = Date.now() }
  else await send(token, saved)
  sentAt = Date.now()
  // Turned off meanwhile: the next turn, already asked for, removes it.
  Object.assign(status, { phase: "ready", problem: "", at: new Date(sentAt).toISOString() })
}

let current: Promise<void> | undefined, again = false
export function syncStoreCopy(all = true): Promise<void> | undefined {
  if (!enabled) return
  if (current) { again ||= all; return current }
  if (all && status.phase !== "ready") Object.assign(status, { phase: "working", problem: "" })
  return current = apply(all).catch(error => {
    if (!(error instanceof NetworkError)) console.error("Store copy:", error instanceof Error ? error.message : error)
    // Whatever was sent before keeps working.
    checkedAt = 0; sentAt = Date.now()
    Object.assign(status, { phase: "failed", problem: error instanceof NetworkError ? error.message : "Não foi possível guardar a cópia do cardápio na Cloudflare." })
  }).finally(() => { current = undefined; if (again) { again = false; return syncStoreCopy() } })
}
/** Sends what changed every few minutes, and looks at everything a few times a day. */
export function watchStoreCopy(now = Date.now()) {
  if (current) return current
  if (waiting) return storeTunnelStatus().origin ? syncStoreCopy() : undefined
  if (now - sentAt < often || (status.phase === "off" && !read())) return
  return syncStoreCopy(now - checkedAt > whole)
}
export const storeCopyStatus = (): CopyStatus => waiting && !["working", "ready"].includes(storeTunnelStatus().phase) ? { phase: "off", problem: "", at: null } : { ...status }
export function startStoreCopy() {
  enabled = true
  void syncStoreCopy()
  const timer = setInterval(() => void watchStoreCopy(), 15_000).unref()
  const stop = () => { enabled = false; clearInterval(timer) }
  process.once("SIGTERM", stop)
  return stop
}
