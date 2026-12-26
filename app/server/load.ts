import type { Prisma } from "../generated/prisma/client.ts"
import { loadFilter, ticketMinutes, type KitchenLoad } from "../src/times.ts"
import type { Station } from "../src/domain.ts"
import { db } from "./db.ts"
import { paperKitchen } from "./stations.ts"
import { stationTimes } from "./times.ts"

const refreshMs = 5 * 60_000
// Minutes of work per open ticket: the median work time divided by how many tickets the station
// usually prepares at once, so an oven baking several pizzas is not counted one at a time.
let measured: { at: number; work: Map<Station, number> } | undefined
let measuring: Promise<Map<Station, number>> | undefined

/**
 * Work minutes per ticket (median Iniciar preparo → Pronto, divided by the usual number in preparation at once)
 * per station over the last 28 days, from the Tempos report.
 * Only stations without timing issues (`timingIssues`) are trusted; the others add nothing to a deadline.
 * Refreshed at most every five minutes; a failed refresh keeps the last figures.
 */
function workMinutes() {
  if (measured && Date.now() - measured.at < refreshMs) return Promise.resolve(measured.work)
  return measuring ??= measure().finally(() => { measuring = undefined })
}
/** Call it before a transaction that will ask for the load: inside, the report would wait for a second connection. */
export const readyLoad = async () => { await workMinutes() }
async function measure() {
  try {
    const work = new Map((await stationTimes(loadFilter)).flatMap(row => {
      const minutes = ticketMinutes(row)
      return minutes === null ? [] : [[row.station, minutes] as const]
    }))
    measured = { at: Date.now(), work }
  } catch {
    measured = { at: Date.now(), work: measured?.work ?? new Map() }
  }
  return measured.work
}

/**
 * Open work at each trusted station, in minutes: pending tickets count a full median work time,
 * tickets already in preparation half of one. Counts only active tickets of open, uncanceled orders.
 */
export async function kitchenLoad(tx: Prisma.TransactionClient = db): Promise<KitchenLoad> {
  const work = await workMinutes()
  // On paper nobody says what is finished, so open orders say nothing about the queue.
  if (!work.size || await paperKitchen(tx)) return {}
  const open = await tx.stationTask.groupBy({
    by: ["station", "status"], _count: { _all: true },
    where: { active: true, status: { in: ["pending", "preparing"] }, station: { in: [...work.keys()] },
      order: { canceledAt: null, heldUntil: null, status: { in: ["new", "preparing"] } } },
  })
  const load: KitchenLoad = {}
  for (const row of open) {
    const minutes = work.get(row.station)!
    load[row.station] = (load[row.station] ?? 0) + row._count._all * minutes * (row.status === "preparing" ? 0.5 : 1)
  }
  return load
}
