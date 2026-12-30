import { Prisma } from "../../generated/prisma/client.ts"
import type { CommissionRate } from "../../src/financial/reports.ts"
import { db } from "../db.ts"
import { br, check, date, dayOf, record, type Operator, type Tx } from "./common.ts"

// iFood's commission is an estimate for Rentabilidade. The DRE has its real bill, in Comissão de aplicativos, so it never goes there.

/** The rate in force on the São Paulo day the order was made, as `h`. Needs the order as `o`. */
export const rateJoin = Prisma.sql`LEFT JOIN LATERAL (SELECT f.percent, f.delivery FROM "ChannelFee" f WHERE f.source = o.source AND f."effectiveFrom" <= (o."createdAt" AT TIME ZONE 'America/Sao_Paulo')::date
  ORDER BY f."effectiveFrom" DESC, f.id DESC LIMIT 1) h ON true`
/** Whole centavos of one order, on what the customer paid and kept. Every report uses this, or they would not agree. Needs `o`, its delivery as `d` and rateJoin. */
export const commissionOf = (paid: Prisma.Sql, refunded: Prisma.Sql) => Prisma.sql`coalesce(round(greatest(${paid} - ${refunded}, 0) * h.percent
  * CASE WHEN h.delivery OR o.total <= 0 THEN 1 ELSE 1 - least(coalesce(d.fee, 0), o.total) / o.total END), 0)`
/** Sold through iFood before any rate was registered: unknown, never zero. */
export const uncharged = (paid: Prisma.Sql, refunded: Prisma.Sql) => Prisma.sql`(o.source = 'iFood' AND h.percent IS NULL AND ${paid} > ${refunded})`

/** The newest first. Of two with the same day, the first one counts. */
export async function commissionRates(tx: Tx | typeof db = db): Promise<CommissionRate[]> {
  return (await tx.channelFee.findMany({ where: { source: "iFood" }, orderBy: [{ effectiveFrom: "desc" }, { id: "desc" }] }))
    .map(r => ({ id: r.id, percent: r.percent.toNumber() / 100, delivery: r.delivery, from: dayOf(r.effectiveFrom), actor: r.actor, at: r.createdAt.toISOString() }))
}

/** `basis` is hundredths of a percent: 1250 is 12,5%. */
export async function saveCommission(tx: Tx, who: Operator, input: { basis: number; delivery: boolean; from: string }) {
  // One at a time, or two people could each think theirs is the last.
  await tx.$executeRaw`LOCK TABLE "ChannelFee" IN SHARE ROW EXCLUSIVE MODE`
  const same = (await commissionRates(tx)).find(r => r.from === input.from)
  check(!same || Math.round(same.percent * 10_000) !== input.basis || same.delivery !== input.delivery, "Esta comissão já está cadastrada.")
  await tx.channelFee.create({ data: { source: "iFood", percent: input.basis / 100, delivery: input.delivery, effectiveFrom: date(input.from), actor: who.actor } })
  await record(tx, who, "Comissão do iFood", (input.basis / 100).toLocaleString("pt-BR") + "%", `Desde ${br(input.from)}, ${input.delivery ? "com" : "sem"} a taxa de entrega`)
}
