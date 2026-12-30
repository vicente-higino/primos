import { Prisma } from "../generated/prisma/client.ts"
import { packingStation } from "../src/stations.ts"
import { warningMinutes } from "../src/ticketLabels.ts"
import { burstSeconds, dinnerFrom, loadFilter, outlierMinutes, type StationTimes, type TimeFigure, type TimesFilter, type TimesReport, quickSeconds } from "../src/times.ts"
import { db } from "./db.ts"

const zone = Prisma.sql`'America/Sao_Paulo'`

/**
 * Orders measured by the Tempos report: created in the period and filters (restaurant time),
 * not canceled, not scheduled ahead (that wait is agreed, not kitchen time), and neither edited between the first Iniciar preparo and ready nor reopened from ready.
 * `back` moves the window that many whole periods into the past.
 * Reads only stations, products and areas. Customer data never leaves this module.
 */
function measured({ days, part, week }: TimesFilter, back = 0) {
  return Prisma.sql`
    bounds AS (SELECT (CURRENT_TIMESTAMP AT TIME ZONE ${zone})::date - ${days * (back + 1) - 1}::int AS first_day),
    period AS (
      SELECT o.id, o."createdAt", o."promisedAt", o."canceledAt",
        (SELECT min(e."changedAt") FROM "StationTaskEvent" e WHERE e."orderId" = o.id AND e."toStatus" = 'preparing') AS started,
        (SELECT min(e."changedAt") FROM "OrderEvent" e WHERE e."orderId" = o.id AND e."toStatus" = 'ready' AND e."fromStatus" IS NOT NULL) AS ready
      FROM "Order" o, bounds b
      WHERE o."createdAt" >= (b.first_day::timestamp AT TIME ZONE ${zone})
        AND o."createdAt" < ((b.first_day + ${days}::int)::timestamp AT TIME ZONE ${zone})
        AND NOT EXISTS (SELECT 1 FROM "MarketplaceOrder" m WHERE m."orderId" = o.id AND jsonb_exists(m.details, 'scheduledFor'))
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

type FigureRow = { count: number; planned: number | null; median: number; p90: number; late: number; dropped: number }
const figure = (row: FigureRow): TimeFigure => ({
  count: row.count, planned: row.planned === null ? null : round(row.planned), median: round(row.median), p90: round(row.p90),
  late: row.late ?? 0, dropped: row.dropped,
})
const cap = outlierMinutes * 60
const round = (minutes: number) => Math.round(minutes * 10) / 10

// Shared aggregate: `actual` and `planned` are seconds, `late` a boolean, per measured row.
// Rows longer than the outlier cap are counted as dropped and left out of every figure.
const kept = Prisma.sql`FILTER (WHERE actual <= ${cap})`
const aggregate = Prisma.sql`
  (count(*) ${kept})::int AS count,
  (count(*) FILTER (WHERE actual > ${cap}))::int AS dropped,
  (percentile_cont(0.5) WITHIN GROUP (ORDER BY planned::float8) ${kept} / 60)::float8 AS planned,
  (percentile_cont(0.5) WITHIN GROUP (ORDER BY actual::float8) ${kept} / 60)::float8 AS median,
  (percentile_cont(0.9) WITHIN GROUP (ORDER BY actual::float8) ${kept} / 60)::float8 AS p90,
  (avg(late::int) ${kept})::float8 AS late`

/** Queue, preparation and total time of each station's finished tickets, with how many of them were recorded well enough to use. */
export async function stationTimes(filter: TimesFilter, back = 0): Promise<StationTimes[]> {
  const rows = await db.$queryRaw<(Omit<StationTimes, "late" | "tight" | "parallel"> & { late: number | null; tight: number | null; parallel: number | null })[]>`
    WITH ${measured(filter, back)},
    -- Only taps count. A ticket created already in preparation or ready (no fromStatus) has no tap to measure.
    tasks AS (
      SELECT e."orderId", e.station, b."promisedAt",
        min(e."changedAt") AS created,
        min(e."changedAt") FILTER (WHERE e."toStatus" = 'preparing' AND e."fromStatus" IS NOT NULL) AS started,
        max(e."changedAt") FILTER (WHERE e."toStatus" = 'ready' AND e."fromStatus" IS NOT NULL) AS done
      FROM "StationTaskEvent" e
      JOIN base b ON b.id = e."orderId"
      JOIN "StationTask" t ON t."orderId" = e."orderId" AND t.station = e.station AND t.active
      GROUP BY e."orderId", e.station, b."promisedAt"
    ),
    -- Embalagem is blocked until the other stations are ready. That is their time, not its queue.
    freed AS (
      SELECT *, CASE WHEN station = ${packingStation}
        THEN greatest(created, max(done) FILTER (WHERE station <> ${packingStation}) OVER (PARTITION BY "orderId"))
        ELSE created END AS free
      FROM tasks
    ),
    -- A Pronto tapped within a few seconds of another at the same station counts as marked in a burst.
    rows AS (
      SELECT station, free, started, done, "promisedAt", extract(epoch FROM done - free) AS actual,
        extract(epoch FROM done - free) > ${cap} AS dropped,
        started IS NULL AS unstarted,
        coalesce(done - started < make_interval(secs => ${quickSeconds}), false) AS quick,
        coalesce(done - lag(done) OVER w < make_interval(secs => ${burstSeconds}), false)
          OR coalesce(lead(done) OVER w - done < make_interval(secs => ${burstSeconds}), false) AS burst
      FROM freed WHERE done IS NOT NULL AND (started IS NULL OR done >= started)
      WINDOW w AS (PARTITION BY station ORDER BY done)
    ),
    usable AS (SELECT station, free, started, done, started + (done - started) / 2 AS mid FROM rows WHERE NOT dropped AND NOT unstarted AND NOT quick),
    -- Tickets in preparation at the same station at the midpoint of each ticket's work, itself included.
    parallel AS (
      SELECT station, percentile_disc(0.5) WITHIN GROUP (ORDER BY n)::int AS parallel FROM (
        SELECT w.station, (SELECT count(*) FROM usable o WHERE o.station = w.station AND o.started <= w.mid AND o.done > w.mid)::int AS n
        FROM usable w
      ) at_once GROUP BY station
    ),
    split AS (
      SELECT station, count(*)::int AS usable,
        (percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM started - free)::float8) / 60)::float8 AS queue,
        (percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM done - started)::float8) / 60)::float8 AS work
      FROM usable GROUP BY station
    ),
    -- Late and tight follow the kitchen screens: late from a whole minute past the deadline, tight in the minutes up to then.
    finished AS (
      SELECT station, count(*)::int AS finished,
        (count(*) FILTER (WHERE dropped))::int AS dropped,
        (count(*) FILTER (WHERE unstarted AND NOT dropped))::int AS unstarted,
        (count(*) FILTER (WHERE quick AND NOT dropped))::int AS together,
        (avg(burst::int))::float8 AS bursts,
        (percentile_cont(0.5) WITHIN GROUP (ORDER BY actual::float8) FILTER (WHERE NOT dropped) / 60)::float8 AS total,
        (percentile_cont(0.9) WITHIN GROUP (ORDER BY actual::float8) FILTER (WHERE NOT dropped) / 60)::float8 AS p90,
        (avg((done >= "promisedAt" + interval '1 minute')::int) FILTER (WHERE NOT dropped))::float8 AS late,
        (avg((done < "promisedAt" + interval '1 minute' AND done >= "promisedAt" - make_interval(mins => ${warningMinutes}::int))::int) FILTER (WHERE NOT dropped))::float8 AS tight
      FROM rows GROUP BY station
    )
    SELECT f.*, coalesce(s.usable, 0) AS usable, s.queue, s.work, p.parallel
    FROM finished f LEFT JOIN split s USING (station) LEFT JOIN parallel p USING (station)
    ORDER BY (SELECT i.position FROM "Station" i WHERE i.id = f.station)`
  const optional = (value: number | null) => value === null ? null : round(value)
  return rows.map(row => ({ ...row, queue: optional(row.queue), work: optional(row.work), total: optional(row.total), p90: optional(row.p90),
    late: row.late ?? 0, tight: row.tight ?? 0, parallel: Math.max(1, row.parallel ?? 1) }))
}

export async function timesReport(filter: TimesFilter): Promise<TimesReport> {
  const scope = measured(filter)
  const standard = filter.days === loadFilter.days && filter.part === loadFilter.part && filter.week === loadFilter.week
  const [summary, orders, fulfilled, stations, before, load, products, areas] = await Promise.all([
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
      SELECT ${aggregate} FROM rows HAVING count(*) FILTER (WHERE actual <= ${cap}) > 0`,
    db.$queryRaw<FigureRow[]>`
      WITH ${scope},
      rows AS (
        SELECT extract(epoch FROM min(e."changedAt") - b."createdAt") AS actual, NULL::float8 AS planned, NULL::boolean AS late
        FROM base b JOIN "OrderEvent" e ON e."orderId" = b.id AND e."toStatus" = 'completed' AND e."fromStatus" IS NOT NULL
        GROUP BY b.id, b."createdAt"
      )
      SELECT ${aggregate} FROM rows HAVING count(*) FILTER (WHERE actual <= ${cap}) > 0`,
    stationTimes(filter),
    stationTimes(filter, 1),
    standard ? null : stationTimes(loadFilter),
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
    fulfilled: fulfilled[0] ? figure(fulfilled[0]) : null,
    stations: stations.map(row => ({ ...row, before: before.find(old => old.station === row.station) ?? null })),
    load: load ?? stations,
    products: products.filter(row => row.count > 0).map(row => ({ id: row.id, name: row.name, ...figure(row) })),
    areas: areas.filter(row => row.count > 0).map(row => ({ id: row.id, name: row.name, ...figure(row) })),
    excluded: { canceled: summary[0].canceled, edited: summary[0].edited },
  }
}
