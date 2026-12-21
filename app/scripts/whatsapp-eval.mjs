// The local helper owns the cluster. Create a new, random test database for this run only.
import "dotenv/config"
import { execFileSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"

const url = new URL(process.env.DATABASE_URL)
if (url.hostname !== "127.0.0.1" || url.port !== "55432" || url.username !== "primos" || url.search)
  throw new Error("Use a configuração local criada por npm run db:start.")
const database = "verify_wa_eval_" + randomUUID().replaceAll("-", "")
const connection = ["-h", "127.0.0.1", "-p", "55432", "-U", "postgres"]
const admin = { ...process.env, PGPASSWORD: readFileSync("data/pg-admin.local", "utf8").trim() }
url.pathname = "/" + database
const env = { ...process.env, DATABASE_URL: url.href, PRIMOS_TEST: "1" }
execFileSync("createdb", [...connection, "-O", "primos", database], { env: admin })
try {
  execFileSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"],
    { env, stdio: ["ignore", "ignore", "inherit"] })
  execFileSync(process.execPath, ["--test", "tests/whatsapp-eval.integration.ts"], { env, stdio: "inherit" })
  console.log("Relatório local · node_modules/.tmp/whatsapp-evaluation.json")
} finally {
  execFileSync("dropdb", [...connection, database], { env: admin })
}
