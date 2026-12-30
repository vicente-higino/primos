// The real server in a process of its own, for tests that end it without warning. Never the installed Primos.
import assert from "node:assert/strict"
import { spawn, type ChildProcess } from "node:child_process"
import { createServer, type AddressInfo } from "node:net"
import { createInterface } from "node:readline"
import { appDirectory } from "../server/paths.ts"
import { isolated } from "./operations.ts"

const free = () => new Promise<number>(done => {
  const probe = createServer().listen(0, "127.0.0.1", () => { const { port } = probe.address() as AddressInfo; probe.close(() => done(port)) })
})
export type Reply<T = Record<string, unknown>> = { status: number; error?: string; data: T }

export class ServerProcess {
  child?: ChildProcess
  port = 0
  log = ""
  readonly env: NodeJS.ProcessEnv
  /** first: marks an empty database as the restaurant's own, as the installed Primos does. */
  readonly first: boolean
  constructor(env: NodeJS.ProcessEnv = {}, first = false) { this.env = env; this.first = first }

  async start() {
    assert.ok(isolated, "Use a disposable verify_ database")
    // The same port after a restart, as in the restaurant.
    this.port ||= await free()
    const code = this.first ? 'const { initialize } = await import("./server/initialize.ts"); await initialize(); await import("./server/index.ts")' : 'await import("./server/index.ts")'
    const child = this.child = spawn(process.execPath, ["--input-type=module", "-e", code], { cwd: appDirectory, windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
      // Without the mark of the test runner, which would leave printing and the other workers off.
      env: { ...process.env, NODE_TEST_CONTEXT: undefined, ...this.env, API_HOST: "127.0.0.1", API_PORT: String(this.port), API_TLS_CERT_PATH: "", API_TLS_KEY_PATH: "" } })
    child.stderr!.on("data", chunk => { this.log += chunk })
    const lines = createInterface({ input: child.stdout! })
    await new Promise<void>((ready, fail) => {
      lines.on("line", line => { this.log += line + "\n"; if (line === "PostgreSQL connected") ready() })
      child.once("exit", code => fail(new Error(`The server ended with ${code}\n${this.log}`)))
    })
    return this
  }
  /** As a power cut or a crash: nothing is closed or saved. */
  async kill() {
    const { child } = this
    if (!child || child.exitCode !== null) return
    const gone = new Promise(done => child.once("exit", done))
    child.kill("SIGKILL")
    await gone
    this.child = undefined
  }
  get base() { return `http://127.0.0.1:${this.port}/api/` }
  async call<T = Record<string, unknown>>(method: string, path: string, headers: Record<string, string>, body?: unknown): Promise<Reply<T>> {
    const response = await fetch(this.base + path, { method, headers, body: body === undefined ? undefined : body instanceof Uint8Array ? new Uint8Array(body) : JSON.stringify(body) })
    const text = await response.text(), data = /^[[{]/.test(text) ? JSON.parse(text) : text
    return { status: response.status, error: data?.error, data }
  }
}

/** One digest of every row of each table. Equal digests mean that nothing changed. */
export async function digests(query: (sql: string) => Promise<Record<string, unknown>[]>, skip: RegExp = /^$/) {
  const tables = (await query("SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public' ORDER BY 1")).map(row => String(row.name)).filter(name => !skip.test(name))
  const all = await query(tables.map(name => `SELECT '${name}' AS name, count(*)::int AS n, coalesce(md5(string_agg(md5(t::text), '' ORDER BY md5(t::text))), '') AS sum FROM "${name}" t`).join(" UNION ALL "))
  return Object.fromEntries(all.map(row => [String(row.name), row.n + ":" + row.sum]))
}
