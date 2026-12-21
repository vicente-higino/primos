import { createReadStream, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { join } from "node:path"
import pg from "pg"
import { BackupError, backupFolder, tool, type Inspection } from "./backups.ts"
import { appDirectory } from "./paths.ts"

/*
 * Reads some tables of a copy without touching the data in use. The tables are built empty in PostgreSQL's temporary
 * schema by this version's own migrations, the copy's rows go in as plain values and the newer migrations then update
 * them. No SQL from the copy runs, and the schema disappears with the connection, even after a crash.
 */
const tables = ["MenuRevision", "Station", "Customer", "DeliveryPlan"] as const
// Only the current one matters, and a long history is large.
const newestOnly = new Set<string>(["MenuRevision", "DeliveryPlan"])

export type CopyData = {
  menu: unknown
  stations: { id: string; name: string }[]
  customers: { name: string; phone: string; addresses: unknown }[]
  plan: { feeCents: number; minutes: number; areas: unknown } | null
}
type Rows = { columns: string[]; rows: (string | null)[][] }

const migrationsFolder = join(appDirectory, "prisma", "migrations")
export const includedMigrations = () => readdirSync(migrationsFolder, { withFileTypes: true })
  .filter(entry => entry.isDirectory()).map(entry => entry.name).sort()

const escapes: Record<string, string> = { b: "\b", f: "\f", n: "\n", r: "\r", t: "\t", v: "\v" }
const field = (text: string) => text === "\\N" ? null : text.replace(/\\(.)/g, (_, letter: string) => escapes[letter] ?? letter)

/** Lines end only at \n. readline would also split at separators that names and addresses may contain. */
async function* linesOf(file: string) {
  let rest = ""
  for await (const chunk of createReadStream(file, "utf8")) {
    const lines = (rest + chunk).split("\n")
    rest = lines.pop()!
    for (const line of lines) yield line.endsWith("\r") ? line.slice(0, -1) : line
  }
}

async function rowsOf(file: string) {
  const found = new Map<string, Rows>()
  const folder = mkdtempSync(join(backupFolder, "leitura-"))
  try {
    const data = join(folder, "data.sql")
    const read = await tool("pg_restore", ["--data-only", "-n", "public", ...tables.flatMap(name => ["-t", name]), "-f", data, file])
    if (!read.ok) throw new Error(read.errors)
    let table: Rows | undefined, newest = false
    for await (const line of linesOf(data)) {
      if (!table) {
        const copy = /^COPY public\."(\w+)" \((.+)\) FROM stdin;$/.exec(line)
        if (!copy || !tables.some(name => name === copy[1])) continue
        const columns = copy[2].split(", ").map(name => name.replaceAll('"', ""))
        if (!columns.every(name => /^\w+$/.test(name))) throw new Error("Unexpected columns")
        found.set(copy[1], table = { columns, rows: [] })
        newest = newestOnly.has(copy[1])
      } else if (line === "\\.") table = undefined
      else {
        const row = line.split("\t").map(field)
        const version = table.columns.indexOf("version")
        if (!newest || !table.rows.length) table.rows.push(row)
        else if (Number(row[version]) > Number(table.rows[0][version])) table.rows[0] = row
      }
    }
    if (table) throw new Error("Unfinished table")
    return found
  } finally { rmSync(folder, { recursive: true, force: true }) }
}

async function insert(client: pg.Client, name: string, { columns, rows }: Rows) {
  // Newer migrations seed some tables; the copy's rows replace those.
  await client.query(`TRUNCATE pg_temp."${name}" CASCADE`)
  const size = Math.floor(20_000 / columns.length)
  for (let start = 0; start < rows.length; start += size) {
    const batch = rows.slice(start, start + size)
    if (batch.some(row => row.length !== columns.length)) throw new Error("Unexpected row")
    const places = batch.map((_, r) => `(${columns.map((_, c) => "$" + (r * columns.length + c + 1)).join(",")})`)
    await client.query(`INSERT INTO pg_temp."${name}" (${columns.map(c => `"${c}"`).join(",")}) VALUES ${places.join(",")}`, batch.flat())
  }
}

export async function readCopy(file: string, copy: Inspection): Promise<CopyData> {
  // A connection of its own: its temporary schema must never be seen through the shared pool.
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL, options: "-c timezone=UTC -c client_min_messages=warning" })
  client.on("error", () => {})
  try {
    const found = await rowsOf(file)
    await client.connect()
    // Names without a schema resolve only here, so a migration cannot reach the tables in use.
    await client.query("SET search_path TO pg_temp")
    const migrate = async (names: string[]) => {
      for (const name of names) {
        const sql = readFileSync(join(migrationsFolder, name, "migration.sql"), "utf8")
        if (/\bpublic"?\s*\./i.test(sql)) throw new Error(name + " names the public schema")
        await client.query(sql)
      }
    }
    const included = includedMigrations()
    await migrate(included.filter(name => copy.migrations.includes(name)))
    for (const [name, rows] of found) await insert(client, name, rows)
    await migrate(included.filter(name => !copy.migrations.includes(name)))
    const select = async (sql: string) => (await client.query(sql)).rows
    const [menu] = await select('SELECT items FROM pg_temp."MenuRevision"')
    const [plan] = await select('SELECT "feeCents", minutes, areas FROM pg_temp."DeliveryPlan"')
    return { menu: menu?.items ?? [], plan: plan ?? null,
      stations: await select('SELECT id, name FROM pg_temp."Station"'),
      customers: await select('SELECT name, phone, addresses FROM pg_temp."Customer" ORDER BY id') }
  } catch (error) {
    if (error instanceof BackupError) throw error
    console.error("Copy not readable:", error instanceof Error ? error.message : error)
    throw new BackupError("Não foi possível ler esta cópia. Nada foi alterado.")
  } finally { await client.end().catch(() => {}) }
}
