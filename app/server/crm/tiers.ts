import { Prisma } from "../../generated/prisma/client.ts"
import type { TierView } from "../../src/crm/model.ts"
import type { Tier, TierProgram } from "../../src/crm/offers.ts"
import { buys, check, date, dayOf, family, liveOffers, machine, plusDays, record, today, type Live, type Operator, type Tx } from "./common.ts"
import { db } from "../db.ts"

export const tierProgram = async (tx: Tx | typeof db): Promise<Live<"tiers"> | null> => (await liveOffers(tx, ["tiers"]))[0] ?? null
const current = (tx: Tx | typeof db, customerId: number) => tx.tierEntry.findFirst({ where: { customerId }, orderBy: { id: "desc" } })

const since = (p: TierProgram, day: string) => p.period === "always" ? "2000-01-01" : p.period === "days" ? plusDays(day, 1 - p.days) : p.period === "month" ? day.slice(0, 8) + "01" : day.slice(0, 5) + "01-01"
async function progress(tx: Tx | typeof db, p: TierProgram, customerId: number, day: string) {
  const ids = await family(tx, customerId)
  const [row] = await tx.$queryRaw<{ orders: number; spent: number }[]>`WITH ${buys(ids)} SELECT count(*)::int AS orders, coalesce(sum(net), 0)::float8 AS spent FROM buys WHERE day BETWEEN ${since(p, day)}::date AND ${day}::date`
  return row
}
/** Highest level whose requirements are all met. Levels go from the lowest to the highest. */
export const levelFor = (levels: Tier[], got: { orders: number; spent: number }) => levels.findLastIndex(l => got.orders >= l.orders && got.spent >= l.spentCents)

/**
 * Moves a customer up at once. Going down waits for the grace period, counted from the first review that found the
 * customer short, and never happens while a manager's own choice holds.
 */
export async function reviewTier(tx: Tx, customerId: number, program?: Live<"tiers"> | null, day = today()) {
  const live = program === undefined ? await tierProgram(tx) : program
  if (!live) return null
  const { levels, graceDays } = live.definition
  const row = await current(tx, customerId), held = row?.heldUntil && dayOf(row.heldUntil)! >= day
  const now = levels.findIndex(l => l.id === row?.tier), next = levelFor(levels, await progress(tx, live.definition, customerId, day))
  if (held || next === now) {
    if (row?.lapsedOn && next >= now) await tx.tierEntry.update({ where: { id: row.id }, data: { lapsedOn: null } })
    return null
  }
  if (next < now && row) {
    if (!row.lapsedOn && graceDays > 0) { await tx.tierEntry.update({ where: { id: row.id }, data: { lapsedOn: date(day) } }); return null }
    if (row.lapsedOn && plusDays(dayOf(row.lapsedOn)!, graceDays) > day) return null
  }
  const level = levels[next]
  await tx.tierEntry.create({ data: { customerId, offerId: live.id, tier: level?.id ?? null, name: level?.name ?? "", reason: next > now ? "Atingiu os requisitos" : "Deixou de atingir os requisitos", actor: machine.actor } })
  return level?.name ?? null
}
export async function setTier(tx: Tx, who: Operator, body: { customerId: number; tier: string | null; until: string | null; reason: string }) {
  const live = await tierProgram(tx), level = live?.definition.levels.find(l => l.id === body.tier)
  check(live && (body.tier === null || level), "Este nível não está em uso.")
  check(body.reason.trim(), "Informe o motivo.")
  check(!body.until || body.until >= today(), "Escolha uma data futura.")
  await tx.tierEntry.create({ data: { customerId: body.customerId, offerId: live.id, tier: level?.id ?? null, name: level?.name ?? "", heldUntil: date(body.until), reason: body.reason.trim(), actor: who.actor } })
  await record(tx, who, "Nível definido à mão", "Cliente #" + body.customerId, `${level?.name ?? "Sem nível"} · ${body.reason.trim()}`, { customerId: body.customerId })
}
export async function tierView(tx: Tx | typeof db, customerId: number): Promise<TierView> {
  const live = await tierProgram(tx)
  if (!live) return null
  const { levels, graceDays } = live.definition, row = await current(tx, customerId), at = levels.findIndex(l => l.id === row?.tier), got = await progress(tx, live.definition, customerId, today()), next = levels[at + 1], level = levels[at]
  return { id: level?.id ?? "", name: level?.name ?? "", tone: level?.tone ?? "neutral", benefits: level?.benefits ?? "", spentCents: got.spent, orders: got.orders, heldUntil: dayOf(row?.heldUntil ?? null), lapsesOn: row?.lapsedOn ? plusDays(dayOf(row.lapsedOn)!, graceDays) : null,
    next: next ? { name: next.name, spentCents: Math.max(0, next.spentCents - got.spent), orders: Math.max(0, next.orders - got.orders) } : null }
}
export async function tierOf(tx: Tx, customerId: number, live: Live<"tiers"> | null) {
  const row = live && await current(tx, customerId)
  return live?.definition.levels.find(l => l.id === row?.tier) ?? null
}
/** Whose tier the daily review would change: another level reached, a lapse to start, end or act on. The others are left alone. */
export async function toReview(program: Live<"tiers">, day = today()) {
  const { levels } = program.definition, sum = (field: "orders" | "spent") => Prisma.sql`coalesce(got.${Prisma.raw(field)}, 0)`
  const reached = Prisma.sql`CASE ${Prisma.join(levels.map((l, i) => Prisma.sql`WHEN ${sum("orders")} >= ${l.orders} AND ${sum("spent")} >= ${l.spentCents} THEN ${i + 1}::int`).reverse(), " ")} ELSE 0 END`
  const held = Prisma.sql`coalesce(array_position(${levels.map(l => l.id)}::text[], h.tier), 0)`
  const rows = await db.$queryRaw<{ id: number }[]>`WITH ${buys(null)}, got AS (SELECT customer, count(*) AS orders, sum(net) AS spent FROM buys WHERE day BETWEEN ${since(program.definition, day)}::date AND ${day}::date GROUP BY 1),
    held AS (SELECT DISTINCT ON ("customerId") "customerId", tier, "heldUntil", "lapsedOn" FROM "TierEntry" ORDER BY "customerId", id DESC)
    SELECT c.id FROM "Customer" c LEFT JOIN got ON got.customer = c.id LEFT JOIN held h ON h."customerId" = c.id WHERE c."mergedIntoId" IS NULL AND c."anonymizedAt" IS NULL AND (h."heldUntil" IS NULL OR h."heldUntil" < ${day}::date)
      AND (${reached} > ${held} OR (${reached} < ${held} AND (h."lapsedOn" IS NULL OR h."lapsedOn" + ${program.definition.graceDays}::int <= ${day}::date)) OR (${reached} = ${held} AND h."lapsedOn" IS NOT NULL)) ORDER BY c.id`
  return rows.map(r => r.id)
}
