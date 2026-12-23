import type { Reward } from "../../src/crm/offers.ts"
import type { StoreBenefits } from "../../src/store/model.ts"
import { dayOf, liveOffers, today } from "../crm/common.ts"
import { loyaltyOf } from "../crm/profiles.ts"
import type { db } from "../db.ts"
import type { Tx } from "./state.ts"

/** What a linked customer may see about themselves. Never notes, tags, debts or spending. */
export async function benefitsOf(tx: Tx | typeof db, customerId: number): Promise<StoreBenefits> {
  const loyalty = await loyaltyOf(tx, customerId), day = today()
  const rewards = (await liveOffers(tx, ["reward"])).map(o => ({ id: o.id, name: o.name, def: o.definition as Reward }))
    .filter(o => o.def.points > 0 && (!o.def.startsOn || o.def.startsOn <= day) && (!o.def.endsOn || o.def.endsOn >= day))
  const coupons = await tx.coupon.findMany({ where: { customerId, status: "active", offer: { status: "active" }, AND: [{ OR: [{ endsOn: null }, { endsOn: { gte: new Date(day) } }] }, { OR: [{ startsOn: null }, { startsOn: { lte: new Date(day) } }] }] },
    include: { offer: { select: { name: true } }, _count: { select: { uses: { where: { state: { not: "released" } } } } } }, take: 20 })
  return { term: loyalty.programs.points ? loyalty.term : null, points: loyalty.points.available, cashbackCents: loyalty.programs.cashback ? loyalty.cashback.available : 0, tier: loyalty.tier?.name ?? null, cards: loyalty.cards.map(({ name, stamps, needed, reward }) => ({ name, stamps, needed, reward })),
    rewards: [...loyalty.grants.filter(g => g.state === "available").map(g => ({ offerId: g.offerId, grantId: g.id, name: g.name, points: 0, missing: 0 })),
      ...rewards.map(r => ({ offerId: r.id, name: r.name, points: r.def.points, missing: Math.max(0, r.def.points - loyalty.points.available) }))],
    coupons: coupons.filter(c => c.maxUses === null || c._count.uses < c.maxUses).map(c => ({ code: c.code, name: c.offer.name, endsOn: dayOf(c.endsOn) })) }
}
