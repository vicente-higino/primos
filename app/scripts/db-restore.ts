// Restores a copy from data/backups into a database that is missing or has no tables.
// Usage: npm run db:restore -- <file> [database]   (database defaults to the one in DATABASE_URL)
import "dotenv/config"
import { spawnSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import pg from "pg"

const fail = (message: string): never => { console.error(message); process.exit(1) }
const appDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const [fileArgument, target] = process.argv.slice(2)
const raw = process.env.DATABASE_URL ?? ""
if (!raw) fail("Defina DATABASE_URL em app/.env.")
if (!fileArgument) fail("Informe o arquivo: npm run db:restore -- data/backups/<arquivo>.dump [base]")
const file = resolve(appDirectory, fileArgument)
if (!existsSync(file)) fail("Arquivo não encontrado: " + file)

const url = new URL(raw)
const database = target ?? decodeURIComponent(url.pathname.slice(1))
if (!/^\w+$/.test(database)) fail("Use um nome de base com letras, números e _.")
const owner = decodeURIComponent(url.username)
const adminFile = join(appDirectory, "data", "pg-admin.local")
if (!existsSync(adminFile)) fail("Senha de administrador não encontrada em data/pg-admin.local.")
const connection = { host: url.hostname, port: Number(url.port || 5432) }

const admin = new pg.Client({ ...connection, user: "postgres", password: readFileSync(adminFile, "utf8").trim(), database: "postgres" })
await admin.connect()
try {
  const exists = (await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [database])).rowCount
  if (exists) {
    const check = new pg.Client({ ...connection, user: owner, password: decodeURIComponent(url.password), database })
    await check.connect()
    const tables = (await check.query("SELECT count(*)::int AS n FROM pg_tables WHERE schemaname = 'public'")).rows[0].n
    await check.end()
    // Never overwrite: restoring is only for a deleted database or a new, empty one.
    if (tables) fail(`A base ${database} já tem tabelas. Nada foi alterado. Apague-a antes ou restaure em outra base: npm run db:restore -- <arquivo> ${database}_copia`)
  } else {
    await admin.query(`CREATE DATABASE "${database}" OWNER "${owner.replace(/"/g, "")}"`)
    console.log(`Base ${database} criada.`)
  }
} finally {
  await admin.end()
}

const result = spawnSync("pg_restore", ["--no-owner", "--exit-on-error",
  "-h", url.hostname, "-p", url.port || "5432", "-U", owner, "-d", database, file], {
  env: { ...process.env, PGPASSWORD: decodeURIComponent(url.password) }, encoding: "utf8",
})
if (result.status !== 0) {
  console.error(result.error ? "pg_restore não encontrado. Instale as ferramentas do PostgreSQL." : result.stderr.trim())
  process.exit(1)
}
console.log(`Cópia restaurada em ${database}.${target ? " Aponte DATABASE_URL para essa base para usá-la." : ""} Rode npm run db:deploy se houver migrações mais novas.`)
