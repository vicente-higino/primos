// Independent loopback sandbox for installations whose usual database holds imported orders.
import "dotenv/config"
import { readFileSync } from "node:fs"
import { execFileSync } from "node:child_process"
import pg from "pg"

const url = new URL(process.env.DATABASE_URL)
if (url.hostname !== "127.0.0.1" || url.port !== "55432" || url.username !== "primos" || url.search)
  throw new Error("Use a configuração local criada por npm run db:start.")
const database = "verify_whatsapp_demo"
url.pathname = "/" + database
Object.assign(process.env, {
  DATABASE_URL: url.href, PRIMOS_TEST: "1",
  API_HOST: "127.0.0.1", API_PORT: "35832", API_TLS_CERT_PATH: "", API_TLS_KEY_PATH: "",
})
const probe = new pg.Client({ connectionString: url.href })
try {
  await probe.connect()
  const tables = await probe.query("SELECT to_regclass('public.\"ServiceState\"') AS state")
  if (tables.rows[0].state) {
    const state = await probe.query('SELECT origin FROM "ServiceState" WHERE id = 1')
    if (state.rows[0]?.origin !== "demo") throw new Error("A base existente não é de demonstração.")
  }
} catch (error) {
  if (error.code !== "3D000") throw error
  execFileSync("createdb", ["-h", "127.0.0.1", "-p", "55432", "-U", "postgres", "-O", "primos", database],
    { env: { ...process.env, PGPASSWORD: readFileSync("data/pg-admin.local", "utf8").trim() } })
} finally {
  await probe.end()
}
execFileSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"], { stdio: "inherit" })
const { db } = await import("../server/db.ts")
const state = await db.serviceState.findUnique({ where: { id: 1 } })
if (!state) {
  const { restoreDemoOrders } = await import("../server/orders.ts")
  await restoreDemoOrders()
} else if (state.origin !== "demo") throw new Error("Base protegida.")
// The first person to open the page creates the manager account there.
const reset = process.argv.indexOf("--reset-password")
if (reset > 0) {
  const { manage } = await import("../server/manager.ts")
  const next = process.argv[reset + 1]
  const login = next && !next.startsWith("-") ? next : "simulacao"
  const { secret } = await manage({ action: "reset", login }, "terminal")
  console.log("Nova senha de " + login + " (exibida uma vez):", secret)
}
console.log("Demonstração local · use apenas dados fictícios. Abra http://127.0.0.1:35832/#/whatsapp ou http://127.0.0.1:35832/#/ifood")
const testReply = process.argv.includes("--test-reply")
const aiOrder = process.argv.includes("--ai-order")
const resumeHandoff = process.argv.includes("--resume-handoff")
if (resumeHandoff && (!aiOrder || process.argv.includes("--pin-ai"))) throw new Error("Use --resume-handoff apenas com --relay --ai-order.")
if (process.argv.includes("--pin-ai")) {
  const { startReceiver } = await import("../server/messaging/receiver.ts")
  await startReceiver(false, false, true)
  await db.$disconnect()
  process.exit(0)
}
if (aiOrder && (!process.argv.includes("--relay") || testReply)) throw new Error("Use --ai-order somente com --relay.")
if (testReply && !process.argv.includes("--relay")) throw new Error("A resposta de teste exige --relay.")
if (process.argv.includes("--relay")) {
  const { startReceiver } = await import("../server/messaging/receiver.ts")
  const { PilotBlocked } = await import("../server/messaging/ai/pilot.ts")
  try { await startReceiver(testReply, aiOrder, false, resumeHandoff) } catch (error) {
    console.error(error instanceof PilotBlocked ? error.message : "Confira a configuração do relay e as chaves. A demonstração não foi iniciada.")
    await db.$disconnect()
    process.exit(1)
  }
}
await import("../server/index.ts")
