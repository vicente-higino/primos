import type { IncomingMessage } from "node:http"
import { StoreError } from "./state.ts"

type Bucket = { left: number; at: number }
const buckets = new Map<string, Bucket>()
let total: Bucket = { left: 6_000, at: Date.now() }
const refill = (b: Bucket, perMinute: number, now: number) => { b.left = Math.min(perMinute, b.left + (now - b.at) * perMinute / 60_000); b.at = now; if (b.left < 1) return false; b.left--; return true }
/** So many a minute for each visitor and purpose, and a ceiling for everyone together, so the counter keeps its share of the computer. */
export function allow(visitor: string, name: string, perMinute: number, now = Date.now()) {
  if (process.env.PRIMOS_STORE_UNLIMITED === "1" && process.env.PRIMOS_TEST === "1") return true
  if (name === "all" && !refill(total, 6_000, now)) return false
  const id = name + "|" + visitor
  let bucket = buckets.get(id)
  if (!bucket) {
    if (buckets.size > 20_000) for (const [key, b] of buckets) if (now - b.at > 60_000) buckets.delete(key)
    // Full of active visitors: the ones already here keep working.
    if (buckets.size > 40_000) return false
    buckets.set(id, bucket = { left: perMinute, at: now })
  }
  return refill(bucket, perMinute, now)
}
let running = 0
const waiting: (() => void)[] = []
const together = 4
/** Few public transactions at a time. The rest wait here, not on the connections the counter and the kitchen need. */
export async function turn<T>(work: () => Promise<T>): Promise<T> {
  if (running >= together) {
    if (waiting.length >= 300) throw new StoreError("A loja está muito movimentada. Tente em instantes.", "slow")
    await new Promise<void>(go => waiting.push(go))
  } else running++
  try { return await work() } finally { const next = waiting.shift(); if (next) next(); else running-- }
}
export const resetLimits = () => { buckets.clear(); total = { left: 6_000, at: Date.now() } }
/** Only separates visitors for the limits. Behind the tunnel every connection comes from this computer, so Cloudflare's header tells them apart. */
export const visitorOf = (request: IncomingMessage, site: { secure: boolean }) => {
  const forwarded = request.headers["cf-connecting-ip"]
  return site.secure && typeof forwarded === "string" ? forwarded.slice(0, 45) : request.socket.remoteAddress ?? "unknown"
}
