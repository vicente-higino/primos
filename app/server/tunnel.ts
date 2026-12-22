import { execFile, spawn, type ChildProcess } from "node:child_process"
import { randomBytes } from "node:crypto"
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createServer, type Server } from "node:http"
import { createServer as createSocketServer, type AddressInfo } from "node:net"
import { join } from "node:path"
import { getRequestListener } from "@hono/node-server"
import { z } from "zod"
import type { TunnelStatus } from "../src/network.ts"
import { cloud, findZone, NetworkError, pointName, removeOwn } from "./cloudflare.ts"
import { markOutside } from "./http/context.ts"
import { pageFromMain, sharedApi } from "./network.ts"
import { appDirectory, dataDirectory } from "./paths.ts"
import { settingValues } from "./settings.ts"

/*
 * The couriers' screen on mobile data. Cloudflare's own program opens an outgoing tunnel, so no router port is opened.
 * It delivers visitors to a separate listener, the door below, which knows only the routes of that screen. The door marks
 * its connections as outside: they never count as this computer, whatever their address or headers say.
 */
const folder = join(dataDirectory, "https")
const tunnelFile = join(folder, "tunnel.json"), pidFile = join(folder, "tunnel.pid")
/** Replaced by tests. The package carries the program under this name, apart from any copy the owner installed. */
export const program = { file: join(appDirectory, "..", "tunnel", "primos-tunnel.exe"), args: [] as string[] }

const status: TunnelStatus = { phase: "off", origin: null, problem: "" }
export const tunnelStatus = (): TunnelStatus => ({ ...status })

const routes = new Set(["POST /api/session", "DELETE /api/session", "POST /api/session/renew", "POST /api/password", "GET /api/health", "GET /api/events", "GET /api/queue", "POST /api/delivery"])

let door: Server | undefined
/** Listens only on this computer, for the tunnel program. */
export async function openDoor() {
  if (door) return (door.address() as AddressInfo).port
  const listener = getRequestListener(sharedApi(), { overrideGlobalObjects: false })
  const server = createServer((request, response) => {
    response.setHeader("strict-transport-security", "max-age=31536000")
    response.setHeader("x-robots-tag", "noindex, nofollow")
    const path = (request.url ?? "/").split("?")[0]
    const answer = (code: number, value: object) => response.writeHead(code, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify(value))
    if (routes.has(request.method + " " + path)) void listener(request, response)
    // The first manager is never created from the internet.
    else if (request.method === "GET" && path === "/api/setup") answer(200, { needed: false })
    else if (["GET", "HEAD"].includes(request.method ?? "") && !path.startsWith("/api/")) pageFromMain(request, response)
    else answer(404, { error: "Not found" })
  })
  server.on("connection", markOutside)
  await new Promise<void>((ready, fail) => server.once("error", fail).listen(0, "127.0.0.1", ready))
  door = server
  return (server.address() as AddressInfo).port
}

const tunnelShape = z.object({ account: z.string(), id: z.uuid(), secret: z.string(), host: z.string() })
type Tunnel = z.infer<typeof tunnelShape>
function savedTunnel(): Tunnel | null {
  try { return tunnelShape.parse(JSON.parse(readFileSync(tunnelFile, "utf8"))) } catch { return null }
}
const save = (tunnel: Tunnel) => { mkdirSync(folder, { recursive: true }); writeFileSync(tunnelFile, JSON.stringify(tunnel)) }

const denied = "O token também precisa da permissão Conta → Cloudflare Tunnel → Editar."
async function prepareTunnel(token: string, account: string, host: string): Promise<Tunnel> {
  const path = "/accounts/" + account + "/cfd_tunnel"
  const saved = savedTunnel()
  if (saved?.account === account) {
    // Deleted ones stay listed for a while, marked.
    const rows = await cloud(token, path + "?is_deleted=false&uuid=" + saved.id, z.array(z.object({ id: z.string() })), "GET", undefined, denied)
    if (rows.some(row => row.id === saved.id)) return { ...saved, host }
  }
  const secret = randomBytes(32).toString("base64")
  const { id } = await cloud(token, path, z.object({ id: z.uuid() }), "POST",
    { name: "primos-" + randomBytes(4).toString("hex"), config_src: "local", tunnel_secret: secret }, denied)
  return { account, id, secret, host }
}

let child: ChildProcess | undefined
let running = ""
let ready: string | undefined
function stopProgram() {
  child?.removeAllListeners("exit")
  child?.kill()
  child = undefined
  running = ""
  ready = undefined
  rmSync(pidFile, { force: true })
}

/** A program left by a server that was cut off would keep sending visitors to a door that no longer exists. */
async function stopLeftover() {
  let pid = ""
  try { pid = readFileSync(pidFile, "utf8").trim() } catch { return }
  if (/^\d+$/.test(pid)) await new Promise<void>(done => {
    execFile(join(process.env.SystemRoot ?? "C:\\Windows", "System32", "taskkill.exe"), ["/F", "/FI", "PID eq " + pid, "/FI", "IMAGENAME eq primos-tunnel.exe"],
      { windowsHide: true }, () => done())
  })
  rmSync(pidFile, { force: true })
}

const freePort = () => new Promise<number>((done, fail) => {
  const probe = createSocketServer().once("error", fail)
  probe.listen(0, "127.0.0.1", () => { const { port } = probe.address() as AddressInfo; probe.close(() => done(port)) })
})

async function runProgram(tunnel: Tunnel, port: number) {
  const wanted = [tunnel.id, tunnel.host, port].join(" ")
  if (child && running === wanted) return
  stopProgram()
  const metrics = await freePort()
  const credentials = join(folder, "tunnel-credentials.json"), config = join(folder, "tunnel-config.yml")
  writeFileSync(credentials, JSON.stringify({ AccountTag: tunnel.account, TunnelID: tunnel.id, TunnelSecret: tunnel.secret }))
  // JSON is valid YAML, which avoids quoting Windows paths by hand.
  writeFileSync(config, JSON.stringify({ tunnel: tunnel.id, "credentials-file": credentials, metrics: "127.0.0.1:" + metrics, "no-autoupdate": true,
    ingress: [{ hostname: tunnel.host, service: "http://127.0.0.1:" + port }, { service: "http_status:404" }] }))
  const { SystemRoot, TEMP, TMP } = process.env
  // Its own short environment: this process's carries the database password.
  const started = spawn(program.file, [...program.args, "tunnel", "--config", config, "run"], { windowsHide: true, env: { SystemRoot, TEMP, TMP }, stdio: ["ignore", "ignore", "pipe"] })
  let last = ""
  started.stderr.setEncoding("utf8").on("data", (text: string) => {
    for (const line of text.split("\n")) if (/ (ERR|FTL) /.test(line) && line.slice(21) !== last) { last = line.slice(21); console.error("Tunnel:", line.trim().slice(0, 300)) }
  })
  started.once("error", error => { console.error("Tunnel:", error.message); if (child === started) child = undefined })
  started.once("exit", () => { if (child === started) { child = undefined; running = "" } })
  child = started
  running = wanted
  ready = "http://127.0.0.1:" + metrics + "/ready"
  if (started.pid) writeFileSync(pidFile, String(started.pid))
}

const connected = async () => !!child && !!ready && fetch(ready, { signal: AbortSignal.timeout(3000) }).then(response => response.ok, () => false)

let address = ""
function closeDoor() {
  stopProgram()
  door?.close()
  door?.closeAllConnections()
  door = undefined
  address = ""
  Object.assign(status, { origin: null })
}

async function apply() {
  const { COURIER_DOMAIN: host, NETWORK_DOMAIN: screens, CLOUDFLARE_TOKEN: token } = await settingValues()
  const saved = savedTunnel()
  if (!host || (address && address !== host)) closeDoor()
  // Take back the old name. The tunnel itself stays in the account for the next time.
  if (saved?.host && saved.host !== host && token) {
    const zone = await findZone(token, saved.host).catch(() => null)
    if (zone) await removeOwn(token, zone.records, "CNAME", saved.host).then(() => save({ ...saved, host: "" }), () => {})
  }
  if (!host) return Object.assign(status, { phase: "off", problem: "" })
  if (host === screens) throw new NetworkError("Use um nome diferente do endereço das telas.")
  const port = await openDoor()
  // Prepared before: works again after a restart even if the Cloudflare panel does not answer.
  if (saved?.host === host) await runProgram(saved, port)
  if (!token) throw new NetworkError("Informe o token da Cloudflare em Telas na rede (HTTPS).")
  const zone = await findZone(token, host)
  if (host.split(".").length !== zone.name.split(".").length + 1) throw new NetworkError(`Use um nome logo abaixo do domínio, como entregas.${zone.name}.`)
  const tunnel = await prepareTunnel(token, zone.account, host)
  // Saved first, so a refused name never leaves another tunnel behind on each try.
  save({ ...tunnel, host: saved?.host === host ? host : "" })
  await pointName(token, zone.records, host, { type: "CNAME", content: tunnel.id + ".cfargotunnel.com", ttl: 1, proxied: true })
  save(tunnel)
  await runProgram(tunnel, port)
  address = host
}

let enabled = false
let current: Promise<void> | undefined
let again = false
export function syncTunnel(): Promise<void> | undefined {
  if (!enabled) return
  if (current) { again = true; return current }
  if (!status.origin) Object.assign(status, { phase: "working", problem: "" })
  return current = apply().then(() => { status.problem = "" }).then(watch).catch(async error => {
    if (!(error instanceof NetworkError)) console.error("Tunnel:", error instanceof Error ? error.message : error)
    status.problem = error instanceof NetworkError ? error.message : "Não foi possível preparar o acesso dos motoboys."
    // An address prepared earlier may still be working. Nothing here may end the server.
    await watch().catch(() => { status.phase = "failed" })
  }).finally(() => {
    current = undefined
    if (again) { again = false; return syncTunnel() }
  })
}

let waiting = 0
/** Reads whether Cloudflare reaches this computer, and starts the program again if it ended. */
export async function watch() {
  const { COURIER_DOMAIN: host } = await settingValues()
  if (!host) return
  const saved = savedTunnel()
  if (!child && door && saved?.host === host) await runProgram(saved, (door.address() as AddressInfo).port)
  if (await connected()) {
    waiting = 0
    Object.assign(status, { phase: "ready", origin: "https://" + host })
    return
  }
  status.origin = null
  waiting++
  if (status.problem || waiting > 6) {
    status.phase = "failed"
    status.problem ||= "Sem conexão com a Cloudflare. O Primos continua tentando."
  } else status.phase = "working"
}

export function startTunnel() {
  enabled = true
  void stopLeftover().then(syncTunnel)
  const timers = [setInterval(() => void syncTunnel(), 30 * 60_000), setInterval(() => { if (!current) void watch().catch(() => {}) }, 10_000)]
  for (const timer of timers) timer.unref()
  const stop = () => { enabled = false; timers.forEach(clearInterval); closeDoor() }
  process.once("SIGTERM", stop)
  return stop
}
