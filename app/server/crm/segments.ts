import { Prisma } from "../../generated/prisma/client.ts"
import type { SegmentRow } from "../../src/crm/model.ts"
import { complete, type SegmentRules, type Test } from "../../src/crm/segments.ts"
import { normalize } from "../../src/search.ts"
import { db } from "../db.ts"
import { currentMenu } from "../menu.ts"
import { rhythmOf, spendsLess } from "../../src/crm/rhythm.ts"
import { rhythmFacts } from "./rhythm.ts"
import { buys, check, family, record, text, today, type Operator, type Tx } from "./common.ts"

type Sql = Prisma.Sql
const yes = Prisma.sql`true`
/** A total over recent purchases. Someone without any counts as zero, without reading every purchase for every customer. */
const recent = (total: Sql, since: Sql, min?: number, max?: number) => {
  const zero = (min ?? 0) <= 0 && (max ?? 0) >= 0
  const found = (keep: Sql) => Prisma.sql`(SELECT b.customer FROM buys b WHERE true ${since} GROUP BY 1 HAVING ${keep})`
  return zero ? Prisma.sql`c.id NOT IN ${found(Prisma.sql`NOT ${range(total, min, max)}`)}` : Prisma.sql`c.id IN ${found(range(total, min, max))}`
}
const range = (value: Sql, min?: number, max?: number) => Prisma.sql`(${min === undefined ? yes : Prisma.sql`${value} >= ${min}`} AND ${max === undefined ? yes : Prisma.sql`${value} <= ${max}`})`

/** Read once for a whole segment, and only when one of its tests needs it. */
type Facts = { rows?: ReturnType<typeof rhythmFacts> }
/** One test as a condition on "Customer" c with its totals s. Values always travel as parameters. */
async function condition(tx: Tx | typeof db, t: Test, day: string, ids: number[] | null, facts: Facts): Promise<Sql> {
  const since = "days" in t && t.days ? Prisma.sql`AND b.day > ${day}::date - ${t.days}::int` : Prisma.empty
  const bought = (where: Sql) => Prisma.sql`c.id IN (SELECT b.customer FROM buys b WHERE ${where} ${since})`
  const lines = (ids: string[]) => Prisma.sql`c.id IN (SELECT b.customer FROM buys b JOIN "OrderLine" l ON l."orderId" = b.id WHERE l."productId" = ANY(${ids}) ${since})`
  const lots = (currency: string, min: number, expiring?: number) => Prisma.sql`c.id IN (SELECT e."customerId" FROM "WalletEntry" e LEFT JOIN (SELECT "lotId", sum(amount) AS taken FROM "WalletSplit" GROUP BY 1) x ON x."lotId" = e.id
    WHERE e.currency = ${currency}::"Currency" AND e.amount > 0 AND e."availableAt" <= ${new Date()} AND (e."expiresOn" IS NULL OR e."expiresOn" >= ${day}::date)
      ${expiring ? Prisma.sql`AND e."expiresOn" <= ${day}::date + ${expiring}::int` : Prisma.empty} GROUP BY 1 HAVING sum(e.amount - coalesce(x.taken, 0)) >= ${Math.max(1, min)})`
  const build = async (): Promise<Sql> => {
    switch (t.field) {
      case "registered": return Prisma.sql`c."registeredAt" >= (${day}::date - ${t.days}::int)::timestamp AT TIME ZONE 'America/Sao_Paulo'`
      case "purchases": return t.days ? recent(Prisma.sql`count(*)`, since, t.min, t.max) : range(Prisma.sql`coalesce(s.orders, 0)`, t.min, t.max)
      case "spent": return t.days ? recent(Prisma.sql`sum(b.net)`, since, t.min, t.max) : range(Prisma.sql`coalesce(s.net, 0)`, t.min, t.max)
      case "ticket": return Prisma.sql`s.orders > 0 AND ${range(Prisma.sql`s.net / s.orders`, t.min, t.max)}`
      case "last": return Prisma.sql`s.last IS NOT NULL AND ${range(Prisma.sql`${day}::date - s.last`, t.min, t.max)}`
      case "first": return Prisma.sql`s.first IS NOT NULL AND ${range(Prisma.sql`${day}::date - s.first`, t.min, t.max)}`
      case "visited": return Prisma.sql`c.id IN (SELECT b.customer FROM buys b WHERE ${range(Prisma.sql`${day}::date - b.day`, t.min, t.max)})`
      case "rhythm": case "spendsLess": {
        // The rules live in one place, so the list, the figures and the profile never disagree.
        const found = (await (facts.rows ??= rhythmFacts(tx, ids, day))).filter(f => t.field === "rhythm" ? t.in.includes(rhythmOf(f)) : spendsLess(f))
        return Prisma.sql`c.id = ANY(${found.map(f => f.id)})`
      }
      case "recovered": return Prisma.sql`c.id IN (SELECT g.customer FROM (SELECT customer, day, day - lag(day) OVER (PARTITION BY customer ORDER BY at) AS gap FROM buys) g WHERE g.gap >= ${t.gap} AND g.day > ${day}::date - ${t.days}::int)`
      case "product": return lines(t.in)
      case "category": { const { items } = await currentMenu(tx as Tx); return lines(items.filter(i => t.in.includes(i.category)).map(i => i.id)) }
      case "source": return bought(Prisma.sql`b.source = ANY(${t.in})`)
      case "type": return bought(Prisma.sql`b.type = ANY(${t.in})`)
      case "method": return bought(Prisma.sql`EXISTS (SELECT FROM "Payment" p WHERE p."orderId" = b.id AND p."reversedAt" IS NULL AND p.method = ANY(${t.in}))`)
      case "area": return bought(Prisma.sql`EXISTS (SELECT FROM "Delivery" d WHERE d."orderId" = b.id AND coalesce(d."areaId", 'default') = ANY(${t.in}))`)
      case "tier": return Prisma.sql`(SELECT e.tier FROM "TierEntry" e WHERE e."customerId" = c.id ORDER BY e.id DESC LIMIT 1) = ANY(${t.in})`
      case "tag": return Prisma.sql`EXISTS (SELECT FROM "CustomerTag" g WHERE g."customerId" = c.id AND g."tagId" = ANY(${t.in}))`
      case "consent": return Prisma.sql`EXISTS (SELECT FROM (SELECT DISTINCT ON (channel) channel, granted FROM "Consent" WHERE "customerId" = c.id ORDER BY channel, id DESC) k WHERE k.granted AND k.channel = ANY(${t.in}))`
      case "birthday": return Prisma.sql`c."birthMonth" = ${Number(day.slice(5, 7))}`
      case "points": return lots("points", t.min ?? 1, t.expiring)
      case "cashback": return lots("cashback", t.min ?? 1, t.expiring)
      case "reward": return Prisma.sql`EXISTS (SELECT FROM "RewardGrant" g WHERE g."customerId" = c.id AND g."canceledAt" IS NULL AND (g."expiresOn" IS NULL OR g."expiresOn" >= ${day}::date) ${t.expiring ? Prisma.sql`AND g."expiresOn" <= ${day}::date + ${t.expiring}::int` : Prisma.empty} AND NOT EXISTS (SELECT FROM "BenefitUse" u WHERE u."grantId" = g.id AND u.state <> 'released'))`
      case "coupon": return Prisma.sql`EXISTS (SELECT FROM "Coupon" k WHERE k."customerId" = c.id AND k.status = 'active' AND (k."startsOn" IS NULL OR k."startsOn" <= ${day}::date) AND (k."endsOn" IS NULL OR k."endsOn" >= ${day}::date)
        AND (SELECT count(*) FROM "BenefitUse" u WHERE u."couponId" = k.id AND u.state <> 'released') < coalesce(k."maxUses", 2147483647))`
      case "enrolled": return Prisma.sql`c."enrolledAt" IS NOT NULL`
    }
  }
  const sql = await build()
  return t.not ? Prisma.sql`NOT coalesce((${sql}), false)` : Prisma.sql`(${sql})`
}
async function where(tx: Tx | typeof db, rules: SegmentRules, day: string, ids: number[] | null, facts: Facts = {}) {
  const groups: Sql[] = []
  for (const g of rules.groups) if (g.items.length) {
    const parts: Sql[] = []
    for (const t of g.items) parts.push(await condition(tx, t, day, ids, facts))
    groups.push(Prisma.sql`(${Prisma.join(parts, g.all ? " AND " : " OR ")})`)
  }
  return groups.length ? Prisma.join(groups, rules.all ? " AND " : " OR ") : Prisma.sql`false`
}

/** Customers matching the rules now. Joined, archived and anonymized profiles never match. With `only`, just that one is read. */
export async function membersOf(tx: Tx | typeof db, rules: SegmentRules, only?: number, day = today()): Promise<number[]> {
  const ids = only === undefined ? null : await family(tx, only)
  const rows = await tx.$queryRaw<{ id: number }[]>`WITH ${buys(ids)}, s AS (SELECT customer, count(*)::int AS orders, sum(net)::bigint AS net, max(day) AS last, min(day) AS first FROM buys GROUP BY 1)
    SELECT c.id FROM "Customer" c LEFT JOIN s ON s.customer = c.id
    WHERE c."mergedIntoId" IS NULL AND c."anonymizedAt" IS NULL AND c.status <> 'archived' ${only === undefined ? Prisma.empty : Prisma.sql`AND c.id = ${only}`} AND (${await where(tx, rules, day, ids)}) ORDER BY c.id`
  return rows.map(r => r.id)
}
/** How many match each set of rules, in one reading of the purchases. */
export async function countMembers(tx: Tx | typeof db, list: SegmentRules[], day = today()): Promise<number[]> {
  const facts: Facts = {}, each: Sql[] = []
  for (const rules of list) each.push(Prisma.sql`count(*) FILTER (WHERE ${await where(tx, rules, day, null, facts)})::int`)
  const [row] = await tx.$queryRaw<{ counts: number[] }[]>`WITH ${buys(null)}, s AS (SELECT customer, count(*)::int AS orders, sum(net)::bigint AS net, max(day) AS last, min(day) AS first FROM buys GROUP BY 1)
    SELECT ARRAY[${Prisma.join(each)}] AS counts FROM "Customer" c LEFT JOIN s ON s.customer = c.id WHERE c."mergedIntoId" IS NULL AND c."anonymizedAt" IS NULL AND c.status <> 'archived'`
  return row.counts
}
export async function segmentMembers(tx: Tx | typeof db, id: number, only?: number) {
  const segment = await tx.segment.findUnique({ where: { id } })
  if (!segment || segment.archivedAt) return []
  if (segment.dynamic) return membersOf(tx, segment.rules as unknown as SegmentRules, only)
  return (await tx.segmentMember.findMany({ where: { segmentId: id, customerId: only, customer: { mergedIntoId: null, anonymizedAt: null, status: { not: "archived" } } }, orderBy: { customerId: "asc" }, select: { customerId: true } })).map(r => r.customerId)
}
/** Which of these segments one customer is in, for a sale in progress. */
export async function segmentsOf(tx: Tx, customerId: number, ids: number[]) {
  const found: number[] = []
  for (const id of new Set(ids)) if ((await segmentMembers(tx, id, customerId)).length) found.push(id)
  return found
}

export async function segmentList(): Promise<SegmentRow[]> {
  const rows = await db.segment.findMany({ orderBy: { nameKey: "asc" } })
  const result: SegmentRow[] = []
  for (const { id, name, dynamic, rules, archivedAt, version } of rows)
    result.push({ id, name, dynamic, rules: rules as unknown as SegmentRules | null, archived: !!archivedAt, version, count: archivedAt ? 0 : (await segmentMembers(db, id)).length })
  return result
}

export async function saveSegment(tx: Tx, who: Operator, body: { id?: number; version?: number; name: string; rules: SegmentRules | null }) {
  const name = text(body.name), nameKey = normalize(name)
  check(name, "Dê um nome ao segmento.")
  if (body.rules) check(complete(body.rules), "Complete as condições do segmento.")
  check(!await tx.segment.count({ where: { nameKey, id: { not: body.id } } }), "Já existe um segmento com este nome.")
  const rules = body.rules ? body.rules as unknown as Prisma.InputJsonObject : Prisma.DbNull
  if (body.id === undefined) {
    const { id } = await tx.segment.create({ data: { name, nameKey, dynamic: !!body.rules, rules } })
    await record(tx, who, "Segmento criado", name, body.rules ? "Automático" : "Lista fixa")
    return id
  }
  const { count } = await tx.segment.updateMany({ where: { id: body.id, version: body.version, dynamic: !!body.rules }, data: { name, nameKey, rules, version: { increment: 1 } } })
  check(count, "O segmento mudou em outra tela. Reabra.")
  await record(tx, who, "Segmento alterado", name)
  return body.id
}
export async function archiveSegment(tx: Tx, who: Operator, body: { id: number; version: number; archived: boolean }) {
  const row = await tx.segment.findUnique({ where: { id: body.id } })
  check(row && row.version === body.version, "O segmento mudou em outra tela. Reabra.")
  if (body.archived) {
    const used = await tx.$queryRaw<{ name: string }[]>`SELECT o.name FROM "Offer" o JOIN "OfferVersion" v ON v."offerId" = o.id AND v.version = o.version WHERE o.status = 'active'
      AND jsonb_path_exists(v.definition, '$.**.items[*] ? (@.kind == "segment" && @.in[*] == $id)', jsonb_build_object('id', ${body.id}::int)) LIMIT 1`
    check(!used.length, `A oferta “${used[0]?.name}” usa este segmento. Pause a oferta antes.`)
  }
  await tx.segment.update({ where: { id: row.id }, data: { archivedAt: body.archived ? new Date() : null, version: { increment: 1 } } })
  await record(tx, who, body.archived ? "Segmento arquivado" : "Segmento reativado", row.name)
}
export async function setMembers(tx: Tx, who: Operator, body: { id: number; add: number[]; remove: number[] }) {
  const row = await tx.segment.findUnique({ where: { id: body.id } })
  check(row && !row.dynamic && !row.archivedAt, "Só listas fixas recebem clientes à mão.")
  await tx.segmentMember.deleteMany({ where: { segmentId: row.id, customerId: { in: body.remove } } })
  const valid = await tx.customer.findMany({ where: { id: { in: body.add }, mergedIntoId: null, anonymizedAt: null }, select: { id: true } })
  await tx.segmentMember.createMany({ data: valid.map(c => ({ segmentId: row.id, customerId: c.id })), skipDuplicates: true })
  await record(tx, who, "Lista de clientes alterada", row.name, `${valid.length} incluídos · ${body.remove.length} retirados`)
}
