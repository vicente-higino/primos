import { Prisma } from "../generated/prisma/client.ts"
import type { Station } from "../src/domain.ts"
import { dinnerFrom, type TimeFigure, type TimesFilter, type TimesReport } from "../src/times.ts"
import { db } from "./db.ts"

const zone = Prisma.sql`'America/Sao_Paulo'`

/**
 * Orders measured by the Tempos report: created in the period and filters (restaurant time),
 * not canceled, and neither edited between the first Iniciar preparo and ready nor reopened from ready.
 * Reads only stations, products and areas. Customer data never leaves this module.
 */
function measured({ days, part, week }: TimesFilter) {
  return Prisma.sql`
    bounds AS (SELECT (CURRENT_TIMESTAMP AT TIME ZONE ${zone})::date - ${days - 1}::int AS first_day),
    period AS (
      SELECT o.id, o."createdAt", o."promisedAt", o."canceledAt",
        (SELECT min(e."changedAt") FROM "StationTaskEvent" e WHERE e."orderId" = o.id AND e."toStatus" = 'preparing') AS started,
        (SELECT min(e."changedAt") FROM "OrderEvent" e WHERE e."orderId" = o.id AND e."toStatus" = 'ready') AS ready
      FROM "Order" o, bounds b
      WHERE o."createdAt" >= (b.first_day::timestamp AT TIME ZONE ${zone})
        AND (${part}::text = 'all' OR (${part}::text = 'lunch') = (extract(hour FROM o."createdAt" AT TIME ZONE ${zone}) < ${dinnerFrom}::int))
        AND (${week}::text = 'all' OR (${week}::text = 'weekends') = (extract(isodow FROM o."createdAt" AT TIME ZONE ${zone}) >= 6))
    ),
    flagged AS (
      SELECT p.*, p."canceledAt" IS NOT NULL AS canceled,
        (EXISTS (SELECT 1 FROM "OrderCorrection" c WHERE c."orderId" = p.id
            AND c."createdAt" > p.started AND c."createdAt" < coalesce(p.ready, 'infinity'))
          OR EXISTS (SELECT 1 FROM "OrderEvent" e WHERE e."orderId" = p.id AND e."fromStatus" = 'ready' AND e."toStatus" = 'preparing')) AS edited
      FROM period p
    ),
    base AS (SELECT * FROM flagged WHERE NOT canceled AND NOT edited)`
}

type FigureRow = { count: number; planned: number | null; median: number; p90: number; late: number }
const figure = (row: FigureRow): TimeFigure =>
  ({ count: row.count, planned: row.planned === null ? null : round(row.planned), median: round(row.median), p90: round(row.p90), late: row.late })
const round = (minutes: number) => Math.round(minutes * 10) / 10

// Shared aggregate: `actual` and `planned` are seconds, `late` a boolean, per measured row.
const aggregate = Prisma.sql`
  count(*)::int AS count,
  (percentile_cont(0.5) WITHIN GROUP (ORDER BY planned::float8) / 60)::float8 AS planned,
  (percentile_cont(0.5) WITHIN GROUP (ORDER BY actual::float8) / 60)::float8 AS median,
  (percentile_cont(0.9) WITHIN GROUP (ORDER BY actual::float8) / 60)::float8 AS p90,
  avg(late::int)::float8 AS late`

export async function timesReport(filter: TimesFilter): Promise<TimesReport> {
  const scope = measured(filter)
  const [summary, orders, stations, products, areas] = await Promise.all([
    db.$queryRaw<{ first: string; canceled: number; edited: number }[]>`
      WITH ${scope}
      SELECT to_char((SELECT first_day FROM bounds), 'YYYY-MM-DD') AS first,
        count(*) FILTER (WHERE canceled)::int AS canceled,
        count(*) FILTER (WHERE edited AND NOT canceled)::int AS edited
      FROM flagged`,
    db.$queryRaw<FigureRow[]>`
      WITH ${scope},
      rows AS (
        SELECT extract(epoch FROM ready - "createdAt") AS actual, extract(epoch FROM "promisedAt" - "createdAt") AS planned,
          ready > "promisedAt" AS late
        FROM base WHERE ready IS NOT NULL
      )
      SELECT ${aggregate} FROM rows HAVING count(*) > 0`,
    db.$queryRaw<{ station: Station; count: number; wait: number; work: number; p90: number; late: number }[]>`
      WITH ${scope},
      tasks AS (
        SELECT e.station, b."promisedAt",
          min(e."changedAt") AS created,
          min(e."changedAt") FILTER (WHERE e."toStatus" = 'preparing') AS started,
          max(e."changedAt") FILTER (WHERE e."toStatus" = 'ready') AS done
        FROM "StationTaskEvent" e
        JOIN base b ON b.id = e."orderId"
        JOIN "StationTask" t ON t."orderId" = e."orderId" AND t.station = e.station AND t.active
        GROUP BY e."orderId", e.station, b."promisedAt"
      )
      SELECT station::text AS station, count(*)::int AS count,
        (percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM started - created)::float8) / 60)::float8 AS wait,
        (percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM done - started)::float8) / 60)::float8 AS work,
        (percentile_cont(0.9) WITHIN GROUP (ORDER BY extract(epoch FROM done - created)::float8) / 60)::float8 AS p90,
        avg((done > "promisedAt")::int)::float8 AS late
      FROM tasks WHERE started IS NOT NULL AND done >= started
      GROUP BY station ORDER BY station`,
    db.$queryRaw<(FigureRow & { id: string; name: string })[]>`
      WITH ${scope},
      single AS (
        SELECT b.*, (array_agg(l."productId"))[1] AS product, (array_agg(l.name))[1] AS name
        FROM base b JOIN "OrderLine" l ON l."orderId" = b.id
        WHERE b.ready IS NOT NULL
        GROUP BY b.id, b."createdAt", b."promisedAt", b."canceledAt", b.started, b.ready, b.canceled, b.edited
        HAVING count(*) = 1
      ),
      rows AS (
        SELECT product, name, "createdAt", extract(epoch FROM ready - "createdAt") AS actual,
          extract(epoch FROM "promisedAt" - "createdAt") AS planned, ready > "promisedAt" AS late
        FROM single WHERE product IS NOT NULL
      )
      SELECT product AS id, (array_agg(name ORDER BY "createdAt" DESC))[1] AS name, ${aggregate}
      FROM rows GROUP BY product ORDER BY count(*) DESC, name LIMIT 60`,
    db.$queryRaw<(FigureRow & { id: string; name: string })[]>`
      WITH ${scope},
      trips AS (
        SELECT coalesce(d."areaId", d."areaName", '') AS area, coalesce(d."areaName", 'Sem área') AS name, b."createdAt",
          d."estimatedMinutes" * 60 AS planned, d.arrival,
          max(v."createdAt") FILTER (WHERE v.state = 'dispatched') AS left_at,
          max(v."createdAt") FILTER (WHERE v.state = 'delivered') AS arrived
        FROM base b
        JOIN "Delivery" d ON d."orderId" = b.id AND d.state = 'delivered'
        JOIN "DeliveryEvent" v ON v."orderId" = d."orderId"
        GROUP BY b.id, b."createdAt", d."areaId", d."areaName", d."estimatedMinutes", d.arrival
      ),
      rows AS (
        SELECT area, name, "createdAt", extract(epoch FROM arrived - left_at) AS actual, planned, arrived > arrival AS late
        FROM trips WHERE left_at IS NOT NULL AND arrived >= left_at
      )
      SELECT area AS id, (array_agg(name ORDER BY "createdAt" DESC))[1] AS name, ${aggregate}
      FROM rows GROUP BY area ORDER BY count(*) DESC, name`,
  ])
  return {
    filter,
    first: summary[0].first,
    orders: orders[0] ? figure(orders[0]) : null,
    stations: stations.map(row => ({ ...row, wait: round(row.wait), work: round(row.work), p90: round(row.p90) })),
    products: products.map(row => ({ id: row.id, name: row.name, ...figure(row) })),
    areas: areas.map(row => ({ id: row.id, name: row.name, ...figure(row) })),
    excluded: { canceled: summary[0].canceled, edited: summary[0].edited },
  }
}
