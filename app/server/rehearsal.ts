import { spawn } from "node:child_process"
import { randomBytes } from "node:crypto"
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { rm, statfs } from "node:fs/promises"
import { createServer } from "node:net"
import { join, resolve } from "node:path"
import { z } from "zod"
import { financialDate } from "../src/finance.ts"
import type { Rehearsal } from "../src/backups.ts"
import { backupFolder, databaseName, inspectBackup, tool } from "./backups.ts"

const record = z.strictObject({
  at: z.iso.datetime(), lastSuccess: z.iso.datetime().nullable(),
  result: z.enum(["running", "passed", "space", "failed", "cleanup"]),
})
const report = () => join(backupFolder, databaseName() + "-rehearsal.json")
const week = 7 * 86_400_000
let running = false

export function rehearsalStatus(): Rehearsal | undefined {
  if (!existsSync(report())) return
  try {
    const saved = record.parse(JSON.parse(readFileSync(report(), "utf8")))
    if (!running && saved.result === "running") saved.result = "failed"
    return saved
  } catch {
    return { at: null, lastSuccess: null, result: "failed" }
  }
}

export function rehearsalDue(now: number) {
  const saved = rehearsalStatus()
  return !saved?.lastSuccess || saved.result !== "passed" || financialDate(now) >= financialDate(Date.parse(saved.lastSuccess) + week)
}

function save(result: Rehearsal["result"], lastSuccess: string | null) {
  const at = new Date().toISOString()
  const file = report()
  writeFileSync(file + ".part", JSON.stringify({ at, result, lastSuccess: result === "passed" ? at : lastSuccess }), { mode: 0o600 })
  renameSync(file + ".part", file)
}

async function freePort() {
  const server = createServer()
  return new Promise<number>((resolve, reject) => {
    server.once("error", reject)
    server.listen(0, "127.0.0.1", () => {
      const address = server.address()
      server.close(() => address && typeof address !== "string" ? resolve(address.port) : reject())
    })
  })
}

// No inherited database target or credentials. pg_ctl must not leave a pipe open in the server.
// Only the count query has stdout. Never return or log tool errors containing rows or paths.
async function run(program: "pg_ctl" | "initdb" | "pg_restore" | "psql", args: string[], password?: string) {
  const env = { ...process.env }
  for (const name of Object.keys(env)) if (/^(PG|DATABASE_URL$)/i.test(name)) delete env[name]
  if (password) env.PGPASSWORD = password
  const child = spawn(program, args, { windowsHide: true, env, timeout: 600_000, stdio: ["ignore", program === "psql" ? "pipe" : "ignore", "ignore"] })
  let output = ""
  child.stdout?.on("data", chunk => { output += chunk })
  await new Promise<void>((resolve, reject) => {
    child.once("error", reject)
    child.once("close", code => code === 0 ? resolve() : reject(new Error("Rehearsal failed")))
  })
  return output.trim()
}

const prefix = () => "ensaio-" + databaseName() + "-"
async function discard(folder: string) {
  const cluster = join(folder, "pg"), lock = join(cluster, "postmaster.pid")
  if (existsSync(cluster) && !lstatSync(cluster).isDirectory()) throw new Error("Unexpected rehearsal path")
  if (existsSync(lock)) {
    const [pid, directory] = readFileSync(lock, "utf8").split(/\r?\n/)
    if (!/^\d+$/.test(pid) || !directory || resolve(directory) !== resolve(cluster)) throw new Error("Unknown cluster")
    // A power cut can leave the lock file behind after the process is gone.
    let alive = true
    try { process.kill(Number(pid), 0) } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error
      alive = false
    }
    if (alive) await run("pg_ctl", ["-D", cluster, "-m", "immediate", "-w", "stop"])
  }
  await rm(folder, { recursive: true, force: true, maxRetries: 3 })
}

// Only directories created for this database. Never operate on a junction or the installed cluster.
export async function clearRehearsals() {
  mkdirSync(backupFolder, { recursive: true })
  for (const entry of readdirSync(backupFolder, { withFileTypes: true })) {
    if (!entry.isDirectory() || !entry.name.startsWith(prefix()) || !/^\w{6}$/.test(entry.name.slice(prefix().length))) continue
    const folder = join(backupFolder, entry.name)
    if (existsSync(join(folder, ".primos-rehearsal"))) await discard(folder)
  }
}

// Called only with the pg_dump just made under exclusive(), never an uploaded or user-selected file.
export async function rehearse(file: string) {
  const lastSuccess = rehearsalStatus()?.lastSuccess ?? null
  let folder: string | undefined
  let result: Rehearsal["result"] = "failed"
  running = true
  try {
    save("running", lastSuccess)
    try { await clearRehearsals() } catch { result = "cleanup"; return }
    const disk = await statfs(backupFolder)
    let bytes = NaN
    const size = await tool("psql", ["-XAt", "-c", "SELECT pg_database_size(current_database())"], { connect: true, line: line => { bytes = Number(line) } })
    if (!size.ok || !Number.isSafeInteger(bytes) || bytes <= 0) return
    if (disk.bavail * disk.bsize < 5 * 1024 ** 3 + bytes * 2) { result = "space"; return }
    const copy = await inspectBackup(file)
    folder = mkdtempSync(join(backupFolder, prefix()))
    writeFileSync(join(folder, ".primos-rehearsal"), "")
    const cluster = join(folder, "pg"), key = join(folder, "password")
    const password = randomBytes(32).toString("hex"), user = "verify_" + randomBytes(10).toString("hex")
    const port = String(await freePort())
    writeFileSync(key, password, { mode: 0o600 })
    await run("initdb", ["-D", cluster, "-U", user, "--auth=scram-sha-256", "--pwfile=" + key, "--locale=C", "--encoding=UTF8",
      "--no-sync", "--set", "listen_addresses=127.0.0.1", "--set", "port=" + port, ...(process.platform === "win32" ? [] : ["--set", "unix_socket_directories="])])
    rmSync(key)
    await run("pg_ctl", ["-D", cluster, "-w", "start"])
    const target = ["-h", "127.0.0.1", "-p", port, "-U", user, "-d", "postgres", "-w"]
    await run("pg_restore", [...target, "--no-owner", "--no-acl", "--exit-on-error", "-n", "public", file], password)
    const counts = await run("psql", [...target, "-XAt", "-c",
      'SELECT (SELECT count(*) FROM "Order"), (SELECT count(*) FROM "Customer"), (SELECT count(*) FROM "ServiceState")'], password)
    if (counts === [copy.orders, copy.customers, 1].join("|")) result = "passed"
  } catch {
    result = "failed"
  } finally {
    if (folder) try { await discard(folder) } catch { result = "cleanup" }
    running = false
    save(result, lastSuccess)
  }
}
