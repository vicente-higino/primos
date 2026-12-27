import { serve } from "@hono/node-server"
import { db } from "../db.ts"
import { configuration } from "../http/actionConnect.ts"
import { createRelay, expirePackets, retryStalled } from "../http/relay.ts"

async function run() {
  const config = configuration(process.env)
  const [database] = await db.$queryRaw<{ name: string }[]>`SELECT current_database() AS name`
  if (database.name !== "verify_whatsapp_relay" || await db.serviceState.count()) throw new Error()
  await expirePackets()
  if (process.argv.includes("--retry-stalled")) {
    console.log("Eventos liberados para nova tentativa:", (await retryStalled()).count)
    await db.$disconnect()
    return
  }
  const app = createRelay(config)
  const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 35833 }, () =>
    console.log("Relay de teste em 127.0.0.1:35833. Exponha somente pelo proxy HTTPS."))
  const timer = setInterval(() => {
    void expirePackets().catch(() => console.error("Falha na limpeza do relay."))
  }, 60_000)
  function stop() {
    clearInterval(timer)
    server.close(() => void db.$disconnect())
  }
  process.once("SIGINT", stop)
  process.once("SIGTERM", stop)
}

run().catch(async () => {
  console.error("Relay indisponível. Confira a configuração e a base exclusiva de teste.")
  await db.$disconnect()
  process.exitCode = 1
})
