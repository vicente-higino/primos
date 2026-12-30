import { Prisma } from "../../generated/prisma/client.ts"
import { rhythmRules, type RhythmFacts } from "../../src/crm/rhythm.ts"
import type { db } from "../db.ts"
import { buys, today, type Tx } from "./common.ts"

/** The purchase days of each customer up to `day`, as rhythm.ts judges them. With ids, only theirs. Joined profiles count as one. */
export function rhythmFacts(tx: Tx | typeof db, ids: number[] | null, day = today()): Promise<RhythmFacts[]> {
  const { gaps, window } = rhythmRules, recent = Prisma.sql`day > ${day}::date - ${window}::int`, earlier = Prisma.sql`day <= ${day}::date - ${window}::int AND day > ${day}::date - ${window * 2}::int`
  return tx.$queryRaw<RhythmFacts[]>`WITH ${buys(ids)}, d AS (SELECT customer, day, sum(net) AS net, count(*) AS orders FROM buys WHERE day <= ${day}::date GROUP BY 1, 2),
      g AS (SELECT *, day - lag(day) OVER (PARTITION BY customer ORDER BY day) AS gap, row_number() OVER (PARTITION BY customer ORDER BY day DESC) AS back FROM d)
    SELECT customer AS id, count(*)::int AS days, to_char(min(day), 'YYYY-MM-DD') AS first, to_char(max(day), 'YYYY-MM-DD') AS last, (${day}::date - max(day))::int AS since,
      (percentile_cont(0.5) WITHIN GROUP (ORDER BY gap) FILTER (WHERE back <= ${gaps}))::float8 AS usual, (percentile_cont(0.9) WITHIN GROUP (ORDER BY gap) FILTER (WHERE back <= ${gaps}))::float8 AS wide,
      count(*) FILTER (WHERE ${recent})::int AS "recentDays", count(*) FILTER (WHERE ${earlier})::int AS "earlierDays",
      coalesce(sum(net) FILTER (WHERE ${recent}), 0)::float8 AS "recentCents", coalesce(sum(net) FILTER (WHERE ${earlier}), 0)::float8 AS "earlierCents",
      coalesce(sum(orders) FILTER (WHERE ${recent}), 0)::int AS "recentOrders", coalesce(sum(orders) FILTER (WHERE ${earlier}), 0)::int AS "earlierOrders"
    FROM g GROUP BY 1 ORDER BY 1`
}
