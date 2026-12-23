import type { Prisma } from "../../generated/prisma/client.ts"
import { cashbackFor, extras, pointsFor, stampsFor } from "../../src/crm/engine.ts"
import type { Gift, StampCard } from "../../src/crm/offers.ts"
import { activeCourtesies, courtesyTotal, settled } from "../receipts.ts"
import { boundToMethod, inForce, read, repriceOrder, termsOf, type Pricing } from "./pricing.ts"
import { check, clock, date, flag, liveOffers, lockCrm, machine, plusDays, record, rootOf, today, versionOf, type By, type Tx } from "./common.ts"
import { issueCoupon } from "./coupons.ts"
import { reviewTier } from "./tiers.ts"
import { balance, expire, expiredOf, give, restore, take } from "./wallet.ts"

type Settled = Prisma.OrderGetPayload<{ include: { pricing: true } }>
const units = (value: Prisma.Decimal) => value.times(100).toNumber()

/**
 * Brings points, cashback, stamps, coupons and referrals in line with what the order is now. Call it with the order
 * locked, after any change of payment or status. It compares with what was already written, so calling it again, after
 * a crash or twice at once, changes nothing.
 */
export async function syncOrder(tx: Tx, orderId: string, who: By = machine) {
  const order = await tx.order.findUnique({ where: { id: orderId }, include: { pricing: true, courtesies: activeCourtesies,
    payments: { where: { reversedAt: null }, select: { amount: true, method: true, category: true, refunds: { select: { refund: true } } } } } })
  if (!order?.pricing) return
  await lockCrm(tx)
  const pricing = read(order.pricing.data)
  const payments = order.payments.map(p => ({ method: p.method, category: p.category, net: p.refunds.reduce((sum, r) => sum.minus(r.refund), p.amount) }))
  const collected = payments.reduce((sum, p) => sum.plus(p.net), order.total.minus(order.total))
  const paid = settled(order.total, collected, courtesyTotal(order.courtesies), payments.length)
  // Everything given back after handoff undoes the sale like a cancellation: refunded, or its only payment reversed.
  const undone = !!order.canceledAt || (order.status === "completed" && !order.onlinePaid && collected.isZero() && order.total.gt(0) && courtesyTotal(order.courtesies).isZero())
  await moveUses(tx, order, undone ? "released" : paid || (order.status === "completed" && payments.length > 0) ? "used" : "reserved", who)
  if (order.customerId === null) return
  const customerId = (await rootOf(tx, order.customerId))!
  const finished = order.status === "completed" && !undone && payments.length > 0
  const money = (methods: string[]) => ({ total: units(order.total), paid: finished ? payments.filter(p => methods.length ? methods.includes(p.method) : p.category !== "customerCredit").reduce((sum, p) => sum + units(p.net), 0) : 0 })
  await earn(tx, order, customerId, pricing, money, who)
  await later(tx, order, customerId, pricing, finished, who)
  if (pricing.programs.some(p => p.kind === "referral")) await syncReferral(tx, order, customerId, pricing, finished ? money([]).paid : 0, who)
  if (finished || undone) await reviewTier(tx, customerId)
}

async function moveUses(tx: Tx, order: Settled, state: "reserved" | "used" | "released", who: By) {
  const uses = await tx.benefitUse.findMany({ where: { orderId: order.id, state: { notIn: ["released", state] } } })
  if (!uses.length) return
  await tx.benefitUse.updateMany({ where: { id: { in: uses.map(u => u.id) } }, data: state === "released" ? { state, releasedAt: new Date() } : state === "used" ? { state, usedAt: new Date() } : { state, usedAt: null } })
  if (state !== "released") return
  const points = uses.reduce((sum, u) => sum + u.points, 0), cashback = uses.reduce((sum, u) => sum + (u.kind === "cashback" ? u.itemCents : 0), 0)
  const reason = order.canceledAt ? "Pedido cancelado" : "Pedido reembolsado"
  if (points) await restore(tx, order.id, "points", points, reason, who)
  if (cashback) await restore(tx, order.id, "cashback", cashback, reason, who)
}

async function earn(tx: Tx, order: Settled, customerId: number, pricing: Pricing, money: (methods: string[]) => { paid: number; total: number }, who: By) {
  const { lines, priced, facts } = pricing
  const extra = extras(await termsOf(tx, inForce(pricing)))
  // The order's own day, not the day it is settled, so a sale paid after midnight follows the rules it was sold under.
  // What is past its day leaves first, so a refund can tell expired points from spent ones.
  await expire(tx, customerId)
  for (const program of pricing.programs) {
    if (program.kind === "referral") continue
    const { offerId, version } = program, currency = program.kind === "card" ? "stamps" as const : program.kind
    const rows = await tx.walletEntry.findMany({ where: { orderId: order.id, offerId, currency, kind: { in: ["earn", "reversal"] } }, select: { amount: true, customerId: true } })
    const already = rows.reduce((sum, r) => sum + r.amount, 0)
    let due: number, valid: number | undefined, hold = 0, term: "points" | "cashback" | "stamps" = currency
    if (program.kind === "points") {
      const def = await versionOf(tx, "points", offerId, version)
      due = await capped(tx, pointsFor(def, lines, priced, facts, money(def.methods), extra, program.factor), already, def.maxPerDay, customerId, offerId, order, "day")
      valid = def.validDays; hold = def.holdDays; term = "points"
      if (due > 0 && def.welcome > 0 && !def.enrolled) await welcome(tx, customerId, { id: offerId, version }, def.welcome, def.validDays, who)
    } else if (program.kind === "cashback") {
      const def = await versionOf(tx, "cashback", offerId, version)
      due = await capped(tx, cashbackFor(def, lines, priced, facts, money(def.methods), extra, program.factor), already, def.maxPerMonth, customerId, offerId, order, "month")
      valid = def.validDays; hold = def.holdDays
    } else {
      const def = await versionOf(tx, "card", offerId, version)
      due = await capped(tx, stampsFor(def, lines, priced, facts, money([])), already, def.maxPerDay, customerId, offerId, order, "day")
      valid = def.validDays
    }
    const change = due - already
    if (change) {
      const base = { customerId, currency: term, offerId, offerVersion: version, orderId: order.id, key: `earn:${order.id}:${offerId}:${rows.length}` }
      const from = plusDays(today(), hold)
      if (change > 0) await give(tx, { ...base, kind: "earn", amount: change, ...(hold ? { availableAt: new Date(from + "T00:00:00-03:00") } : {}), expiresOn: valid ? plusDays(from, valid) : null }, who)
      // Points of this order that expired unused were already lost. Charging them again would invent a debt.
      else await take(tx, { ...base, kind: "reversal", amount: -change - await expiredOf(tx, order.id, offerId), own: order.id, reason: due ? "Reembolso parcial" : order.canceledAt ? "Pedido cancelado" : "Pagamento devolvido" }, who)
    }
    if (program.kind === "card" && (change || !rows.length)) await checkCard(tx, customerId, offerId, who)
  }
}
/** Keeps a daily or monthly maximum across the customer's other orders. */
async function capped(tx: Tx, amount: number, already: number, limit: number | undefined, customerId: number, offerId: number, order: Settled, span: "day" | "month") {
  if (!limit || amount <= already) return amount
  const day = clock(+order.createdAt).day, from = span === "day" ? day : day.slice(0, 8) + "01"
  const [row] = await tx.$queryRaw<{ got: number }[]>`SELECT coalesce(sum(e.amount), 0)::int AS got FROM "WalletEntry" e JOIN "Order" o ON o.id = e."orderId" WHERE e."customerId" = ${customerId} AND e."offerId" = ${offerId} AND e.kind IN ('earn', 'reversal') AND e."orderId" <> ${order.id}
    AND o."createdAt" >= ${from}::date::timestamp AT TIME ZONE 'America/Sao_Paulo' AND o."createdAt" < (${from}::date + ${span === "day" ? "1 day" : "1 month"}::interval)::timestamp AT TIME ZONE 'America/Sao_Paulo'`
  return Math.min(amount, Math.max(0, limit - row.got))
}
export const welcome = (tx: Tx, customerId: number, offer: { id: number; version: number }, amount: number, validDays: number | undefined, who: By) =>
  give(tx, { customerId, currency: "points", offerId: offer.id, offerVersion: offer.version, kind: "welcome", amount, expiresOn: validDays ? plusDays(today(), validDays) : null, key: `welcome:${offer.id}:${customerId}` }, who)

/** Turns full cards into rewards. A refund that leaves a card short takes back a reward not used yet; a used one stays as stamps owed. */
export async function checkCard(tx: Tx, customerId: number, cardId: number, who: By = machine) {
  const card = await tx.offer.findUniqueOrThrow({ where: { id: cardId } }), def: StampCard = await versionOf(tx, "card", cardId, card.version)
  for (let guard = 0; guard < 50; guard++) {
    const { available, debt } = await balance(tx, customerId, "stamps", cardId)
    if (debt > 0) {
      const grant = await tx.rewardGrant.findFirst({ where: { customerId, cardId, canceledAt: null, uses: { none: { state: { not: "released" } } } }, orderBy: { id: "desc" } })
      if (!grant) return
      const spent = await tx.walletEntry.findUnique({ where: { key: "stamps:" + grant.id } })
      await tx.rewardGrant.update({ where: { id: grant.id }, data: { canceledAt: new Date(), canceledBy: who.actor } })
      if (spent) await give(tx, { customerId, currency: "stamps", offerId: cardId, offerVersion: spent.offerVersion, kind: "restore", amount: -spent.amount, reversesId: spent.id, reason: "Pedido devolvido", key: "restore:stamps:" + grant.id }, who)
      continue
    }
    if (available < def.needed || (!def.repeat && await tx.rewardGrant.count({ where: { customerId, cardId, canceledAt: null } }))) return
    // Entries never leave a customer, unlike rewards, which move when profiles are joined or separated.
    const last = await tx.walletEntry.aggregate({ where: { customerId, offerId: cardId }, _max: { id: true } })
    const reward = await tx.offer.findUnique({ where: { id: def.rewardId } })
    if (!reward?.version) return
    const grant = await grantReward(tx, { customerId, offerId: reward.id, version: reward.version, source: "Cartão de selos", key: `card:${cardId}:${customerId}:${last._max.id}`, cardId }, who)
    await take(tx, { customerId, currency: "stamps", offerId: cardId, offerVersion: card.version, kind: "redeem", amount: def.needed, key: "stamps:" + grant.id }, who)
    const left = available - def.needed
    if (!def.carry && left > 0) await take(tx, { customerId, currency: "stamps", offerId: cardId, offerVersion: card.version, kind: "expire", amount: left, reason: "Cartão completo", key: "stamps-left:" + grant.id }, who)
  }
}
export async function grantReward(tx: Tx, g: { customerId: number; offerId: number; version: number; source: string; key: string; cardId?: number; reason?: string; expiresOn?: string | null }, who: By) {
  const { validDays } = await versionOf(tx, "reward", g.offerId, g.version)
  const { version, expiresOn = validDays ? plusDays(today(), validDays) : null, ...data } = g
  return tx.rewardGrant.create({ data: { ...data, offerVersion: version, expiresOn: date(expiresOn), actor: who.actor } })
}

/** Coupons for another day, from promotions on this order. */
async function later(tx: Tx, order: Settled, customerId: number, pricing: Pricing, finished: boolean, who: By) {
  const kept = inForce(pricing)
  for (const o of pricing.offers) for (const b of (await versionOf(tx, "promotion", o.offerId, o.version)).benefits) {
    if (b.kind !== "coupon") continue
    const due = finished && kept.includes(o)
    const key = `later:${order.id}:${o.offerId}:${b.offerId}`, saved = await tx.coupon.findUnique({ where: { key } })
    if (due && !saved) await issueCoupon(tx, { offerId: b.offerId, customerId, endsOn: plusDays(today(), b.days), source: "future", key, orderId: order.id }, who)
    // Taken back with the sale, unless already used. Paying again returns it, but never one a manager canceled.
    else if (saved && !due) await tx.coupon.updateMany({ where: { id: saved.id, status: { not: "canceled" }, uses: { none: { state: { not: "released" } } } }, data: { status: "canceled", source: "returned" } })
    else if (saved) await tx.coupon.updateMany({ where: { id: saved.id, source: "returned" }, data: { status: "active", source: "future" } })
  }
}

// ---- Referrals

export async function syncReferral(tx: Tx, order: Settled, customerId: number, pricing: Pricing, paid: number, who: By) {
  const referral = await tx.referral.findUnique({ where: { referredId: customerId } })
  const program = pricing.programs.find(p => p.kind === "referral")!
  if (!referral || referral.state === "refused" || (referral.orderId && referral.orderId !== order.id)) return
  const def = await versionOf(tx, "referral", program.offerId, program.version)
  const qualifies = paid > 0 && paid >= def.minCents && pricing.facts.customer?.purchases === 0
  if (!qualifies) {
    if (referral.orderId !== order.id) return
    if (referral.state === "rewarded") await undoReferral(tx, referral.id, program.offerId, who)
    await tx.referral.update({ where: { id: referral.id }, data: { state: "waiting", orderId: null } })
    return
  }
  if (referral.state !== "waiting") return
  const referrerId = (await rootOf(tx, referral.referrerId))!
  const contact = (id: number) => tx.customer.findUniqueOrThrow({ where: { id }, select: { phone: true, addresses: true, phones: { select: { phone: true } } } })
  const a = await contact(referrerId), b = await contact(customerId)
  const month = new Date(today().slice(0, 8) + "01T00:00:00-03:00"), rewarded = { referrerId: referral.referrerId, state: "rewarded" as const }
  const reasons = [
    [a.phone, ...a.phones.map(p => p.phone)].some(p => [b.phone, ...b.phones.map(q => q.phone)].includes(p)) && "mesmo telefone",
    (a.addresses as { address: string }[]).some(x => (b.addresses as { address: string }[]).some(y => x.address === y.address)) && "mesmo endereço",
    def.perMonth && await tx.referral.count({ where: { ...rewarded, decidedAt: { gte: month } } }) >= def.perMonth && "limite do mês atingido",
    def.total && await tx.referral.count({ where: rewarded }) >= def.total && "limite total atingido",
  ].filter(Boolean) as string[]
  // A household may well share a phone. A person decides; nobody is refused by a rule.
  if (reasons.length) {
    await tx.referral.update({ where: { id: referral.id }, data: { state: "review", orderId: order.id, detail: reasons.join(", ") } })
    await flag(tx, "referral:" + referral.id, "Indicação", "Conferir antes de premiar: " + reasons.join(", "), { customerId, orderId: order.id })
    return
  }
  await tx.referral.update({ where: { id: referral.id }, data: { orderId: order.id } })
  await rewardReferral(tx, referral.id, { id: program.offerId, version: program.version }, who)
}
export async function rewardReferral(tx: Tx, id: number, program: { id: number; version: number }, who: By) {
  const referral = await tx.referral.findUniqueOrThrow({ where: { id } }), def = await versionOf(tx, "referral", program.id, program.version)
  const from = plusDays(today(), def.holdDays), round = await tx.walletEntry.count({ where: { sourceId: id, kind: "referral" } }) + await tx.coupon.count({ where: { source: "referral", key: { startsWith: `referral:${id}:` } } })
  const one = async (gift: Gift, person: number, side: string) => {
    const customerId = (await rootOf(tx, person))!, key = `referral:${id}:${side}:${round}`
    if (gift.kind === "coupon") await issueCoupon(tx, { offerId: gift.offerId, customerId, startsOn: from, endsOn: plusDays(from, gift.days), source: "referral", key, orderId: referral.orderId }, who)
    if (gift.kind !== "points" && gift.kind !== "cashback") return
    const [live] = await liveOffers(tx, [gift.kind])
    // Points need a points program to belong to. Without one the manager sees why nothing was given.
    if (!live) { await flag(tx, key, "Indicação", "Prêmio não entregue: programa desativado", { customerId }); return }
    await give(tx, { customerId, currency: gift.kind, offerId: live.id, offerVersion: live.version, kind: "referral", amount: gift.amount, sourceId: id, availableAt: new Date(from + "T00:00:00-03:00"), expiresOn: gift.days ? plusDays(from, gift.days) : null, key }, who)
  }
  await one(def.referrer, referral.referrerId, "a")
  await one(def.referred, referral.referredId, "b")
  await tx.referral.update({ where: { id }, data: { state: "rewarded", decidedAt: new Date(), decidedBy: who.actor } })
}
export async function undoReferral(tx: Tx, id: number, _programId: number, who: By) {
  const given = await tx.walletEntry.findMany({ where: { sourceId: id, kind: "referral" } })
  for (const e of given) await take(tx, { customerId: (await rootOf(tx, e.customerId))!, currency: e.currency, offerId: e.offerId, offerVersion: e.offerVersion, kind: "reversal", amount: e.amount, reversesId: e.id, sourceId: id, reason: "Indicação desfeita", key: "undo:" + e.id }, who)
  await tx.coupon.updateMany({ where: { key: { startsWith: `referral:${id}:` }, uses: { none: { state: { not: "released" } } } }, data: { status: "canceled" } })
}
export async function decideReferral(tx: Tx, who: By, body: { id: number; approve: boolean; reason: string }) {
  const referral = await tx.referral.findUnique({ where: { id: body.id } })
  check(referral?.state === "review", "Esta indicação já foi decidida.")
  check(body.reason.trim(), "Informe o motivo.")
  await lockCrm(tx)
  if (body.approve) {
    const order = await tx.order.findUnique({ where: { id: referral.orderId! }, include: { pricing: true } }), program = order?.pricing && read(order.pricing.data).programs.find(p => p.kind === "referral")
    check(program && order.status === "completed" && !order.canceledAt, "O pedido desta indicação foi desfeito.")
    await rewardReferral(tx, referral.id, { id: program.offerId, version: program.version }, who)
  } else await tx.referral.update({ where: { id: referral.id }, data: { state: "refused", decidedAt: new Date(), decidedBy: who.actor, detail: referral.detail + " · " + body.reason.trim() } })
  await tx.reviewItem.updateMany({ where: { key: "referral:" + referral.id, closedAt: null }, data: { closedAt: new Date(), closedBy: who.actor, note: body.reason.trim() } })
  await record(tx, who, body.approve ? "Indicação aprovada" : "Indicação recusada", "Indicação #" + referral.id, body.reason.trim(), { customerId: referral.referredId })
}

/** A price agreed for one method was paid in another: the customer keeps it, and a manager sees the case. */
export async function flagMethod(tx: Tx, orderId: string, method: string) {
  const row = await tx.orderPricing.findUnique({ where: { orderId }, include: { order: { select: { number: true } } } })
  if (!row) return
  const was = read(row.data)
  if (was.facts.method === method || !await boundToMethod(tx, was)) return
  const { priced } = await repriceOrder(tx, was, { method })
  if (priced.totalCents !== was.priced.totalCents) await flag(tx, `method:${orderId}:${method}`, "Forma de pagamento", `Pedido #${row.order.number} pago em outra forma com o desconto mantido`, { orderId })
}
