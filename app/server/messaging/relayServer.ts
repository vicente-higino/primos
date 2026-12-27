import { serve } from "@hono/node-server"
import { z } from "zod"
import { db } from "../db.ts"
import { configuration, verifiedEvent } from "../http/actionConnect.ts"
import { parse } from "../http/context.ts"
import { createRelay, expirePackets, retryStalled } from "../http/relay.ts"
import { phonesOf } from "./live/config.ts"
import { liveEvent, type LiveKeys } from "./live/events.ts"

// Production, with --live: its own database, names and secrets, so the personal test can neither read nor replace it.
function liveKeys(): LiveKeys {
  const id = z.string().regex(/^[\w:-]{1,128}$/), hex = z.string().regex(/^[\da-f]{64}$/)
  const env = parse(z.object({ LIVE_PROFILE: id, LIVE_ACCOUNT: id, LIVE_WEBHOOK_SECRET: z.string().min(16).max(512), LIVE_RELAY_KEY: hex, LIVE_RELAY_TOKEN: hex,
    LIVE_PHONES: z.string().regex(/^(todos|\+[1-9]\d{7,14}(\s*,\s*\+[1-9]\d{7,14}){0,19})$/) })
    .refine(v => new Set([v.LIVE_WEBHOOK_SECRET, v.LIVE_RELAY_KEY, v.LIVE_RELAY_TOKEN]).size === 3), process.env)
  return { profile: env.LIVE_PROFILE, account: env.LIVE_ACCOUNT, phones: phonesOf(env.LIVE_PHONES),
    ACTION_WEBHOOK_SECRET: env.LIVE_WEBHOOK_SECRET, WA_RELAY_KEY: env.LIVE_RELAY_KEY, WA_RELAY_TOKEN: env.LIVE_RELAY_TOKEN }
}

async function run() {
  const live = process.argv.includes("--live")
  const app = live ? createRelay(liveKeys(), liveEvent) : createRelay(configuration(process.env), verifiedEvent)
  const [database] = await db.$queryRaw<{ name: string }[]>`SELECT current_database() AS name`
  if (database.name !== (live ? "whatsapp_relay" : "verify_whatsapp_relay") || await db.serviceState.count()) throw new Error()
  await expirePackets()
  if (process.argv.includes("--retry-stalled")) {
    console.log("Eventos liberados para nova tentativa:", (await retryStalled()).count)
    await db.$disconnect()
    return
  }
  // For the proxy and the monitor. Says only whether it can store an event.
  if (live) app.get("/health", async c => { await db.$queryRaw`SELECT 1`; return c.body(null, 204) })
  // Inside its own container network, only the proxy reaches it.
  const hostname = live && process.env.LIVE_CONTAINER === "1" ? "0.0.0.0" : "127.0.0.1"
  const server = serve({ fetch: app.fetch, hostname, port: 35833 }, () =>
    console.log((live ? "Relay" : "Relay de teste") + " em " + hostname + ":35833. Exponha somente pelo proxy HTTPS."))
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
  console.error("Relay indisponível. Confira a configuração e a base exclusiva.")
  await db.$disconnect()
  process.exitCode = 1
})
