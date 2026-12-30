import { spawn } from "node:child_process"
import { hash, randomBytes } from "node:crypto"
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { rm, statfs } from "node:fs/promises"
import { createServer } from "node:net"
import { join, resolve } from "node:path"
import { z } from "zod"
import { financialDate } from "../src/finance.ts"
import type { Rehearsal } from "../src/backups.ts"
import { basename } from "node:path"
import { backupFolder, databaseName, inspectBackup, saveCopyRecord, tool } from "./backups.ts"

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
async function run(program: "pg_ctl" | "initdb" | "pg_restore" | "pg_dump", args: string[], password?: string, read?: (chunk: Buffer) => void) {
  const env = { ...process.env }
  for (const name of Object.keys(env)) if (/^(PG|DATABASE_URL$)/i.test(name)) delete env[name]
  if (password) env.PGPASSWORD = password
  const child = spawn(program, args, { windowsHide: true, env, timeout: 600_000, stdio: ["ignore", read ? "pipe" : "ignore", "ignore"] })
  if (read) child.stdout!.on("data", read)
  await new Promise<void>((resolve, reject) => {
    child.once("error", reject)
    child.once("close", code => code === 0 ? resolve() : reject(new Error("Rehearsal failed")))
  })
}

/**
 * One digest for each table and for the numbering, from the text that pg_restore and pg_dump write in the same form. Equal
 * digests mean that every row came back as it was: prices, payments, balances and old menus, not only how many there are.
 * PostgreSQL may put restored rows in another order, so a table's digest is the sum of the digests of its rows.
 */
export function contents() {
  const found = new Map<string, string>(), numbering: string[] = [], parts = 8
  let rest: Buffer = Buffer.alloc(0), table: { name: string; rows: number; sum: Uint32Array } | undefined
  function line(bytes: Buffer) {
    if (table) {
      if (bytes.length === 2 && bytes.toString("latin1") === "\\.") { found.set(table.name, table.rows + ":" + table.sum.join()); table = undefined }
      else {
        const row = hash("sha256", bytes, "buffer")
        table.rows++
        for (let i = 0; i < parts; i++) table.sum[i] += row.readUInt32LE(i * 4)
      }
      return
    }
    if (bytes.length > 20_000) return
    const text = bytes.toString("utf8"), copy = /^COPY (public\.\S+ \(.+\)) FROM stdin;$/.exec(text)
    if (copy) table = { name: copy[1], rows: 0, sum: new Uint32Array(parts) }
    else if (text.startsWith("SELECT pg_catalog.setval(")) numbering.push(text)
  }
  return {
    read(chunk: Buffer) {
      const all = rest.length ? Buffer.concat([rest, chunk]) : chunk
      let from = 0
      for (let end = all.indexOf(10); end >= 0; end = all.indexOf(10, from)) {
        // Windows may end lines with CR LF. One that belongs to a value is written as \r.
        line(all.subarray(from, end > from && all[end - 1] === 13 ? end - 1 : end))
        from = end + 1
      }
      rest = all.subarray(from)
    },
    /** In a fixed order. Null when a table was cut in the middle. */
    result: () => table ? null : JSON.stringify([[...found].sort(([a], [b]) => a < b ? -1 : 1), numbering.sort()]),
  }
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

// Called only with the pg_dump just made under exclusive(), or with the one this computer sent outside, never an uploaded
// or user-selected file. That one has its own result, so it leaves the weekly record alone.
export async function rehearse(file: string, outside = false) {
  const note = (value: Rehearsal["result"], last: string | null) => { if (!outside) save(value, last) }
  const lastSuccess = rehearsalStatus()?.lastSuccess ?? null, started = performance.now()
  let folder: string | undefined
  let result: Rehearsal["result"] = "failed"
  running = true
  try {
    note("running", lastSuccess)
    try { await clearRehearsals() } catch { return result = "cleanup" }
    const disk = await statfs(backupFolder)
    let bytes = NaN, zone = ""
    // The time zone too: times are compared as text.
    const size = await tool("psql", ["-XAt", "-c", "SELECT pg_database_size(current_database()), current_setting('timezone')"], { connect: true, line: line => { [bytes, zone] = [Number(line.split("|")[0]), line.split("|")[1]] } })
    if (!size.ok || !Number.isSafeInteger(bytes) || bytes <= 0 || !/^[\w/+-]+$/.test(zone)) return result
    if (disk.bavail * disk.bsize < 5 * 1024 ** 3 + bytes * 2) return result = "space"
    await inspectBackup(file)
    folder = mkdtempSync(join(backupFolder, prefix()))
    writeFileSync(join(folder, ".primos-rehearsal"), "")
    const cluster = join(folder, "pg"), key = join(folder, "password")
    const password = randomBytes(32).toString("hex"), user = "verify_" + randomBytes(10).toString("hex")
    const port = String(await freePort())
    writeFileSync(key, password, { mode: 0o600 })
    await run("initdb", ["-D", cluster, "-U", user, "--auth=scram-sha-256", "--pwfile=" + key, "--locale=C", "--encoding=UTF8",
      "--no-sync", "--set", "listen_addresses=127.0.0.1", "--set", "port=" + port, "--set", "timezone=" + zone, ...(process.platform === "win32" ? [] : ["--set", "unix_socket_directories="])])
    rmSync(key)
    await run("pg_ctl", ["-D", cluster, "-w", "start"])
    const target = ["-h", "127.0.0.1", "-p", port, "-U", user, "-d", "postgres", "-w"]
    await run("pg_restore", [...target, "--no-owner", "--no-acl", "--exit-on-error", "-n", "public", file], password)
    const saved = contents(), restored = contents()
    await run("pg_restore", ["-n", "public", "-f", "-", file], undefined, saved.read)
    await run("pg_dump", [...target, "-n", "public"], password, restored.read)
    if (saved.result() && saved.result() === restored.result()) result = "passed"
  } catch {
    result = "failed"
  } finally {
    if (folder) try { await discard(folder) } catch { result = "cleanup" }
    running = false
    note(result, lastSuccess)
    if (result === "passed" && !outside) saveCopyRecord({ tested: { name: basename(file), seconds: Math.max(1, Math.round((performance.now() - started) / 1000)) } })
  }
  return result
}
