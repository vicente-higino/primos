import type { Prisma } from "../generated/prisma/client.ts"
import { doubtfulBursts, minimumSample, type KitchenLoad } from "../src/times.ts"
import type { Station } from "../src/domain.ts"
import { db } from "./db.ts"
import { timesReport } from "./times.ts"

const refreshMs = 5 * 60_000
// Minutes of work per open ticket: the median work time divided by how many tickets the station
// usually prepares at once, so an oven baking several pizzas is not counted one at a time.
let measured: { at: number; work: Map<Station, number> } | undefined

/**
 * Work minutes per ticket (median Iniciar preparo → Pronto, divided by the usual number in preparation at once)
 * per station over the last 28 days, from the Tempos report.
 * Only stations with a full sample whose Pronto taps are mostly not marked in bursts are trusted.
 * Refreshed at most every five minutes; a failed refresh keeps the last figures.
 */
async function workMinutes() {
  if (measured && Date.now() - measured.at < refreshMs) return measured.work
  try {
    const { stations } = await timesReport({ days: 28, part: "all", week: "all" })
    const work = new Map(stations.filter(row => row.worked >= minimumSample && row.bursts < doubtfulBursts && row.work > 0)
      .map(row => [row.station, row.work / row.parallel]))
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
  if (!work.size) return {}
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
