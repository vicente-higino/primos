import type { Balance } from "../../src/crm/model.ts"
import { check, date, dayOf, machine, plusDays, rootOf, today, type By, type Tx } from "./common.ts"
import { db } from "../db.ts"

/*
 * Points, cashback and stamps in one append-only ledger, never mixed. A positive row is a lot. A negative one says, in
 * WalletSplit, which lots it took from, the earliest expiry first. What it could not take is a debt that the next lots pay:
 * it happens when points already spent have to go back after a refund. Call lockCrm before writing.
 */
type Currency = "points" | "cashback" | "stamps"
type Source = { customerId: number; currency: Currency; offerId: number; offerVersion: number; orderId?: string; sourceId?: number; reason?: string; key: string }
export type Lot = { id: number; offerId: number; offerVersion: number; orderId: string | null; left: number; availableAt: Date; expiresOn: Date | null }

export const lotsOf = (tx: Tx | typeof db, customerId: number, currency: Currency) => tx.$queryRaw<Lot[]>`
  SELECT e.id, e."offerId", e."offerVersion", e."orderId", (e.amount - coalesce(s.taken, 0))::int AS left, e."availableAt", e."expiresOn" FROM "WalletEntry" e
  LEFT JOIN LATERAL (SELECT sum(amount) AS taken FROM "WalletSplit" WHERE "lotId" = e.id) s ON true
  WHERE e."customerId" = ${customerId} AND e.currency = ${currency}::"Currency" AND e.amount > coalesce(s.taken, 0) AND e.amount > 0
  ORDER BY e."expiresOn" NULLS LAST, e.id`
export const debtsOf = (tx: Tx | typeof db, customerId: number, currency: Currency, offerId?: number) => tx.$queryRaw<{ id: number; open: number; offerId: number; offerVersion: number }[]>`
  SELECT e.id, e."offerId", e."offerVersion", (-e.amount - coalesce(s.covered, 0))::int AS open FROM "WalletEntry" e
  LEFT JOIN LATERAL (SELECT sum(amount) AS covered FROM "WalletSplit" WHERE "outId" = e.id) s ON true
  WHERE e."customerId" = ${customerId} AND e.currency = ${currency}::"Currency" AND e.amount < 0 AND -e.amount > coalesce(s.covered, 0) AND (${offerId ?? null}::int IS NULL OR e."offerId" = ${offerId ?? null}) ORDER BY e.id`
const usable = (lot: Lot, now = new Date(), day = today()) => lot.availableAt <= now && (!lot.expiresOn || dayOf(lot.expiresOn)! >= day)
const dead = (lot: Lot, day = today()) => !!lot.expiresOn && dayOf(lot.expiresOn)! < day
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)

export async function balance(tx: Tx | typeof db, customerId: number, currency: Currency, offerId?: number): Promise<Balance> {
  const lots = (await lotsOf(tx, customerId, currency)).filter(l => offerId === undefined || l.offerId === offerId), day = today(), now = new Date()
  const ready = lots.filter(l => usable(l, now, day)), next = ready.find(l => l.expiresOn)
  const debts = await debtsOf(tx, customerId, currency, offerId)
  const held = currency === "stamps" ? null : await tx.benefitUse.aggregate({ where: { customerId, state: "reserved", ...(currency === "points" ? { points: { gt: 0 } } : { kind: "cashback" }) }, _sum: { points: true, itemCents: true } })
  return { available: sum(ready.map(l => l.left)), pending: sum(lots.filter(l => l.availableAt > now && !dead(l, day)).map(l => l.left)), debt: sum(debts.map(d => d.open)),
    reserved: (currency === "points" ? held?._sum.points : held?._sum.itemCents) ?? 0,
    expiring: next ? { on: dayOf(next.expiresOn)!, amount: sum(ready.filter(l => +(l.expiresOn ?? 0) === +next.expiresOn!).map(l => l.left)) } : null }
}

/** A new lot. It first pays what the customer still owes from points spent before a refund. */
export async function give(tx: Tx, source: Source & { kind: string; amount: number; availableAt?: Date; expiresOn?: string | null; reversesId?: number }, who: By = machine) {
  const { availableAt, expiresOn, amount, ...data } = source
  if (amount <= 0 || await tx.walletEntry.count({ where: { key: source.key } })) return null
  const entry = await tx.walletEntry.create({ data: { ...data, amount, actor: who.actor, deviceId: who.deviceId, ...(availableAt ? { availableAt } : {}), expiresOn: date(expiresOn) } })
  let left = amount
  for (const debt of await debtsOf(tx, source.customerId, source.currency, source.currency === "stamps" ? source.offerId : undefined)) {
    const part = Math.min(left, debt.open)
    if (!part) break
    await tx.walletSplit.create({ data: { outId: debt.id, lotId: entry.id, amount: part } })
    left -= part
  }
  return entry.id
}

/**
 * Takes from the lots. Redeeming needs lots that can be used now and refuses otherwise. A reversal takes this order's
 * own lots first, then any other, and leaves the rest as a debt that everyone can see.
 */
export async function take(tx: Tx, source: Source & { kind: "redeem" | "reversal" | "adjustment" | "transfer" | "expire"; amount: number; own?: string; lotId?: number; reversesId?: number }, who: By = machine) {
  const { amount, own, lotId, ...data } = source
  if (amount <= 0 || await tx.walletEntry.count({ where: { key: source.key } })) return null
  let lots = await lotsOf(tx, source.customerId, source.currency)
  if (source.currency === "stamps") lots = lots.filter(l => l.offerId === source.offerId)
  if (lotId !== undefined) lots = lots.filter(l => l.id === lotId)
  else if (source.kind === "redeem") lots = lots.filter(l => usable(l))
  else lots = [...lots.filter(l => own && l.orderId === own), ...lots.filter(l => !own || l.orderId !== own)].filter(l => source.kind === "transfer" || !dead(l))
  const short = amount - sum(lots.map(l => l.left))
  if (short > 0 && source.kind !== "reversal") check(false, source.currency === "cashback" ? "Cashback insuficiente. Confira o saldo." : source.currency === "points" ? "Pontos insuficientes. Confira o saldo." : "Selos insuficientes.")
  const entry = await tx.walletEntry.create({ data: { ...data, amount: -amount, actor: who.actor, deviceId: who.deviceId } })
  let left = amount
  for (const lot of lots) {
    const part = Math.min(left, lot.left)
    if (!part) break
    await tx.walletSplit.create({ data: { outId: entry.id, lotId: lot.id, amount: part } })
    left -= part
  }
  return entry.id
}

/** What orders gave back keeps its first expiry. If that has passed, it stays valid for a week. */
export const returnedDays = 7
/** Gives back up to `amount` of what an order redeemed, the last taken first. Each redemption is returned at most once. */
export async function restore(tx: Tx, orderId: string, currency: "points" | "cashback", amount: number, reason: string, who: By) {
  const rows = await tx.walletEntry.findMany({ where: { orderId, currency, kind: "redeem" }, orderBy: { id: "desc" }, include: { takes: { include: { lot: { select: { expiresOn: true } } } } } })
  for (const row of rows) {
    if (amount <= 0) return
    const back = await tx.walletEntry.findMany({ where: { reversesId: row.id, kind: "restore" }, select: { amount: true } })
    let skip = sum(back.map(b => b.amount)), n = back.length
    const splits = row.takes.sort((a, b) => (b.lot.expiresOn ? +b.lot.expiresOn : Infinity) - (a.lot.expiresOn ? +a.lot.expiresOn : Infinity) || b.lotId - a.lotId)
    for (const split of splits) {
      const free = split.amount - Math.min(skip, split.amount)
      skip = Math.max(0, skip - split.amount)
      const part = Math.min(free, amount)
      if (!part) continue
      const first = dayOf(split.lot.expiresOn)
      await give(tx, { customerId: (await rootOf(tx, row.customerId))!, currency, offerId: row.offerId, offerVersion: row.offerVersion, orderId, sourceId: row.sourceId ?? undefined, reversesId: row.id, kind: "restore", amount: part, reason,
        expiresOn: first && first < today() ? plusDays(today(), returnedDays) : first, key: `restore:${row.id}:${n++}` }, who)
      amount -= part
    }
  }
}

/** How much of what an order earned in one program expired without being used. */
export async function expiredOf(tx: Tx, orderId: string, offerId: number) {
  const { _sum } = await tx.walletSplit.aggregate({ where: { out: { kind: "expire" }, lot: { orderId, offerId, kind: "earn" } }, _sum: { amount: true } })
  return _sum.amount ?? 0
}

/** Writes off lots past their day. The key names the lot, so running it again, or twice at once, changes nothing. */
export async function expire(tx: Tx, customerId: number | null = null, limit = 500) {
  // Only lots with something left: used up ones would fill every batch for ever.
  const found = await tx.$queryRaw<{ id: number; customerId: number; currency: Currency; offerId: number; offerVersion: number; left: number }[]>`SELECT e.id, e."customerId", e.currency::text AS currency, e."offerId", e."offerVersion", (e.amount - coalesce(s.taken, 0))::int AS left FROM "WalletEntry" e
    LEFT JOIN LATERAL (SELECT sum(amount) AS taken FROM "WalletSplit" WHERE "lotId" = e.id) s ON true
    WHERE e.amount > 0 AND e."expiresOn" < ${today()}::date AND e.amount > coalesce(s.taken, 0) AND (${customerId}::int IS NULL OR e."customerId" = ${customerId}) ORDER BY e.id LIMIT ${limit}`
  let count = 0
  for (const lot of found) {
    if (await take(tx, { customerId: lot.customerId, currency: lot.currency, offerId: lot.offerId, offerVersion: lot.offerVersion, kind: "expire", amount: lot.left, lotId: lot.id, key: "expire:" + lot.id })) count++
  }
  return count
}
