import { execFile, spawn, type ChildProcess } from "node:child_process"
import { randomBytes } from "node:crypto"
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createServer as createSocketServer, type AddressInfo } from "node:net"
import { join } from "node:path"
import { z } from "zod"
import type { TunnelStatus } from "../src/network.ts"
import { permissionsFor, tokenMissing } from "../src/settings.ts"
import { cloud, findZone, NetworkError, pointName, removeOwn } from "./cloudflare.ts"
import { appDirectory, dataDirectory } from "./paths.ts"

/*
 * Makes a Cloudflare tunnel in the owner's account and keeps its program running. The couriers' door (tunnel.ts) and the
 * online store (store/tunnel.ts) each have one of their own: other credentials, other program, other door. The program
 * opens an outgoing connection, so no router port is opened, and it knows a single address on this computer.
 */
const folder = join(dataDirectory, "https")
/** Replaced by tests. The package carries the program under this name, apart from any copy the owner installed. */
export const program = { file: join(appDirectory, "..", "tunnel", "primos-tunnel.exe"), args: [] as string[] }

const tunnelShape = z.object({ account: z.string(), id: z.uuid(), secret: z.string(), host: z.string() })
type Tunnel = z.infer<typeof tunnelShape>
const contentOf = (tunnel: Pick<Tunnel, "id">) => tunnel.id + ".cfargotunnel.com"

export type TunnelOptions = {
  /** Start of the names of its files under the data folder. Never changes: a new one would leave the old tunnel behind. */
  files: string
  label: string
  /** The first part of the name suggested when it is not right below the domain. */
  example: string
  /** Shown when the reason is not something to act on. */
  failed: string
  /** What the settings ask for now. `clash`: why this name cannot be used. */
  target: () => Promise<{ host?: string; on: boolean; clash?: string; token?: string }>
  door: { open: () => Promise<number>; port: () => number | undefined; close: () => void }
}

export function createTunnel({ files, label, example, failed, target, door }: TunnelOptions) {
  const tunnelFile = join(folder, files + ".json"), pidFile = join(folder, files + ".pid")
  const status: TunnelStatus = { phase: "off", origin: null, problem: "" }

  function savedTunnel(): Tunnel | null {
    try { return tunnelShape.parse(JSON.parse(readFileSync(tunnelFile, "utf8"))) } catch { return null }
  }
  const save = (tunnel: Tunnel) => { mkdirSync(folder, { recursive: true }); writeFileSync(tunnelFile, JSON.stringify(tunnel)) }

  const denied = "O token da Cloudflare também precisa da permissão " + permissionsFor("tunnels")[0] + "."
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

  let enabled = false
  /** Changes whenever everything is closed. Work that began before and is still waiting for an answer then does nothing more. */
  let era = 0
  const over = (mine: number) => !enabled || mine !== era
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

  let queue: Promise<void> = Promise.resolve()
  /** One at a time: two calls at once would leave a program nobody stops. */
  const runProgram = (tunnel: Tunnel, port: number, mine: number) => {
    const turn = queue.then(() => launch(tunnel, port, mine))
    queue = turn.catch(() => {})
    return turn
  }
  async function launch(tunnel: Tunnel, port: number, mine: number) {
    const wanted = [tunnel.id, tunnel.host, port].join(" ")
    if (over(mine) || (child && running === wanted)) return
    const metrics = await freePort()
    if (over(mine)) return
    stopProgram()
    const credentials = join(folder, files + "-credentials.json"), config = join(folder, files + "-config.yml")
    writeFileSync(credentials, JSON.stringify({ AccountTag: tunnel.account, TunnelID: tunnel.id, TunnelSecret: tunnel.secret }))
    // JSON is valid YAML, which avoids quoting Windows paths by hand.
    writeFileSync(config, JSON.stringify({ tunnel: tunnel.id, "credentials-file": credentials, metrics: "127.0.0.1:" + metrics, "no-autoupdate": true,
      ingress: [{ hostname: tunnel.host, service: "http://127.0.0.1:" + port }, { service: "http_status:404" }] }))
    const { SystemRoot, TEMP, TMP } = process.env
    // Its own short environment: this process's carries the database password.
    const started = spawn(program.file, [...program.args, "tunnel", "--config", config, "run"], { windowsHide: true, env: { SystemRoot, TEMP, TMP }, stdio: ["ignore", "ignore", "pipe"] })
    let last = ""
    started.stderr.setEncoding("utf8").on("data", (text: string) => {
      for (const line of text.split("\n")) if (/ (ERR|FTL) /.test(line) && line.slice(21) !== last) { last = line.slice(21); console.error(label + ":", line.trim().slice(0, 300)) }
    })
    started.once("error", error => { console.error(label + ":", error.message); if (child === started) child = undefined })
    started.once("exit", () => { if (child === started) { child = undefined; running = "" } })
    child = started
    running = wanted
    ready = "http://127.0.0.1:" + metrics + "/ready"
    if (started.pid) writeFileSync(pidFile, String(started.pid))
  }

  const connected = async () => !!child && !!ready && fetch(ready, { signal: AbortSignal.timeout(3000) }).then(response => response.ok, () => false)

  let address = ""
  function shut() {
    era++
    stopProgram()
    door.close()
    address = ""
    Object.assign(status, { origin: null })
  }

  /** The address the work in progress is for. */
  let wantedHost: string | undefined
  async function apply() {
    const { host, on, clash, token } = await target()
    wantedHost = on ? host : undefined
    const saved = savedTunnel()
    if (!host || !on || (address && address !== host)) shut()
    const mine = era
    // Take back the old name. The tunnel itself stays in the account for the next time.
    if (saved?.host && saved.host !== host && token) {
      const zone = await findZone(token, saved.host).catch(() => null)
      if (zone) await removeOwn(token, zone.records, "CNAME", saved.host, contentOf(saved)).then(() => save({ ...saved, host: "" }), () => {})
    }
    if (!host || !on) return Object.assign(status, { phase: "off", problem: "" })
    if (clash) { shut(); status.phase = "failed"; throw new NetworkError(clash) }
    // Without the door, the port may belong to another program. Nobody is sent there.
    if (over(mine)) return
    const port = await door.open().catch(error => { shut(); throw error })
    // Prepared before: works again after a restart even if the Cloudflare panel does not answer.
    if (saved?.host === host) await runProgram(saved, port, mine)
    if (!token) throw new NetworkError(tokenMissing)
    const zone = await findZone(token, host)
    if (host.split(".").length !== zone.name.split(".").length + 1) throw new NetworkError(`Use um nome logo abaixo do domínio, como ${example}.${zone.name}.`)
    if (over(mine)) return
    const tunnel = await prepareTunnel(token, zone.account, host)
    // Saved first, so a refused name never leaves another tunnel behind on each try.
    save({ ...tunnel, host: saved?.host === host ? host : "" })
    if (over(mine)) return
    await pointName(token, zone.records, host, { type: "CNAME", content: contentOf(tunnel), ttl: 1, proxied: true })
    save(tunnel)
    if (over(mine)) return
    address = host
    // Earlier failures say nothing of this connection, which gets the whole wait before it counts as failed.
    waiting = 0
    await runProgram(tunnel, port, mine)
  }

  let current: Promise<void> | undefined
  let again = false
  /** Turned off, or given another address, while Cloudflare was still answering about the last one: close now, not after it. */
  async function cut() {
    const { host, on } = await target()
    if (!enabled || (host && on && host === wantedHost)) return
    shut()
    if (!host || !on) Object.assign(status, { phase: "off", problem: "" })
    if (current) again = true
    else void sync()
  }
  function sync(): Promise<void> | undefined {
    if (!enabled) return
    if (current) { again = true; void cut().catch(() => {}); return current }
    if (!status.origin) Object.assign(status, { phase: "working", problem: "" })
    return current = apply().then(() => { status.problem = "" }).then(watch).catch(async error => {
      if (!(error instanceof NetworkError)) console.error(label + ":", error instanceof Error ? error.message : error)
      status.problem = error instanceof NetworkError ? error.message : failed
      // An address prepared earlier may still be working. Nothing here may end the server.
      await watch().catch(() => { status.phase = "failed" })
    }).finally(() => {
      current = undefined
      if (again) { again = false; return sync() }
    })
  }

  let waiting = 0
  /** Reads whether Cloudflare reaches this computer, and starts the program again if it ended. */
  async function watch() {
    const mine = era
    const { host, on, clash } = await target()
    if (!host || !on || clash || over(mine)) return
    const saved = savedTunnel()
    const port = door.port()
    if (!port) stopProgram()
    else if (!child && saved?.host === host) await runProgram(saved, port, mine)
    const answers = await connected()
    if (over(mine)) return
    if (answers) {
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

  function start() {
    enabled = true
    void stopLeftover().catch(error => console.error("Earlier tunnel not closed:", error instanceof Error ? error.message : "")).then(sync)
    const timers = [setInterval(() => void sync(), 30 * 60_000), setInterval(() => { if (!current) void watch().catch(() => {}) }, 10_000)]
    for (const timer of timers) timer.unref()
    const stop = () => { enabled = false; timers.forEach(clearInterval); shut() }
    process.once("SIGTERM", stop)
    return stop
  }

  return { start, sync, watch, status: (): TunnelStatus => ({ ...status }) }
}
