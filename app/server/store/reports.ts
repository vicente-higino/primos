import { Prisma } from "../../generated/prisma/client.ts"
import { rejections, type Rejection } from "../../src/store/config.ts"
import { dayOf, midnight, plusDays } from "../../src/store/hours.ts"
import type { EventKind } from "../../src/store/model.ts"
import { db } from "../db.ts"
import { check, type By } from "./state.ts"

/** Adds one to a counter. There is no visitor in it: only the hour, the event and what it was about. */
export async function count(kind: EventKind, key = "", link = "", now = Date.now()) {
  const day = dayOf(now), hour = Math.floor((now - midnight(day)) / 3_600_000)
  if (link && !await db.storeLink.count({ where: { code: link, archivedAt: null } })) link = ""
  // A few hundred different searches a day tell enough. The rest are counted together.
  if ((kind === "search" || kind === "nothing") && key && !await db.storeCount.count({ where: { day: new Date(day), kind, key } }) && await db.storeCount.count({ where: { day: new Date(day), kind } }) >= 300) key = ""
  await db.$executeRaw`INSERT INTO "StoreCount" (day, hour, kind, key, link, count) VALUES (${day}::date, ${hour}, ${kind}, ${key}, ${link}, 1)
    ON CONFLICT (day, hour, kind, key, link) DO UPDATE SET count = "StoreCount".count + 1`
}

const number = (value: unknown) => Number(value ?? 0)
/** Through the provider and never paid: the restaurant never heard of it. */
export const neverPaid = Prisma.sql`(o.state = 'paying' OR (o.state IN ('expired', 'canceled') AND o."orderId" IS NULL AND coalesce((o.details->'method'->>'first')::boolean, false) AND o."totalCents" > 0 AND NOT EXISTS (SELECT FROM "PixCharge" h WHERE h."onlineId" = o.id AND h.state = 'confirmed')))`
/** Requests are what customers sent. Sales are accepted orders, not canceled, already paid in the Caixa. */
export async function indicators(from: string, to: string) {
  const start = new Date(midnight(from)), end = new Date(midnight(plusDays(to, 1))), days = { gte: new Date(from), lte: new Date(to) }
  const inside = Prisma.sql`NOT o.totem AND o."createdAt" >= ${start} AND o."createdAt" < ${end}`, local = Prisma.sql`(o."createdAt" AT TIME ZONE 'America/Sao_Paulo')`
  const counted = await db.storeCount.groupBy({ by: ["kind"], where: { day: days }, _sum: { count: true } }), of = (kind: EventKind) => counted.find(c => c.kind === kind)?._sum.count ?? 0
  const top = async (kind: EventKind, take = 20) => (await db.storeCount.groupBy({ by: ["key"], where: { day: days, kind, key: { not: "" } }, _sum: { count: true }, orderBy: [{ _sum: { count: "desc" } }, { key: "asc" }], take })).map(r => ({ key: r.key, count: r._sum.count ?? 0 }))
  const [requests] = await db.$queryRaw<Record<string, unknown>[]>`SELECT count(*)::int AS sent, count(*) FILTER (WHERE o.state = 'accepted')::int AS accepted, count(*) FILTER (WHERE o.state = 'rejected')::int AS rejected, count(*) FILTER (WHERE o.state = 'expired')::int AS expired,
      count(*) FILTER (WHERE o.state = 'canceled' OR l."canceledAt" IS NOT NULL)::int AS canceled, count(*) FILTER (WHERE l.status = 'completed' AND l."canceledAt" IS NULL)::int AS completed,
      avg(extract(epoch FROM o."decidedAt" - o."createdAt")) FILTER (WHERE o.state = 'accepted') AS answer,
      count(*) FILTER (WHERE jsonb_array_length(o.details->'asked'->'codes') > 0 AND o.state = 'accepted')::int AS coupons
    FROM "OnlineOrder" o LEFT JOIN "Order" l ON l.id = o."orderId" WHERE ${inside} AND NOT ${neverPaid}`
  // Money comes from the receipts of the Caixa, less what was given back, as in the other reports.
  const paid = Prisma.sql`SELECT p."orderId", sum(p.amount) - coalesce(sum((SELECT sum(c.refund) FROM "OrderCorrection" c WHERE c."paymentId" = p.id)), 0) AS net FROM "Payment" p WHERE p."reversedAt" IS NULL AND p."orderId" IS NOT NULL GROUP BY 1`
  const sales = await db.$queryRaw<{ day: Date; hour: number; type: string; orders: number; cents: number }[]>`SELECT ${local}::date AS day, extract(hour FROM ${local})::int AS hour, l."orderType" AS type, count(*)::int AS orders, sum(m.net * 100)::float8 AS cents
    FROM "OnlineOrder" o JOIN "Order" l ON l.id = o."orderId" JOIN (${paid}) m ON m."orderId" = l.id WHERE ${inside} AND l."canceledAt" IS NULL GROUP BY 1, 2, 3`
  const reasons = await db.$queryRaw<{ reason: Rejection; n: number }[]>`SELECT o.reason, count(*)::int AS n FROM "OnlineOrder" o WHERE ${inside} AND o.state = 'rejected' GROUP BY 1 ORDER BY 2 DESC`
  const ordered = await db.$queryRaw<{ id: string; name: string; orders: number; units: number }[]>`SELECT i."productId" AS id, max(i.name) AS name, count(DISTINCT l.id)::int AS orders, sum(i.quantity)::int AS units
    FROM "OnlineOrder" o JOIN "Order" l ON l.id = o."orderId" JOIN "OrderLine" i ON i."orderId" = l.id WHERE ${inside} AND l."canceledAt" IS NULL AND i."productId" IS NOT NULL GROUP BY 1 ORDER BY 3 DESC, 1 LIMIT 200`
  const choices = await db.$queryRaw<{ choice: string; n: number }[]>`SELECT CASE WHEN c.key LIKE '-%' THEN 'Sem ' || lower(substr(c.key, 2)) WHEN c.key LIKE '+%' THEN '+ ' || substr(c.key, 2) ELSE c.key || ': ' || c.value END AS choice, sum(i.quantity)::int AS n
    FROM "OnlineOrder" o JOIN "Order" l ON l.id = o."orderId" JOIN "OrderLine" i ON i."orderId" = l.id, jsonb_each_text(i.choices) c WHERE ${inside} AND l."canceledAt" IS NULL AND c.key !~ '^[@#]' GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 12`
  const [people] = await db.$queryRaw<{ n: number; again: number }[]>`SELECT count(*)::int AS n, count(*) FILTER (WHERE orders > 1)::int AS again FROM (SELECT o."accountId", count(*) AS orders FROM "OnlineOrder" o WHERE ${inside} AND o.state = 'accepted' AND o."accountId" IS NOT NULL GROUP BY 1) x`
  const seen = await top("product", 200), names = new Map(ordered.map(o => [o.id, o.name])), menu = await db.menuRevision.findFirst({ orderBy: { version: "desc" }, select: { items: true } })
  for (const i of (menu?.items ?? []) as unknown as { id: string; name: string }[]) names.set(i.id, i.name)
  const sum = (rows: typeof sales) => ({ orders: rows.reduce((n, r) => n + r.orders, 0), cents: Math.round(rows.reduce((n, r) => n + r.cents, 0)) }), group = <K extends string | number>(key: (r: typeof sales[number]) => K) => [...new Set(sales.map(key))].sort().map(k => ({ key: k, ...sum(sales.filter(r => key(r) === k)) }))
  return { from, to, visits: of("visit"), menu: of("menu"), products: of("product"), searches: of("search"), added: of("add"), removed: of("remove"), checkouts: of("checkout"), filled: of("ready"), suggestions: of("suggest"), suggested: of("suggested"),
    sent: number(requests.sent), accepted: number(requests.accepted), rejected: number(requests.rejected), expired: number(requests.expired), canceled: number(requests.canceled), completed: number(requests.completed), coupons: number(requests.coupons), answerSeconds: requests.answer === null ? null : Math.round(number(requests.answer)),
    sales: sum(sales), byDay: group(r => r.day.toISOString().slice(0, 10)), byHour: group(r => r.hour), byType: group(r => r.type), reasons: reasons.map(r => ({ reason: rejections[r.reason]?.[0] ?? r.reason, count: r.n })),
    viewed: seen.slice(0, 15).map(s => ({ name: names.get(s.key) ?? s.key, count: s.count })), ordered: ordered.slice(0, 15).map(o => ({ name: o.name, orders: o.orders, units: o.units })),
    // Seen often enough to say something, and rarely ordered.
    weak: seen.filter(s => s.count >= 20).map(s => ({ name: names.get(s.key) ?? s.key, views: s.count, orders: ordered.find(o => o.id === s.key)?.orders ?? 0 })).filter(s => s.orders / s.views < .05).slice(0, 15),
    choices, unfound: await top("nothing", 15), returning: people }
}
export type Indicators = Awaited<ReturnType<typeof indicators>>

export type Rating = { overall: number; food: number | null; delivery: number | null; packaging: number | null; service: number | null; comment: string }
export async function rate(onlineId: string, rating: Rating) {
  const saved = await db.orderFeedback.createMany({ data: [{ onlineId, ...rating, comment: rating.comment.trim() }], skipDuplicates: true })
  check(saved.count, "Você já avaliou este pedido. Obrigado!")
}
export async function feedback(from: string, to: string) {
  const between = { gte: new Date(midnight(from)), lt: new Date(midnight(plusDays(to, 1))) }
  const rows = await db.orderFeedback.findMany({ where: { createdAt: between }, orderBy: { createdAt: "desc" }, include: { online: { select: { code: true, orderType: true, order: { select: { number: true, lines: { select: { name: true, productId: true } } } } } } } })
  const mean = (key: "overall" | "food" | "delivery" | "packaging" | "service") => { const values = rows.flatMap(r => r[key] === null ? [] : [r[key]]); return values.length ? { count: values.length, average: values.reduce((a, b) => a + b, 0) / values.length } : null }
  // A note speaks for a product only when the order had just that one.
  const products = new Map<string, number[]>()
  for (const r of rows) { const names = [...new Set(r.online.order?.lines.map(l => l.name))]; if (names.length === 1 && r.food !== null) products.set(names[0], [...products.get(names[0]) ?? [], r.food]) }
  const weeks = new Map<string, number[]>()
  for (const r of rows) { const day = dayOf(+r.createdAt), monday = plusDays(day, -((new Date(day).getUTCDay() + 6) % 7)); weeks.set(monday, [...weeks.get(monday) ?? [], r.overall]) }
  const average = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length
  return { overall: mean("overall"), food: mean("food"), delivery: mean("delivery"), packaging: mean("packaging"), service: mean("service"), distribution: [5, 4, 3, 2, 1].map(stars => ({ stars, count: rows.filter(r => r.overall === stars).length })),
    byType: [...new Set(rows.map(r => r.online.orderType))].map(type => { const of = rows.filter(r => r.online.orderType === type).map(r => r.overall); return { type, count: of.length, average: average(of) } }), byWeek: [...weeks].sort().map(([week, list]) => ({ week, count: list.length, average: average(list) })),
    products: [...products].filter(([, list]) => list.length >= 3).map(([name, list]) => ({ name, count: list.length, average: average(list) })).sort((a, b) => a.average - b.average),
    low: rows.filter(r => r.overall <= 2 && !r.reviewedAt).length, recent: rows.slice(0, 60).map(r => ({ id: r.onlineId, code: r.online.code, number: r.online.order?.number ?? null, overall: r.overall, food: r.food, delivery: r.delivery, packaging: r.packaging, service: r.service, comment: r.comment, at: r.createdAt.toISOString(), reviewed: !!r.reviewedAt })) }
}
export type FeedbackReport = Awaited<ReturnType<typeof feedback>>
export const reviewFeedback = (who: By, onlineId: string) => db.orderFeedback.updateMany({ where: { onlineId, reviewedAt: null }, data: { reviewedAt: new Date(), reviewedBy: who.actor } })
