import { Prisma } from "../../generated/prisma/client.ts"
import { financialDate } from "../../src/finance.ts"
import { defaultConfig, type CrmConfig } from "../../src/crm/model.ts"
import type { Definitions, OfferKind } from "../../src/crm/offers.ts"
import type { Access } from "../../src/permissions.ts"
import { db } from "../db.ts"

export class CrmError extends Error {}
/** Someone with more permission has to answer for it. The screens ask for that person's PIN. */
export class LimitError extends CrmError {}
export type Tx = Prisma.TransactionClient
export type By = { actor: string; deviceId: string }
export type Operator = By & { access: Access }
export const by = ({ actor, deviceId }: By) => ({ actor, deviceId })
export const machine: By = { actor: "sistema", deviceId: "sistema" }

export function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new CrmError(message)
}
export const text = (value: string) => value.trim().replace(/\s+/g, " ")
export const dayOf = (value: Date | null) => value?.toISOString().slice(0, 10) ?? null
export const date = (day: string | null | undefined) => day ? new Date(day) : null
export const today = () => financialDate(Date.now())
export const plusDays = (day: string, days: number) => new Date(Date.parse(day) + days * 86_400_000).toISOString().slice(0, 10)

/** São Paulo has been UTC-3 all year since 2019. */
export function clock(at = Date.now()) {
  const local = new Date(at - 3 * 3_600_000)
  return { day: local.toISOString().slice(0, 10), weekday: local.getUTCDay() || 7, minute: local.getUTCHours() * 60 + local.getUTCMinutes() }
}

/** One report over one state of the data. */
export const inSnapshot = <T>(work: (tx: Tx) => Promise<T>) => db.$transaction(work, { isolationLevel: "RepeatableRead", timeout: 60_000 })

const crmLock = 7_301_960
/**
 * Balances, coupon limits and budgets change one transaction at a time. Take it after the stock, shift and order locks
 * and no other lock after it, so two operations never wait for each other.
 */
export const lockCrm = (tx: Tx) => tx.$executeRaw`SELECT pg_advisory_xact_lock(${crmLock}::bigint)`

export async function config(tx: Tx | typeof db = db): Promise<CrmConfig & { version: number }> {
  const row = await tx.crmSettings.findUniqueOrThrow({ where: { id: 1 } })
  const values = row.values as Partial<CrmConfig>
  return { ...defaultConfig, ...values, rfm: { ...defaultConfig.rfm, ...values.rfm }, version: row.version }
}

export const record = (tx: Tx, who: By, action: string, target: string, detail = "", more: { customerId?: number; restricted?: boolean } = {}) =>
  tx.crmEvent.create({ data: { ...by(who), action, target: target.slice(0, 200), detail: detail.slice(0, 1000), ...more } })

/** The profile in use, whichever joined profile an order was made with. */
export async function rootOf(tx: Tx | typeof db, id: number) {
  const row = await tx.customer.findUnique({ where: { id }, select: { id: true, mergedIntoId: true } })
  return row ? row.mergedIntoId ?? row.id : null
}
/** The profile and the ones joined to it. Joining keeps this one level deep. */
export const family = async (tx: Tx | typeof db, id: number) =>
  (await tx.customer.findMany({ where: { OR: [{ id }, { mergedIntoId: id }] }, select: { id: true } })).map(r => r.id)

export type Live<K extends OfferKind = OfferKind> = { id: number; kind: K; name: string; version: number; campaignId: number | null; definition: Definitions[K] }
/** Offers switched on, with their published terms. Dates are left to whoever reads them. */
export async function liveOffers<K extends OfferKind>(tx: Tx | typeof db, kinds: K[]): Promise<Live<K>[]> {
  return tx.$queryRaw<Live<K>[]>`SELECT o.id, o.kind::text AS kind, o.name, o.version, o."campaignId", v.definition FROM "Offer" o
    JOIN "OfferVersion" v ON v."offerId" = o.id AND v.version = o.version WHERE o.status = 'active' AND o.kind::text = ANY(${kinds}) ORDER BY o.id`
}
export async function versionOf<K extends OfferKind>(tx: Tx, _kind: K, offerId: number, version: number): Promise<Definitions[K]> {
  const row = await tx.offerVersion.findUniqueOrThrow({ where: { offerId_version: { offerId, version } } })
  return row.definition as unknown as Definitions[K]
}
export const inPeriod = (d: object & { startsOn?: string; endsOn?: string }, day: string) => (!d.startsOn || d.startsOn <= day) && (!d.endsOn || d.endsOn >= day)

/** For a manager to look at. The key keeps one entry per case. */
export const flag = (tx: Tx, key: string, kind: string, detail: string, more: { customerId?: number; orderId?: string } = {}) =>
  tx.reviewItem.createMany({ data: [{ key, kind, detail: detail.slice(0, 500), ...more }], skipDuplicates: true })

/**
 * Finished purchases of identified customers: completed, not canceled, and settled with money or as a gift. `net` is what was
 * received minus refunds, in centavos. Joined profiles count as the one they were joined to. With ids, only theirs.
 */
export const buys = (ids: number[] | null) => Prisma.sql`buys AS (
  SELECT coalesce(c."mergedIntoId", c.id) AS customer, o.id, o."createdAt" AS at, (o."createdAt" AT TIME ZONE 'America/Sao_Paulo')::date AS day,
    o.source::text AS source, o."orderType" AS type, o.total, o.discount, o."feeDiscount", o.cashback, round(coalesce(m.net, 0) * 100)::int AS net
  FROM "Order" o JOIN "Customer" c ON c.id = o."customerId"
  LEFT JOIN (SELECT p."orderId", sum(p.amount - coalesce(r.refund, 0)) AS net FROM "Payment" p
    LEFT JOIN (SELECT "paymentId", sum(refund) AS refund FROM "OrderCorrection" WHERE "paymentId" IS NOT NULL GROUP BY 1) r ON r."paymentId" = p.id
    WHERE p."reversedAt" IS NULL AND p."orderId" IS NOT NULL ${ids ? Prisma.sql`AND p."orderId" IN (SELECT id FROM "Order" WHERE "customerId" = ANY(${ids}))` : Prisma.empty} GROUP BY 1) m ON m."orderId" = o.id
  WHERE o.status = 'completed' AND o."canceledAt" IS NULL ${ids ? Prisma.sql`AND o."customerId" = ANY(${ids})` : Prisma.empty}
    AND (coalesce(m.net, 0) > 0 OR o.total = 0 OR o."onlinePaid" OR EXISTS (SELECT FROM "Courtesy" g WHERE g."orderId" = o.id AND g."revokedAt" IS NULL)))`
