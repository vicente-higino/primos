import type { ServerResponse } from "node:http"
import { stopReplies } from "./messaging/replies.ts"
import { stopPrinting } from "./printing/worker.ts"
import { stopMarketplace } from "./ifood/worker.ts"
import { db } from "./db.ts"
import { savePresence } from "./presence.ts"

const screens = new Map<ServerResponse, { deviceId: string; session?: string }>()
let closing = false

function write(response: ServerResponse, message: string) {
  // A slow screen can reconnect for a snapshot instead of buffering stale events.
  if (!response.write(message)) response.destroy()
}

export function subscribe(response: ServerResponse, deviceId: string, session?: string) {
  if (closing || response.destroyed) return response.destroy()
  response.writeHead(200, {
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-store, no-transform",
    "x-accel-buffering": "no",
  })
  screens.set(response, { deviceId, session })
  response.once("close", () => screens.delete(response))
  write(response, "data: connected\n\n")
}

/** Devices holding a stream now. It can outlive a screen that lost power, so pair it with server/presence.ts. */
export const openScreens = () => new Set([...screens.values()].map(screen => screen.deviceId))

/** The online store follows its customers' orders through this. */
export const changes = new EventTarget()

export function ordersChanged() {
  changes.dispatchEvent(new Event("changed"))
  for (const response of screens.keys()) write(response, "data: changed\n\n")
}

async function heartbeat() {
  const current = [...screens]
  if (!current.length) return
  try {
    const devices = await db.device.findMany({
      where: { id: { in: [...new Set(current.map(([, screen]) => screen.deviceId))] } },
      select: { id: true },
    })
    const active = new Set(devices.map(device => device.id))
    const hashes = current.flatMap(([, screen]) => screen.session ? [screen.session] : [])
    const sessions = await db.staffSession.findMany({
      where: { hash: { in: hashes }, expiresAt: { gt: new Date() }, staff: { enabled: true } },
      select: { hash: true },
    })
    const valid = new Set(sessions.map(row => row.hash))
    for (const [response, { deviceId, session }] of current) {
      if (!screens.has(response) || response.writableEnded) continue
      if (active.has(deviceId) && (!session || valid.has(session))) write(response, ": heartbeat\n\n")
      else response.end()
    }
  } catch {
    for (const [response] of current) response.destroy()
  }
}

const timer = setInterval(() => void heartbeat(), 15_000)
timer.unref()

export function closeStreams() {
  stopReplies()
  stopPrinting()
  stopMarketplace()
  closing = true
  clearInterval(timer)
  void savePresence().catch(() => {})
  for (const response of screens.keys()) response.end()
  screens.clear()
}
