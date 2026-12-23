import { randomInt } from "node:crypto"
import { Prisma } from "../../generated/prisma/client.ts"
import type { CouponRow } from "../../src/crm/model.ts"
import { db } from "../db.ts"
import { check, date, dayOf, record, text, today, type By, type Operator, type Tx } from "./common.ts"
import { normalizeCode } from "./pricing.ts"

// Without letters and numbers that look alike, for codes read aloud or typed from paper.
const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
export const randomCode = (prefix = "", length = 8) => prefix + Array.from({ length }, () => alphabet[randomInt(alphabet.length)]).join("")

type Terms = { offerId: number; customerId?: number | null; segmentId?: number | null; startsOn?: string | null; endsOn?: string | null; maxUses?: number | null; perCustomer?: number | null; perDay?: number | null; minCents?: number | null; maxDiscountCents?: number | null }
const data = (t: Terms) => ({ offerId: t.offerId, customerId: t.customerId, segmentId: t.segmentId, maxUses: t.maxUses, perCustomer: t.perCustomer, perDay: t.perDay, minCents: t.minCents, maxDiscountCents: t.maxDiscountCents, startsOn: date(t.startsOn), endsOn: date(t.endsOn) })
async function offerFor(tx: Tx, id: number) {
  const offer = await tx.offer.findUnique({ where: { id }, include: { versions: { orderBy: { version: "desc" }, take: 1 } } })
  check(offer?.kind === "promotion" && offer.version > 0, "Publique a promoção antes de criar cupons.")
  check((offer.versions[0].definition as { trigger?: string }).trigger === "code", "Esta promoção não usa cupom.")
  return offer
}

/** One personal, single-use code. The key keeps a repeated event from issuing another. */
export async function issueCoupon(tx: Tx, c: { offerId: number; customerId: number; startsOn?: string; endsOn: string; source: string; key: string; orderId?: string | null }, who: By) {
  const { startsOn, endsOn, ...rest } = c
  await tx.coupon.createMany({ data: [{ ...rest, code: randomCode(), startsOn: date(startsOn), endsOn: date(endsOn), maxUses: 1, perCustomer: 1, actor: who.actor }], skipDuplicates: true })
}

export async function createCoupons(tx: Tx, who: Operator, body: Terms & { code?: string; count: number; prefix: string; batch: string }) {
  const offer = await offerFor(tx, body.offerId), { code: typed, count, prefix, batch: name, ...terms } = body
  check(!terms.startsOn || !terms.endsOn || terms.endsOn >= terms.startsOn, "O fim vem antes do início.")
  check(!terms.endsOn || terms.endsOn >= today(), "Escolha um vencimento futuro.")
  if (terms.customerId) check(await tx.customer.count({ where: { id: terms.customerId, mergedIntoId: null } }), "Cliente não encontrado.")
  if (typed) {
    const code = normalizeCode(typed)
    check(/^[A-Z0-9]{3,32}$/.test(code), "Use de 3 a 32 letras e números no código.")
    check(!await tx.coupon.count({ where: { code } }), "Este código já existe.")
    await tx.coupon.create({ data: { ...data(terms), code, source: "manual", actor: who.actor } })
    await record(tx, who, "Cupom criado", code, offer.name)
    return code
  }
  const start = normalizeCode(prefix), batch = text(name) || `${offer.name} · ${today().split("-").reverse().join("/")}`
  check(/^[A-Z0-9]{0,8}$/.test(start), "Use até 8 letras e números no prefixo.")
  let made = 0
  // A clash with an existing code is as good as impossible, but it must never pass silently.
  for (let round = 0; made < count && round < 5; round++)
    made += (await tx.coupon.createMany({ skipDuplicates: true, data: Array.from({ length: count - made }, () => ({ ...data(terms), maxUses: 1, code: randomCode(start), batch, source: "batch", actor: who.actor })) })).count
  check(made === count, "Não foi possível gerar todos os códigos. Tente novamente.")
  await record(tx, who, "Cupons gerados", batch, `${count} códigos · ${offer.name}`)
  return batch
}
export async function changeCoupon(tx: Tx, who: Operator, body: { id?: number; batch?: string; status: "active" | "paused" | "canceled" }) {
  check(body.id || body.batch, "Escolha os cupons.")
  const where = { ...(body.id ? { id: body.id } : { batch: body.batch }), status: { not: "canceled" as const } }
  const { count } = await tx.coupon.updateMany({ where, data: { status: body.status } })
  check(count, "Cupom cancelado não volta a valer.")
  await record(tx, who, { active: "Cupom reativado", paused: "Cupom pausado", canceled: "Cupom cancelado" }[body.status], body.batch ?? "Cupom #" + body.id, count > 1 ? count + " códigos" : "")
}

export const couponPageSize = 50
type Filter = { search?: string; offerId?: number; batch?: string; status?: string; customerId?: number }
export async function couponPage(f: Filter, offset = 0, limit = couponPageSize): Promise<{ rows: CouponRow[]; more: boolean; batches: { name: string; count: number }[] }> {
  const code = f.search ? normalizeCode(f.search).replace(/[%_\\]/g, "") : "", day = today()
  const rows = await db.$queryRaw<(Omit<CouponRow, "startsOn" | "endsOn"> & { startsOn: Date | null; endsOn: Date | null })[]>`WITH k AS (SELECT c.*, o.name AS offer, p.name AS customer, coalesce(u.uses, 0)::int AS uses, coalesce(u.cents, 0)::float8 AS cents, coalesce(u.revenue, 0)::float8 AS revenue,
      CASE WHEN c.status <> 'active' THEN c.status::text WHEN c."maxUses" <= coalesce(u.uses, 0) THEN 'used' WHEN c."endsOn" < ${day}::date THEN 'expired' WHEN c."startsOn" > ${day}::date THEN 'scheduled' ELSE 'active' END AS standing
    FROM "Coupon" c JOIN "Offer" o ON o.id = c."offerId" LEFT JOIN "Customer" p ON p.id = c."customerId"
    LEFT JOIN LATERAL (SELECT count(*) AS uses, sum(b."itemCents" + b."feeCents") AS cents, sum(CASE WHEN b.state = 'used' THEN round(r.total * 100) ELSE 0 END) AS revenue FROM "BenefitUse" b JOIN "Order" r ON r.id = b."orderId" WHERE b."couponId" = c.id AND b.state <> 'released') u ON true
    WHERE ${code ? Prisma.sql`c.code LIKE ${"%" + code + "%"}` : Prisma.sql`true`} AND ${f.offerId ? Prisma.sql`c."offerId" = ${f.offerId}` : Prisma.sql`true`} AND ${f.batch ? Prisma.sql`c.batch = ${f.batch}` : Prisma.sql`true`} AND ${f.customerId ? Prisma.sql`c."customerId" = ${f.customerId}` : Prisma.sql`true`})
    SELECT id, code, "offerId", offer, batch, source, "customerId", customer, "segmentId", "startsOn", "endsOn", "maxUses", "perCustomer", "perDay", "minCents", "maxDiscountCents", standing AS status, uses, cents AS "discountCents", revenue AS "revenueCents" FROM k
    WHERE ${f.status ? Prisma.sql`standing = ${f.status}` : Prisma.sql`true`} ORDER BY id DESC LIMIT ${limit + 1} OFFSET ${offset}`
  const batches = await db.coupon.groupBy({ by: ["batch"], where: { batch: { not: "" } }, _count: true, _max: { id: true }, orderBy: { _max: { id: "desc" } }, take: 30 })
  return { rows: rows.slice(0, limit).map(r => ({ ...r, startsOn: dayOf(r.startsOn), endsOn: dayOf(r.endsOn) })), more: rows.length > limit, batches: batches.map(b => ({ name: b.batch, count: b._count })) }
}
export async function couponUses(id: number) {
  const rows = await db.benefitUse.findMany({ where: { couponId: id }, orderBy: { id: "desc" }, take: 100, include: { order: { select: { number: true, total: true } }, customer: { select: { name: true } } } })
  return rows.map(r => ({ id: r.id, number: r.order.number, customer: r.customer?.name ?? null, discountCents: r.itemCents + r.feeCents, state: r.state, at: r.createdAt.toISOString() }))
}
