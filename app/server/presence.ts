import { db } from "./db.ts"
import { agentsSeen } from "./printing/agents.ts"

/*
 * When each screen last communicated. Kept in memory and saved in batches, so an idle restaurant writes one
 * statement every ten minutes and a restart loses at most that much.
 */
const every = 10 * 60_000
const seen = new Map<string, number>()
let savedAt = 0

/** Call only with a verified device. */
export const touch = (deviceId: string) => { seen.set(deviceId, Date.now()) }

/** The newer of what this process saw and what was saved before it started. */
export const lastSeen = (deviceId: string, saved: Date | null) => Math.max(seen.get(deviceId) ?? 0, saved?.getTime() ?? 0) || null

export async function savePresence() {
  const started = Date.now()
  const fresh = [...seen].filter(([, at]) => at >= savedAt)
  const agents = [...agentsSeen()].filter(([, at]) => at >= savedAt)
  // Updates only: a revoked device is never recreated.
  if (fresh.length) await db.$executeRaw`
    UPDATE "Device" d SET "lastSeenAt" = to_timestamp(v.at / 1000)
    FROM unnest(${fresh.map(([id]) => id)}::text[], ${fresh.map(([, at]) => String(at))}::float8[]) AS v(id, at) WHERE d.id = v.id`
  if (agents.length) await db.$executeRaw`
    UPDATE "PrintAgent" a SET "lastSeenAt" = to_timestamp(v.at / 1000)
    FROM unnest(${agents.map(([id]) => String(id))}::int[], ${agents.map(([, at]) => String(at))}::float8[]) AS v(id, at) WHERE a.id = v.id`
  for (const [id, at] of seen) if (at < savedAt) seen.delete(id)
  savedAt = started
}

setInterval(() => void savePresence().catch(() => { /* Tried again with the next batch. */ }), every).unref()
