import { timingSafeEqual } from "node:crypto"
import { Hono } from "hono"
import { db } from "../db.ts"
import { seal } from "../messaging/packets.ts"
import { acknowledgment, type RelaySettings } from "./actionConnect.ts"
import { decodeJson, forbidden, InputError, parse, readBounded } from "./context.ts"

const maxPulls = 20
const cutoff = () => new Date(Date.now() - 72 * 60 * 60 * 1000)

export function retryStalled() {
  return db.relayPacket.updateMany({ where: { attempts: { gte: maxPulls }, createdAt: { gte: cutoff() } },
    data: { attempts: 0 } })
}

export async function expirePackets() {
  const expired = await db.relayPacket.deleteMany({ where: { createdAt: { lt: cutoff() } } })
  if (expired.count) console.warn("Eventos expirados sem confirmação:", expired.count)
}

// Deliberately separate Hono app. No restaurant routes, static files, sessions or device registration.
// `verify` decides what is stored. Production has its own, stricter one in messaging/live/events.ts.
export function createRelay<T extends Pick<RelaySettings, "WA_RELAY_KEY" | "WA_RELAY_TOKEN">>(config: T, verify: (config: T, body: Buffer, signature: string) => { key: string } | null) {
  const app = new Hono()
  app.onError((error, c) => c.body(null, error instanceof InputError ? error.status : 503))
  app.post("/action-connect", async c => {
    const signature = c.req.header("X-Action-Signature") ?? ""
    if (!/^[a-f0-9]{64}$/i.test(signature)) forbidden()
    const body = await readBounded(c.req.raw.body, 65536)
    const event = verify(config, body, signature)
    if (event) {
      // Leave headroom for the proxy inside the provider's five-second deadline.
      // A late commit is safe because redelivery uses the same unique key.
      let timer: NodeJS.Timeout | undefined
      try {
        await Promise.race([
          db.relayPacket.createMany({ data: [{ key: event.key, payload: seal(config, event.key, body, signature) }],
            skipDuplicates: true }),
          new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("Timeout")), 3500) }),
        ])
      } finally { clearTimeout(timer) }
    }
    return c.body(null, 204)
  })
  app.use("/queue/*", async (c, next) => {
    c.header("Cache-Control", "no-store")
    const token = Buffer.from(c.req.header("Authorization") ?? "")
    const expected = Buffer.from("Bearer " + config.WA_RELAY_TOKEN)
    if (token.length !== expected.length || !timingSafeEqual(token, expected)) forbidden()
    await next()
  })
  app.post("/queue/next", async c => {
    const row = await db.relayPacket.findFirst({
      where: { attempts: { lt: maxPulls }, createdAt: { gte: cutoff() } }, orderBy: { sequence: "asc" },
    })
    if (!row) return c.body(null, 204)
    await db.relayPacket.updateMany({ where: { receipt: row.receipt }, data: { attempts: { increment: 1 } } })
    return c.json({ receipt: row.receipt, key: row.key, payload: Buffer.from(row.payload).toString("base64") })
  })
  app.post("/queue/ack", async c => {
    const where = parse(acknowledgment, decodeJson(await readBounded(c.req.raw.body, 512)))
    await db.relayPacket.deleteMany({ where })
    return c.body(null, 204)
  })
  app.post("/queue/status", async c => {
    const pending = await db.relayPacket.count()
    const stalled = await db.relayPacket.count({ where: { attempts: { gte: maxPulls } } })
    const retried = await db.relayPacket.count({ where: { attempts: { gt: 1 } } })
    return c.json({ pending, stalled, retried })
  })
  return app
}
