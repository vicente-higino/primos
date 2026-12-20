// Saves a copy of the configured database to data/backups. Usage: npm run db:backup [-- label]
import "dotenv/config"
import { spawnSync } from "node:child_process"
import { mkdirSync, readdirSync, rmSync, statSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const fail = (message: string): never => { console.error(message); process.exit(1) }
const keep = 30
const appDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const backups = join(appDirectory, "data", "backups")

const raw = process.env.DATABASE_URL ?? ""
if (!raw) fail("Defina DATABASE_URL em app/.env.")
const url = new URL(raw)
const database = decodeURIComponent(url.pathname.slice(1))
const label = (process.argv[2] ?? "").replace(/[^\w-]/g, "")
const stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15)
mkdirSync(backups, { recursive: true })
const file = join(backups, `${database}-${stamp}${label ? "-" + label : ""}.dump`)

const result = spawnSync("pg_dump", ["--format=custom", "--no-owner", "--file", file,
  "-h", url.hostname, "-p", url.port || "5432", "-U", decodeURIComponent(url.username), "-d", database], {
  env: { ...process.env, PGPASSWORD: decodeURIComponent(url.password) }, encoding: "utf8",
})
if (result.status !== 0) {
  rmSync(file, { force: true })
  // A database that does not exist yet has nothing to save, so a deploy can still create it.
  if (label === "before-deploy" && /does not exist/.test(result.stderr)) {
    console.log(`A base ${database} ainda não existe. Nada para salvar.`)
    process.exit(0)
  }
  console.error(result.error ? "pg_dump não encontrado. Instale as ferramentas do PostgreSQL." : result.stderr.trim())
  process.exit(1)
}

// Keep the newest copies of this database.
// Only copies this script named; hand-made files in the folder are never deleted.
const own = new RegExp(`^${database}-\\d{8}-\\d{6}(-[\\w-]+)?\\.dump$`)
const copies = readdirSync(backups).filter(name => own.test(name)).sort().reverse()
for (const old of copies.slice(keep)) rmSync(join(backups, old))
console.log(`Cópia salva: ${file} (${Math.ceil(statSync(file).size / 1024)} KB). Mantidas as ${Math.min(copies.length, keep)} mais recentes.`)
