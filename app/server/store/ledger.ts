import { Prisma, type PixCharge, type PixRefund } from "../../generated/prisma/client.ts"
import { pageOf, returnedCents, statusOf, differences, type ChargeFact, type OnlinePayment, type OnlinePaymentCheck, type OnlinePaymentDetail, type OnlinePaymentFilter, type OnlinePaymentPage, type Origin } from "../../src/onlinePayments.ts"
import { db } from "../db.ts"
import { lookUp, pixReturns, unansweredRefund, wasDisputed } from "./charges.ts"

// Gestão → Pagamentos online (owner request, 2026-12-31): every Pix and card charged through Mercado Pago, paid or not. It
// only reads. Money moves in charges.ts and nowhere else.
const size = 50
const cents = (value: Prisma.Decimal) => value.times(100).toNumber()
type Charge = Pick<PixCharge, "state" | "review" | "amount" | "problem"> & { refunds: Pick<PixRefund, "amount" | "state" | "correctionId" | "attempts" | "createdAt">[] }
const factOf = (c: Charge, now: number): ChargeFact => ({ state: c.state, review: c.review, cents: cents(c.amount), problem: c.problem, disputed: wasDisputed(c.problem),
  refunds: c.refunds.map(r => ({ cents: cents(r.amount), state: r.state, correction: r.correctionId !== null, stuck: unansweredRefund(r, now) })) })

const select = {
  id: true, state: true, review: true, amount: true, problem: true, card: true, externalId: true, externalPayment: true, createdAt: true, confirmedAt: true,
  refunds: { select: { amount: true, state: true, correctionId: true, attempts: true, createdAt: true } },
  order: { select: { number: true, customer: true } }, online: { select: { code: true, totem: true, whatsapp: true, details: true } },
} satisfies Prisma.PixChargeSelect
function rowOf(c: Prisma.PixChargeGetPayload<{ select: typeof select }>, now: number): OnlinePayment {
  const fact = factOf(c, now), origin: Origin = c.online.whatsapp ? "whatsapp" : c.online.totem ? "totem" : "store"
  return { id: c.id, at: (c.confirmedAt ?? c.createdAt).toISOString(), origin, kind: c.card ? "card" : "pix", cents: fact.cents, returned: returnedCents(fact), status: statusOf(fact),
    code: c.online.code, order: c.order?.number ?? null, customer: c.order?.customer || (c.online.details as { name?: string } | null)?.name || "Sem nome", reference: c.externalPayment }
}

/** Days in São Paulo, inclusive, by when it was paid or, unpaid, when it was asked for. `refunds`: whether the person may refund. */
export async function onlinePayments({ from, to, ...filter }: OnlinePaymentFilter, offset = 0, refunds = false, now = Date.now()): Promise<OnlinePaymentPage> {
  // Brazil has had no daylight saving time since 2019.
  const start = new Date(from + "T00:00:00-03:00"), range = { gte: start, lt: new Date(Date.parse(to + "T00:00:00-03:00") + 86_400_000) }
  const found = await db.pixCharge.findMany({ select, where: { OR: [{ confirmedAt: range }, { confirmedAt: null, createdAt: range }] } })
  const rows = found.map(c => rowOf(c, now)).sort((a, b) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id))
  const returns = await pixReturns(now)
  return { ...pageOf(rows, filter, offset, size), attention: returns.length, returns: refunds ? returns : [] }
}

/** `money`: whether fees and accounts may be shown. */
export async function onlinePayment(id: string, money: boolean, now = Date.now()): Promise<OnlinePaymentDetail | null> {
  const c = await db.pixCharge.findUnique({ where: { id }, include: { refunds: { orderBy: { id: "asc" } }, order: { select: { id: true, number: true, customer: true } },
    payment: { select: { accountName: true, fee: true, settlesOn: true, refunds: { select: { feeRefund: true } } } },
    online: { select: { code: true, totem: true, whatsapp: true, details: true, events: { orderBy: { id: "asc" } }, charges: { orderBy: { createdAt: "asc" }, include: { refunds: true } } } } } })
  if (!c) return null
  const fee = c.payment?.fee && c.payment.refunds.reduce((left, r) => left.minus(r.feeRefund ?? 0), c.payment.fee)
  return { ...rowOf(c, now), createdAt: c.createdAt.toISOString(), confirmedAt: c.confirmedAt?.toISOString() ?? null, expiresAt: c.expiresAt.toISOString(), operation: c.externalId, orderId: c.order?.id ?? null,
    money: money && c.payment ? { account: c.payment.accountName, fee: fee ? cents(fee) : null, settlesOn: c.payment.settlesOn?.toISOString().slice(0, 10) ?? null } : null,
    refunds: c.refunds.map(r => ({ id: r.id, cents: cents(r.amount), state: r.state, by: r.approvedBy, at: r.createdAt.toISOString(), finishedAt: r.finishedAt?.toISOString() ?? null })),
    others: c.online.charges.filter(o => o.id !== c.id).map(o => ({ id: o.id, at: (o.confirmedAt ?? o.createdAt).toISOString(), kind: o.card ? "card" as const : "pix" as const, cents: cents(o.amount), status: statusOf(factOf(o, now)) })),
    events: c.online.events.map(e => ({ action: e.action, detail: e.detail, actor: e.actor, at: e.createdAt.toISOString() })) }
}

/** Asks Mercado Pago and compares. It writes nothing: a payment is still taken in only by charges.ts. */
export async function checkOnlinePayment(id: string): Promise<OnlinePaymentCheck | null> {
  if (!await db.pixCharge.count({ where: { id } })) return null
  const seen = await lookUp(id), c = await db.pixCharge.findUniqueOrThrow({ where: { id }, include: { refunds: true } })
  const lookup = seen && { state: seen.state, cents: seen.amountCents, refundedCents: seen.refundedCents ?? 0, disputed: !!seen.disputed }
  return { lookup, differences: lookup ? differences(factOf(c, Date.now()), lookup) : [], at: new Date().toISOString() }
}
