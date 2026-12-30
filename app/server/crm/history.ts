import { Prisma } from "../../generated/prisma/client.ts"
import type { Counted, CustomerStats, Timeline, TimelineKind } from "../../src/crm/model.ts"
import { timelineKinds } from "../../src/crm/model.ts"
import type { Access } from "../../src/permissions.ts"
import { sourceLabels, typeLabels } from "../../src/ticketLabels.ts"
import { db } from "../db.ts"
import { currentMenu } from "../menu.ts"
import { changesOf, peakOf, type Slot } from "../../src/crm/habits.ts"
import { buys, family, today } from "./common.ts"
import { rhythmView } from "./profiles.ts"
import { rhythmFacts } from "./rhythm.ts"

export const timelinePage = 40
type Query = { kinds?: TimelineKind[]; from?: string; to?: string; search?: string; before?: string }
const reasons: Record<string, string> = { earn: "Ganhou", bonus: "Bônus", welcome: "Boas-vindas", birthday: "Aniversário", referral: "Indicação", opening: "Saldo inicial", adjustment: "Ajuste", redeem: "Usou", restore: "Devolvido", expire: "Venceu", reversal: "Estornado", transfer: "União de cadastros" }

/**
 * Everything that happened to a customer, newest first, read from the records themselves. Each source gives at most one
 * page after the cursor, so a customer with thousands of orders costs the same as one with ten.
 */
export async function timeline(id: number, q: Query, access: Access): Promise<Timeline> {
  const ids = await family(db, id), [beforeAt, beforeKey] = q.before?.split("|") ?? [], limit = timelinePage + 1
  const may: Record<TimelineKind, boolean> = { orders: true, benefits: true, points: true, cashback: true, notes: true, profile: access["crm.audit"], consent: access["customers.consent"], payments: access["cash.allShifts"] || access["reports.view"], credit: access["credit.view"] || access["credit.manage"] }
  const wanted = (Object.keys(timelineKinds) as TimelineKind[]).filter(k => may[k] && (!q.kinds?.length || q.kinds.includes(k)))
  if (!wanted.length) return { rows: [], next: null }
  const at = (column: Prisma.Sql) => Prisma.sql`${q.from ? Prisma.sql`${column} >= ${q.from}::date::timestamp AT TIME ZONE 'America/Sao_Paulo'` : Prisma.sql`true`} AND ${q.to ? Prisma.sql`${column} < (${q.to}::date + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo'` : Prisma.sql`true`} AND ${beforeAt ? Prisma.sql`${column} <= ${beforeAt}::timestamptz` : Prisma.sql`true`}`
  const row = (kind: TimelineKind, key: Prisma.Sql, when: Prisma.Sql, title: Prisma.Sql, detail: Prisma.Sql, cents: Prisma.Sql, actor: Prisma.Sql, order: Prisma.Sql, number: Prisma.Sql, rest: Prisma.Sql) =>
    Prisma.sql`(SELECT ${kind}::text AS kind, ${key} AS key, ${when} AS at, ${title} AS title, ${detail} AS detail, (${cents})::float8 AS cents, ${actor}::text AS actor, ${order}::text AS "orderId", ${number}::text AS number ${rest} AND ${at(when)} ORDER BY ${when} DESC LIMIT ${q.search ? 400 : limit * 2})`
  const none = Prisma.sql`NULL`, own = Prisma.sql`ANY(${ids})`
  const wallet = (kind: "points" | "cashback") => row(kind, Prisma.sql`'w' || w.id`, Prisma.sql`w."createdAt"`, Prisma.sql`w.kind`, Prisma.sql`(CASE WHEN w.amount > 0 THEN '+' ELSE '' END) || ${kind === "cashback" ? Prisma.sql`replace(to_char(w.amount / 100.0, 'FM999999990.00'), '.', ',')` : Prisma.sql`w.amount || CASE WHEN w.currency = 'stamps' THEN ' selos' ELSE ' pontos' END`} || CASE WHEN w.reason <> '' THEN ' · ' || w.reason ELSE '' END`, none, Prisma.sql`w.actor`, Prisma.sql`w."orderId"`, Prisma.sql`o.number`,
    Prisma.sql`FROM "WalletEntry" w LEFT JOIN "Order" o ON o.id = w."orderId" WHERE w."customerId" = ${own} AND w.currency ${kind === "cashback" ? Prisma.sql`= 'cashback'` : Prisma.sql`<> 'cashback'`}`)
  const parts: Record<TimelineKind, () => Prisma.Sql[]> = {
    orders: () => [row("orders", Prisma.sql`'o' || o.id`, Prisma.sql`o."createdAt"`, Prisma.sql`CASE WHEN o."canceledAt" IS NOT NULL THEN 'canceled' ELSE o.status::text END`, Prisma.sql`o.source::text || '|' || o."orderType" || '|' || coalesce(d.address, '') || '|' || coalesce((SELECT string_agg(l.quantity || '× ' || l.name, ', ' ORDER BY l.position) FROM "OrderLine" l WHERE l."orderId" = o.id), '')`, Prisma.sql`o.total * 100`, none, Prisma.sql`o.id`, Prisma.sql`o.number`,
      Prisma.sql`FROM "Order" o LEFT JOIN "Delivery" d ON d."orderId" = o.id WHERE o."customerId" = ${own}`),
      row("orders", Prisma.sql`'c' || c.id`, Prisma.sql`c."createdAt"`, Prisma.sql`'refund'`, Prisma.sql`c.reason`, Prisma.sql`c.refund * 100`, access["orders.refund"] ? Prisma.sql`c.actor` : none, Prisma.sql`o.id`, Prisma.sql`o.number`, Prisma.sql`FROM "OrderCorrection" c JOIN "Order" o ON o.id = c."orderId" WHERE o."customerId" = ${own} AND c.refund > 0`)],
    payments: () => [row("payments", Prisma.sql`'p' || p.id`, Prisma.sql`p."paidAt"`, Prisma.sql`CASE WHEN p."reversedAt" IS NOT NULL THEN 'reversed' WHEN p."customerId" IS NOT NULL THEN 'repaid' ELSE 'paid' END`, Prisma.sql`p."methodName"`, Prisma.sql`p.amount * 100`, Prisma.sql`p."recordedBy"`, Prisma.sql`p."orderId"`, Prisma.sql`o.number`, Prisma.sql`FROM "Payment" p LEFT JOIN "Order" o ON o.id = p."orderId" WHERE (o."customerId" = ${own} OR p."customerId" = ${own})`)],
    points: () => [wallet("points")], cashback: () => [wallet("cashback")],
    benefits: () => [row("benefits", Prisma.sql`'b' || b.id`, Prisma.sql`b."createdAt"`, Prisma.sql`b.kind || ':' || b.state`, Prisma.sql`b.name`, Prisma.sql`b."itemCents" + b."feeCents"`, Prisma.sql`b.actor`, Prisma.sql`b."orderId"`, Prisma.sql`o.number`, Prisma.sql`FROM "BenefitUse" b JOIN "Order" o ON o.id = b."orderId" WHERE b."customerId" = ${own} AND b.kind <> 'cashback'`),
      row("benefits", Prisma.sql`'k' || k.id`, Prisma.sql`k."createdAt"`, Prisma.sql`'issued'`, Prisma.sql`'Cupom ' || k.code || ' · ' || f.name`, none, Prisma.sql`k.actor`, none, none, Prisma.sql`FROM "Coupon" k JOIN "Offer" f ON f.id = k."offerId" WHERE k."customerId" = ${own}`),
      row("benefits", Prisma.sql`'g' || g.id`, Prisma.sql`g."createdAt"`, Prisma.sql`'granted'`, Prisma.sql`f.name || ' · ' || g.source`, none, Prisma.sql`g.actor`, none, none, Prisma.sql`FROM "RewardGrant" g JOIN "Offer" f ON f.id = g."offerId" WHERE g."customerId" = ${own}`)],
    credit: () => [row("credit", Prisma.sql`'d' || e.id`, Prisma.sql`e."createdAt"`, Prisma.sql`e.kind::text`, Prisma.sql`e.reason`, Prisma.sql`e.amount * 100`, Prisma.sql`e.actor`, Prisma.sql`p."orderId"`, Prisma.sql`o.number`, Prisma.sql`FROM "CreditEntry" e LEFT JOIN "Payment" p ON p.id = e."paymentId" LEFT JOIN "Order" o ON o.id = p."orderId" WHERE e."customerId" = ${own}`)],
    notes: () => [row("notes", Prisma.sql`'n' || n.id`, Prisma.sql`n."createdAt"`, Prisma.sql`'note'`, Prisma.sql`n.body`, none, Prisma.sql`n.actor`, none, none, Prisma.sql`FROM "CustomerNote" n WHERE n."customerId" = ${own} AND n."removedAt" IS NULL ${access["customers.notes"] ? Prisma.empty : Prisma.sql`AND NOT n.restricted`}`)],
    profile: () => [row("profile", Prisma.sql`'e' || v.id`, Prisma.sql`v."createdAt"`, Prisma.sql`v.action`, Prisma.sql`v.detail`, none, Prisma.sql`v.actor`, none, none, Prisma.sql`FROM "CrmEvent" v WHERE v."customerId" = ${own} AND v.action <> 'Permissões de contato'`)],
    consent: () => [row("consent", Prisma.sql`'s' || s.id`, Prisma.sql`s."createdAt"`, Prisma.sql`s.channel || ':' || s.granted`, Prisma.sql`s.source`, none, Prisma.sql`s.actor`, none, none, Prisma.sql`FROM "Consent" s WHERE s."customerId" = ${own}`)],
  }
  const text = q.search ? "%" + q.search.replace(/[\\%_]/g, "\\$&") + "%" : ""
  const rows = await db.$queryRaw<{ kind: TimelineKind; key: string; at: Date; title: string; detail: string | null; cents: number | null; actor: string | null; orderId: string | null; number: string | null }[]>`
    SELECT * FROM (${Prisma.join(wanted.flatMap(k => parts[k]()), " UNION ALL ")}) t
    WHERE ${beforeAt ? Prisma.sql`(t.at, t.key) < (${beforeAt}::timestamptz, ${beforeKey})` : Prisma.sql`true`} AND ${text ? Prisma.sql`(t.detail ILIKE ${text} OR t.number ILIKE ${text})` : Prisma.sql`true`} ORDER BY t.at DESC, t.key DESC LIMIT ${limit}`
  const page = rows.slice(0, timelinePage), last = page.at(-1)
  return { next: rows.length > timelinePage && last ? last.at.toISOString() + "|" + last.key : null, rows: page.map(r => {
    let { title, detail } = r
    if (r.kind === "points" || r.kind === "cashback") title = reasons[title] ?? title
    if (r.kind === "orders" && title !== "refund") {
      const [source, type, address, items] = (detail ?? "").split("|")
      detail = [sourceLabels[source as keyof typeof sourceLabels], typeLabels[type as keyof typeof typeLabels], address, items].filter(Boolean).join(" · ")
    }
    return { ...r, title, detail: detail ?? "", at: r.at.toISOString() }
  }) }
}

/** What one customer buys and when. Every figure is defined in docs/crm.md. */
export async function customerStats(id: number, access: Access): Promise<CustomerStats> {
  const ids = await family(db, id), base = Prisma.sql`WITH ${buys(ids)}`
  const counted = (sql: Prisma.Sql) => db.$queryRaw<Counted[]>`${base} ${sql}`
  const [[sum], [canceled], gaps, lines, sources, methods, weekdays, hours, [cost], slots, [facts]] = await Promise.all([
    db.$queryRaw<{ orders: number; first: string | null; last: string | null; net: number; last30: number; last90: number; last365: number; gross: number; discount: number; cashback: number; delivery: number; pickup: number; dinein: number; benefits: number }[]>`${base} SELECT count(*)::int AS orders, to_char(min(day), 'YYYY-MM-DD') AS first, to_char(max(day), 'YYYY-MM-DD') AS last, coalesce(sum(net), 0)::float8 AS net, coalesce(sum(net) FILTER (WHERE day > ${today()}::date - 30), 0)::float8 AS last30, coalesce(sum(net) FILTER (WHERE day > ${today()}::date - 90), 0)::float8 AS last90, coalesce(sum(net) FILTER (WHERE day > ${today()}::date - 365), 0)::float8 AS last365, coalesce(round(sum(total + discount + "feeDiscount" + cashback) * 100), 0)::float8 AS gross,
      coalesce(round(sum(discount + "feeDiscount") * 100), 0)::float8 AS discount, coalesce(round(sum(cashback) * 100), 0)::float8 AS cashback, count(*) FILTER (WHERE type = 'Delivery')::int AS delivery, count(*) FILTER (WHERE type = 'Pickup')::int AS pickup, count(*) FILTER (WHERE type = 'Dine in')::int AS dinein, count(*) FILTER (WHERE discount + "feeDiscount" + cashback > 0)::int AS benefits FROM buys`,
    db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM "Order" WHERE "customerId" = ANY(${ids}) AND "canceledAt" IS NOT NULL`,
    db.$queryRaw<{ days: number }[]>`${base} SELECT (day - lag(day) OVER (ORDER BY day))::int AS days FROM (SELECT DISTINCT day FROM buys) d`,
    db.$queryRaw<{ name: string; productId: string | null; choices: Record<string, string> | null; quantity: number; orderId: string }[]>`${base} SELECT l.name, l."productId", l.choices, l.quantity, l."orderId" FROM "OrderLine" l JOIN (SELECT id FROM buys ORDER BY at DESC LIMIT 200) b ON b.id = l."orderId"`,
    counted(Prisma.sql`SELECT source AS name, count(*)::int AS count FROM buys GROUP BY 1 ORDER BY 2 DESC, 1`),
    counted(Prisma.sql`SELECT p."methodName" AS name, count(DISTINCT p."orderId")::int AS count FROM "Payment" p JOIN buys b ON b.id = p."orderId" WHERE p."reversedAt" IS NULL GROUP BY 1 ORDER BY 2 DESC, 1`),
    counted(Prisma.sql`SELECT extract(isodow FROM day)::text AS name, count(*)::int AS count FROM buys GROUP BY 1 ORDER BY 1`),
    counted(Prisma.sql`SELECT extract(hour FROM at AT TIME ZONE 'America/Sao_Paulo')::text AS name, count(*)::int AS count FROM buys GROUP BY 1 ORDER BY 1::int`),
    db.$queryRaw<{ ingredients: number; fees: number; couriers: number; missing: number }[]>`${base}, used AS (SELECT b.id, sum(-m.delta * m."unitCost") AS cost, bool_or(m."unitCost" = 0) AS uncosted FROM buys b LEFT JOIN "StockMovement" m ON m."orderId" = b.id AND m.kind IN ('consume', 'return') AND m.delta <> 0 GROUP BY 1)
      SELECT coalesce(round(sum(u.cost) * 100), 0)::float8 AS ingredients, count(*) FILTER (WHERE u.cost IS NULL OR u.uncosted)::int AS missing, coalesce(round((SELECT sum(p.fee - coalesce((SELECT sum(c."feeRefund") FROM "OrderCorrection" c WHERE c."paymentId" = p.id), 0)) FROM "Payment" p JOIN buys b ON b.id = p."orderId" WHERE p."reversedAt" IS NULL) * 100), 0)::float8 AS fees,
        coalesce(round((SELECT sum(d."courierPay") FROM "Delivery" d JOIN buys b ON b.id = d."orderId" WHERE d.state = 'delivered') * 100), 0)::float8 AS couriers FROM used u`,
    db.$queryRaw<Slot[]>`${base} SELECT extract(isodow FROM day)::int AS weekday, extract(hour FROM at AT TIME ZONE 'America/Sao_Paulo')::int AS hour, count(*)::int AS count FROM buys GROUP BY 1, 2`,
    rhythmFacts(db, ids)])
  const names = await menuNames(), sees = access["customers.insights"], tally = (values: string[], least = 1) => { const map = new Map<string, number>(); for (const v of values) map.set(v, (map.get(v) ?? 0) + 1); return [...map].map(([name, count]) => ({ name, count })).filter(c => c.count >= least).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "pt-BR")).slice(0, 8) }
  const products = new Map<string, Counted>(), perOrder = new Map<string, Set<string>>()
  for (const l of lines) {
    const key = l.productId ?? l.name, name = names.product(l.productId) ?? l.name
    products.set(key, { name, count: (products.get(key)?.count ?? 0) + l.quantity })
    perOrder.set(l.orderId, (perOrder.get(l.orderId) ?? new Set()).add(name))
  }
  const changes = lines.flatMap(l => names.changes(l.choices ?? {}))
  const between = gaps.flatMap(g => g.days ?? [])
  return { orders: sum.orders, canceled: canceled.n, firstOn: sum.first, lastOn: sum.last, daysSince: sum.last ? Math.round((Date.parse(today()) - Date.parse(sum.last)) / 86_400_000) : null, daysBetween: between.length >= 2 ? Math.round(between.reduce((a, b) => a + b, 0) / between.length) : null,
    grossCents: sees ? sum.gross : null, netCents: sees ? sum.net : null, ticketCents: sees && sum.orders ? Math.round(sum.net / sum.orders) : null, discountCents: sees ? sum.discount : null, cashbackCents: sees ? sum.cashback : null,
    contributionCents: sees && access["finance.results"] ? sum.net - cost.ingredients - cost.fees - cost.couriers : null, contributionMissing: cost.missing, products: [...products.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "pt-BR")).slice(0, 8),
    combinations: tally([...perOrder.values()].filter(s => s.size > 1).map(s => [...s].sort((a, b) => a.localeCompare(b, "pt-BR")).join(" + ")), 2), changes: tally(changes, 2), extras: tally(changes.filter(c => c.startsWith("+ ")).map(c => c.slice(2)), 2), options: tally(changes.filter(c => !c.startsWith("+ ") && !c.startsWith("Sem ")), 2),
    rhythm: rhythmView(facts), peak: peakOf(slots), trend: facts ? changesOf(facts, sees) : null, recentCents: sees ? { last30: sum.last30, last90: sum.last90, last365: sum.last365 } : null,
    sources: sources.map(s => ({ ...s, name: sourceLabels[s.name as keyof typeof sourceLabels] })), methods, weekdays, hours, delivery: sum.delivery, pickup: sum.pickup, dineIn: sum.dinein, withBenefit: sum.benefits }
}
/** Current product names, and an order line's choices in words. */
async function menuNames() {
  const { items } = await currentMenu(), byId = new Map(items.map(i => [i.id, i]))
  const labels = new Map(items.flatMap(i => i.groups.flatMap(g => g.options.map(o => [o.id ?? "", o.label] as const))))
  return { product: (id: string | null) => id ? byId.get(id)?.name : undefined,
    changes: (choices: Record<string, string>) => Object.entries(choices).flatMap(([key, value]) => {
      const own = key.replace(/^@[^:]+:/, "")
      return own.startsWith("-") ? ["Sem " + own.slice(1).toLowerCase()] : own.startsWith("+") ? ["+ " + own.slice(1)] : own.startsWith("#") ? labels.get(own.slice(1)) ?? [] : [value]
    }) }
}
