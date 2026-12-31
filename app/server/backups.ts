import { spawn } from "node:child_process"
import { createWriteStream, mkdirSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { createInterface } from "node:readline"
import { Transform, type Readable } from "node:stream"
import { pipeline } from "node:stream/promises"
import { statfs } from "node:fs/promises"
import { hourlyKept, type BackupCopy, type BackupDetails, type BackupKind, type CopyProblem } from "../src/backups.ts"
import { attemptNow, readRecord, record } from "./backupRecord.ts"
import { dataDirectory } from "./paths.ts"

/*
 * Copies of the whole database as pg_dump custom-format files in dataDirectory/backups.
 * This file never opens the database through Prisma, so the command line can use it before migrations.
 * Settings stay encrypted inside a copy; settings.key is not part of it.
 */
export class BackupError extends Error {}

export const backupFolder = join(dataDirectory, "backups")
const kept = 30
const uploadLimit = 2_000_000_000
export const labels = { auto: "auto", hourly: "hora", imported: "importada", safety: "antes-de-restaurar" } as const

export function databaseName() {
  return decodeURIComponent(new URL(process.env.DATABASE_URL ?? "").pathname.slice(1))
}

function connection() {
  const url = new URL(process.env.DATABASE_URL ?? "")
  return {
    args: ["-h", url.hostname, "-p", url.port || "5432", "-U", decodeURIComponent(url.username), "-d", databaseName()],
    env: { ...process.env, PGPASSWORD: decodeURIComponent(url.password) },
  }
}

/** Runs a PostgreSQL tool, passing each output line on. Its messages can quote data, so callers must not return them. */
export async function tool(program: "pg_dump" | "pg_restore" | "psql", args: string[], options: { connect?: boolean; line?: (text: string) => void } = {}) {
  const { args: target, env } = connection()
  const child = spawn(program, options.connect ? [...args, ...target] : args, { env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] })
  let errors = ""
  child.stderr.setEncoding("utf8").on("data", (text: string) => { errors = (errors + text).slice(-4000) })
  if (options.line) createInterface({ input: child.stdout }).on("line", options.line)
  else child.stdout.resume()
  const code = await new Promise<number | null>((done, fail) => {
    child.once("error", (error: NodeJS.ErrnoException) => fail(error.code === "ENOENT"
      ? new BackupError(program + " não encontrado. Instale as ferramentas do PostgreSQL.") : error))
    child.once("close", done)
  })
  return { ok: code === 0, errors: errors.trim() }
}

const stampOf = (date: Date) => date.toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15)

/** Only copies this app named. Hand-made files in the folder are never listed or deleted. */
function own(name: string) {
  const prefix = databaseName() + "-"
  const match = name.startsWith(prefix) && /^(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)(?:-([\w-]+))?\.dump$/.exec(name.slice(prefix.length))
  if (!match) return null
  const [, year, month, day, hour, minute, second, label = ""] = match
  return { label, createdAt: `${year}-${month}-${day}T${hour}:${minute}:${second}Z` }
}

function kindOf(label: string): BackupKind {
  if (label === labels.auto) return "automatic"
  if (label === labels.hourly) return "hourly"
  if (label === labels.imported) return "imported"
  if (label === labels.safety) return "safety"
  return label.startsWith("before-") ? "update" : "manual"
}

export function listBackups(): BackupCopy[] {
  mkdirSync(backupFolder, { recursive: true })
  return readdirSync(backupFolder).flatMap(name => {
    const found = own(name)
    return found ? [{ name, kind: kindOf(found.label), createdAt: found.createdAt, size: statSync(join(backupFolder, name)).size }] : []
  }).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

/** A safety copy marks a replacement. Nothing from before it represents the current restaurant. */
export function latestCurrent(copies = listBackups()) {
  const newest = copies.find(copy => copy.kind !== "imported")
  return newest?.kind === "safety" ? undefined : newest
}

export function backupPath(name: string) {
  if (!listBackups().some(copy => copy.name === name)) throw new BackupError("Cópia não encontrada.")
  return join(backupFolder, name)
}

/** More frequent copies must never shorten the daily or pre-restore history. */
function prune(label: string) {
  const pool = (kind: BackupKind) => kind === "hourly" || kind === "automatic" ? kind : "other"
  const selected = pool(kindOf(label)), limit = selected === "hourly" ? hourlyKept : kept
  const group = listBackups().filter(copy => copy.kind !== "imported" && pool(copy.kind) === selected)
  for (const old of group.slice(limit)) rmSync(join(backupFolder, old.name))
  return Math.min(group.length, limit)
}

/** Unfinished work of a server that was cut off. Some of it is plain customer data, and nothing would use or remove it later. */
export function clearInterrupted() {
  mkdirSync(backupFolder, { recursive: true })
  for (const name of readdirSync(backupFolder)) {
    const copy = name.endsWith(".dump.part") && own(name.slice(0, -5))
    if (!copy && !/^(importada\.part(\.aberta)?|externa\.aberta|(restaurar|leitura)-\w{6})$/.test(name)) continue
    try { rmSync(join(backupFolder, name), { recursive: true, force: true }) } catch { /* Still open. The next start tries again. */ }
  }
}

// Decode all table data, including tables the preview does not sample. Never execute the SQL.
export async function verifyArchive(file: string) {
  const read = await tool("pg_restore", ["--exit-on-error", "-f", "-", file])
  if (!read.ok) throw new BackupError("Falha na leitura completa da cópia. Use outra cópia.")
}

export const copyRecord = () => readRecord(backupFolder, databaseName())
export const saveCopyRecord = (changes: Parameters<typeof record>[2]) => record(backupFolder, databaseName(), changes)

const problems: Record<CopyProblem, string> = {
  space: "Falta espaço no disco para salvar a cópia. Libere espaço neste computador e tente de novo. As cópias anteriores continuam guardadas.",
  tools: "As ferramentas do PostgreSQL não foram encontradas. A cópia não foi salva.",
  failed: "Não foi possível salvar a cópia. As anteriores continuam guardadas. Tente de novo e confira o espaço no disco.",
}
/** A copy must not take the last of the disk: PostgreSQL stops without room, and the restaurant with it. */
const spare = 500_000_000
const noRoom = (error: unknown) => (error as NodeJS.ErrnoException)?.code === "ENOSPC" || /no space left|espa.o insuficiente|not enough space/i.test(error instanceof Error ? error.message : "")
const freeSpace = () => statfs(backupFolder).then(({ bavail, bsize }) => bavail * bsize, () => Infinity)

/** Saves a copy and notes how it went, so that a failure is still known after a restart. */
export async function createBackup(label = "", free = freeSpace) {
  let problem: CopyProblem | null = null
  try {
    mkdirSync(backupFolder, { recursive: true })
    const before = listBackups().find(copy => copy.kind !== "imported")?.size ?? 0
    // Primos cannot open before the copy of an update, so that one only needs to fit.
    if (await free() < (label.startsWith("before-") ? before + 50_000_000 : before * 2 + spare)) { problem = "space"; throw new BackupError(problems.space) }
    return await writeBackup(label)
  } catch (error) {
    problem ??= error instanceof BackupError && /não encontrado/.test(error.message) ? "tools" : noRoom(error) ? "space" : "failed"
    console.error("Copy not saved:", error instanceof Error ? error.message : error)
    throw new BackupError(problems[problem], { cause: error })
  } finally {
    const attempt = attemptNow(problem)
    saveCopyRecord({ last: attempt, ...(label === labels.auto ? { daily: attempt } : label === labels.hourly ? { hourly: attempt } : {}) })
  }
}

async function writeBackup(label: string) {
  const name = `${databaseName()}-${stampOf(new Date())}${label ? "-" + label : ""}.dump`
  // An interrupted copy keeps the .part name and is never offered for restoring.
  const file = join(backupFolder, name), part = file + ".part"
  try {
    const result = await tool("pg_dump", ["--format=custom", "--no-owner", "--file", part], { connect: true })
    if (!result.ok) throw new Error(result.errors)
    await verifyArchive(part)
    renameSync(part, file)
  } finally { rmSync(part, { force: true }) }
  return { name, file, size: statSync(file).size, kept: prune(label) }
}

// What Primos migrations create. Anything else, such as a function, did not come from a Primos copy.
const expected = /^\d+; \d+ \d+ (?:(?:TABLE DATA|TABLE|TYPE|SEQUENCE OWNED BY|SEQUENCE SET|SEQUENCE|DEFAULT|FK CONSTRAINT|CONSTRAINT|INDEX) public |(?:SCHEMA|COMMENT|ACL) - )/
const invalid = () => new BackupError("Este arquivo não é uma cópia completa do Primos.")

export type Inspection = BackupDetails & { demo: boolean; migrations: string[]; savedAt: Date | null }

/** Reads a copy without touching the database. Refuses files that are not a full Primos copy. */
export async function inspectBackup(file: string): Promise<Inspection> {
  let foreign = false
  let savedAt: Date | null = null
  const listed = await tool("pg_restore", ["--list", file], { line: text => {
    // Written in the local time of the computer that made the copy.
    const at = /^; +Archive created at (\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d):(\d\d)/.exec(text)?.slice(1).map(Number)
    if (at) savedAt = new Date(at[0], at[1] - 1, at[2], at[3], at[4], at[5])
    if (/^\d/.test(text) && !expected.test(text)) foreign = true
  } })
  if (!listed.ok || foreign) throw invalid()

  const details: Inspection = { orders: 0, customers: 0, logins: [], demo: false, migrations: [], savedAt }
  let table = "", columns: string[] = []
  let states = 0
  const names = ["_prisma_migrations", "ServiceState", "Order", "Customer", "Staff"]
  const read = await tool("pg_restore", ["--data-only", "-n", "public", ...names.flatMap(name => ["-t", name]), "-f", "-", file], { line: text => {
    if (!table) {
      const copy = /^COPY public\."?(\w+)"? \((.+)\) FROM stdin;$/.exec(text)
      if (copy) [table, columns] = [copy[1], copy[2].split(", ").map(name => name.replaceAll('"', ""))]
      return
    }
    if (text === "\\.") { table = ""; return }
    if (table === "Order") details.orders++
    else if (table === "Customer") details.customers++
    else {
      const values = text.split("\t")
      const value = (column: string) => values[columns.indexOf(column)]
      if (table === "ServiceState") { states++; details.demo = value("origin") === "demo" }
      if (table === "Staff" && value("enabled") === "t") details.logins.push(value("login"))
      if (table === "_prisma_migrations" && value("finished_at") !== "\\N" && value("rolled_back_at") === "\\N")
        details.migrations.push(value("migration_name"))
    }
  } })
  if (!read.ok || states !== 1 || !details.migrations.length) throw invalid()
  return details
}

/** The settings key that came inside an encrypted copy, kept beside it until it is restored. */
export const keyBeside = (file: string) => file.replace(/\.dump$/, ".key")

/**
 * Saves an uploaded copy beside the others after checking it. Its name carries the date the data was saved.
 * unlock decrypts the file in place when needed and returns the settings key it carried.
 */
export async function importBackup(body: Readable, unlock: (file: string) => Promise<Buffer | null>) {
  mkdirSync(backupFolder, { recursive: true })
  const part = join(backupFolder, "importada.part")
  let size = 0
  try {
    await pipeline(body, new Transform({ transform(chunk: Buffer, _encoding, next) {
      size += chunk.length
      next(size > uploadLimit ? new BackupError("Arquivo maior que 2 GB.") : null, chunk)
    } }), createWriteStream(part, { mode: 0o600 }))
    const key = await unlock(part)
    const { savedAt } = await inspectBackup(part)
    await verifyArchive(part)
    const name = `${databaseName()}-${stampOf(savedAt ?? new Date())}-${labels.imported}.dump`
    const file = join(backupFolder, name)
    if (key) writeFileSync(keyBeside(file), key, { mode: 0o600 })
    else rmSync(keyBeside(file), { force: true })
    renameSync(part, file)
    return name
  } catch (error) {
    if (noRoom(error)) throw new BackupError("Falta espaço no disco para importar a cópia. Libere espaço neste computador e tente de novo.")
    throw error
  } finally { rmSync(part, { force: true }) }
}
