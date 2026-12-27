import { createServer, type Server } from "node:http"
import type { AddressInfo } from "node:net"
import { getRequestListener } from "@hono/node-server"
import { Hono } from "hono"
import { db } from "../../db.ts"
import { InputError, readBounded } from "../../http/context.ts"
import { ordersChanged } from "../../live.ts"
import type { LiveConfig } from "./config.ts"
import { liveEvent } from "./events.ts"
import { record } from "./inbox.ts"

/*
 * Where Action Connect delivers its notices (owner request, 2026-12-27): a listener of its own, behind a Cloudflare tunnel
 * of its own, with a single route. It shares nothing with the staff's listeners except the database. No screen, session or
 * other API exists here, so a mistake in the tunnel opens nothing.
 */

/** The provider gives up after five seconds, and Cloudflare is on the way. */
const patience = 3_500
/**
 * Answers 204 only when the event is saved. Anything else but a refusal makes the provider deliver it again, for about 51
 * hours, and a repeat changes nothing.
 */
export function createWebhook(read: () => Promise<LiveConfig | null>, now: () => number = Date.now) {
  const app = new Hono()
  app.onError((error, c) => c.body(null, error instanceof InputError ? error.status : 503))
  app.notFound(c => c.body(null, 404))
  app.post("/action-connect", async c => {
    const config = await read()
    // Off, or the data is being replaced. The provider keeps it.
    if (!config) return c.body(null, 503)
    const signature = c.req.header("X-Action-Signature") ?? "", event = liveEvent(config, await readBounded(c.req.raw.body, 65_536), signature, now())
    let timer: NodeJS.Timeout | undefined
    try {
      // A save that ends after this is still good: the repeat finds it done.
      const saved = event ? record(config, event, now()) : Promise.resolve(false)
      const added = await Promise.race([saved, new Promise<never>((_, late) => { timer = setTimeout(() => late(new Error("late")), patience) })])
      if (added) ordersChanged()
    } finally { clearTimeout(timer) }
    // Only a signed notice gets this far, the provider's own test included.
    void db.waState.update({ where: { id: 1 }, data: { heardAt: new Date(now()) } }).catch(() => {})
    return c.body(null, 204)
  })
  return app
}

let door: Server | undefined
/** Listens only on this computer, for the tunnel program, and answers only to the address the owner chose. */
export async function openWebhook(host: string, read: () => Promise<LiveConfig | null>) {
  if (door) closeWebhook()
  const listener = getRequestListener(createWebhook(read).fetch, { overrideGlobalObjects: false })
  const server = createServer({ requestTimeout: 10_000, headersTimeout: 5_000, maxHeaderSize: 16_384 }, (request, response) => {
    if ((request.headers.host ?? "").toLowerCase() !== host) return void response.writeHead(421).end()
    // A signature proves who wrote it, not that nobody read it on the way.
    if (request.headers["x-forwarded-proto"] === "http") return void response.writeHead(403).end()
    void listener(request, response)
  })
  server.maxConnections = 200
  await new Promise<void>((ready, fail) => server.once("error", fail).listen(0, "127.0.0.1", ready))
  server.on("error", error => console.error("WhatsApp:", error.name))
  door = server
  return webhookPort()!
}
export const webhookPort = () => door ? (door.address() as AddressInfo).port : undefined
export function closeWebhook() {
  door?.close()
  door?.closeAllConnections()
  door = undefined
}
