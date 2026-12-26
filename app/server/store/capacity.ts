import { Prisma } from "../../generated/prisma/client.ts"
import type { OrderKind, StoreConfig } from "../../src/store/config.ts"
import type { db } from "../db.ts"
import type { Tx } from "./state.ts"

/** Requests of the store waiting and orders in progress. Refused, expired and canceled ones give their place back. */
const live = Prisma.sql`NOT o.totem AND (o.state = 'submitted' OR (o.state = 'paying' AND o."payBy" > now()) OR (o.state = 'accepted' AND l."canceledAt" IS NULL))`
type Counts = { active: number; delivery: number; pickup: number; recent: number }

/** Whether each kind of order has reached a limit for now. Booked orders count only in their own window, and one that waits for its Pix keeps its place while it can still be paid. */
export async function busyNow(tx: Tx | typeof db, { limits }: StoreConfig, at: number): Promise<Record<OrderKind, boolean>> {
  if (!limits.active && !limits.perInterval && !limits.deliveryPerInterval && !limits.pickupPerInterval) return { delivery: false, pickup: false, table: false }
  const since = new Date(at - limits.interval * 60_000)
  const [counts] = await tx.$queryRaw<Counts[]>`SELECT
      count(*) FILTER (WHERE CASE WHEN o.state IN ('submitted', 'paying') THEN o.slot IS NULL ELSE l.status <> 'completed' AND (l."heldUntil" IS NULL OR (l."awaitingPix" AND o.slot IS NULL AND (o."pixSaidAt" IS NOT NULL OR o."payBy" > ${new Date(at)}))) END)::int AS active,
      count(*) FILTER (WHERE o."createdAt" >= ${since} AND o.slot IS NULL)::int AS recent,
      count(*) FILTER (WHERE o."createdAt" >= ${since} AND o.slot IS NULL AND o."orderType" = 'Delivery')::int AS delivery,
      count(*) FILTER (WHERE o."createdAt" >= ${since} AND o.slot IS NULL AND o."orderType" = 'Pickup')::int AS pickup
    FROM "OnlineOrder" o LEFT JOIN "Order" l ON l.id = o."orderId" WHERE ${live} AND o."createdAt" >= ${new Date(at - 2 * 86_400_000)}`
  const reached = (count: number, limit: number) => limit > 0 && count >= limit
  const all = reached(counts.active, limits.active) || reached(counts.recent, limits.perInterval)
  return { delivery: all || reached(counts.delivery, limits.deliveryPerInterval), pickup: all || reached(counts.pickup, limits.pickupPerInterval), table: all }
}

export async function slotCounts(tx: Tx | typeof db, from: number) {
  const rows = await tx.$queryRaw<{ slot: Date; n: number }[]>`SELECT o.slot, count(*)::int AS n FROM "OnlineOrder" o LEFT JOIN "Order" l ON l.id = o."orderId"
    WHERE ${live} AND o.slot >= ${new Date(from)} GROUP BY 1`
  return new Map(rows.map(r => [+r.slot, r.n]))
}
