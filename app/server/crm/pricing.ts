import { Prisma } from "../../generated/prisma/client.ts"
import type { MenuItem } from "../../src/catalog.ts"
import { channelItems } from "../../src/channelPrices.ts"
import { cashbackFor, evaluate, extras, part, pointsFor, stampsFor, type Candidate, type CashbackUse, type Facts, type Guard, type Line, type Manual, type OfferRef, type Priced, type Shopper } from "../../src/crm/engine.ts"
import type { BenefitRequest, OrderBenefits } from "../../src/crm/model.ts"
import { conditionsOf, type OfferKind, type Promotion, type Reward } from "../../src/crm/offers.ts"
import type { NewRestaurantOrder, OrderLine } from "../../src/domain.ts"
import { prepare, type Choices, type Part } from "../../src/recipes.ts"
import { neededCosts } from "./costs.ts"
import { buys, check, clock, config, CrmError, dayOf, family, inPeriod, LimitError, liveOffers, rootOf, versionOf, type By, type Live, type Tx } from "./common.ts"
import { segmentsOf } from "./segments.ts"
import { tierOf, tierProgram } from "./tiers.ts"
import { balance, restore, take } from "./wallet.ts"

/** Saved with the order. A correction prices it again from this, never from today's offers. */
export type Pricing = {
  lines: Line[]; facts: Facts; feeCents: number
  offers: (OfferRef & { chosen: boolean; capCents?: number; minCents?: number })[]
  manual?: Manual; cashback?: { offerId: number; version: number; name: string; asked: number }
  guard: Guard; priced: Priced
  /** Programs in force when the order was accepted, and the customer's tier in them. */
  programs: { offerId: number; version: number; kind: "points" | "cashback" | "card" | "referral"; factor: number }[]
}
export const read = (data: Prisma.JsonValue) => data as unknown as Pricing
const reais = (cents: number) => "R$ " + (cents / 100).toFixed(2).replace(".", ",")
export const amount = (cents: number) => new Prisma.Decimal(cents).div(100)

/** A line with its recipe, for today's cost. The saved order leaves the recipe out: its lines already hold it. */
export type CostedLine = Line & { parts?: Part[] }
export const bare = (lines: CostedLine[]): Line[] => lines.map(({ parts: _, ...line }) => line)
/** Lines as the engine reads them: the price accepted for each and what every option adds over the cheapest choice. */
export function pricedLines(lines: Pick<OrderLine, "id" | "productId" | "name" | "quantity" | "changes">[], menu: MenuItem[], source: Facts["source"]): CostedLine[] {
  const items = channelItems(menu, source)
  return lines.map(line => {
    const item = items.find(i => i.id === line.productId)
    if (!item) throw new CrmError("Confira os itens do pedido.")
    const changes: Choices = line.changes ?? {}
    const price = (choices: Choices) => Math.round(prepare(item, choices, true, items).price * 100)
    const { price: _p, parts } = prepare(item, changes, true, items), unitCents = price(changes), all = [item, ...(item.components ?? []).flatMap(c => items.find(i => i.id === c.productId) ?? [])]
    const labels = new Map(all.flatMap(i => i.groups.flatMap(g => g.options.map(o => [o.id ?? "", o.label] as const))))
    const options = Object.entries(changes).flatMap(([key, value]) => {
      const own = key.replace(/^@[^:]+:/, "")
      if (own.startsWith("-")) return []
      const { [key]: _, ...without } = changes
      return [{ label: own.startsWith("+") ? own.slice(1) : own.startsWith("#") ? labels.get(own.slice(1)) ?? own : value, cents: Math.max(0, unitCents - price(without)) }]
    })
    return { id: line.id, productId: item.id, category: item.category, name: line.name, units: line.quantity, unitCents, options, parts }
  })
}

const anyone: Shopper = { id: 0, tags: [], segments: [], tier: null, enrolled: false, purchases: 0, spentCents: 0, firstOn: null, lastOn: null, registeredOn: null, birthday: null }
export async function shopper(tx: Tx, customerId: number, segmentIds: number[], tiers: Live<"tiers"> | null): Promise<Shopper> {
  const ids = await family(tx, customerId)
  const row = await tx.customer.findUniqueOrThrow({ where: { id: customerId }, select: { registeredAt: true, birthDay: true, birthMonth: true, enrolledAt: true, tags: { select: { tagId: true } } } })
  const [seen] = await tx.$queryRaw<{ purchases: number; spent: number; first: string | null; last: string | null }[]>`WITH ${buys(ids)} SELECT count(*)::int AS purchases, coalesce(sum(net), 0)::float8 AS spent, to_char(min(day), 'YYYY-MM-DD') AS first, to_char(max(day), 'YYYY-MM-DD') AS last FROM buys`
  return { id: customerId, tags: row.tags.map(t => t.tagId), segments: segmentIds.length ? await segmentsOf(tx, customerId, segmentIds) : [], tier: (await tierOf(tx, customerId, tiers))?.id ?? null, enrolled: !!row.enrolledAt,
    purchases: seen.purchases, spentCents: seen.spent, firstOn: seen.first, lastOn: seen.last, registeredOn: row.registeredAt ? clock(+row.registeredAt).day : null,
    birthday: row.birthDay && row.birthMonth ? { day: row.birthDay, month: row.birthMonth } : null }
}

export const normalizeCode = (code: string) => code.normalize("NFD").replace(/\p{M}/gu, "").toUpperCase().replace(/[\s-]+/g, "")

type Counted = { offerId: number | null; couponId: number | null; campaignId: number | null; kind: string; total: number; today: number; mine: number; year: number; cents: number }
/** Uses in force, for the limits of these offers. Released ones do not count, and neither does this order's own. */
async function usage(tx: Tx, offers: number[], coupons: number[], campaigns: number[], customers: number[], day: string, except?: string) {
  if (!offers.length && !coupons.length && !campaigns.length) return []
  return tx.$queryRaw<Counted[]>`SELECT "offerId", "couponId", "campaignId", kind, count(*)::int AS total, sum("itemCents" + "feeCents")::float8 AS cents,
      count(*) FILTER (WHERE "createdAt" >= ${day}::date::timestamp AT TIME ZONE 'America/Sao_Paulo')::int AS today, count(*) FILTER (WHERE "customerId" = ANY(${customers}))::int AS mine,
      count(*) FILTER (WHERE "customerId" = ANY(${customers}) AND "createdAt" >= ${day.slice(0, 4) + "-01-01"}::date::timestamp AT TIME ZONE 'America/Sao_Paulo')::int AS year
    FROM "BenefitUse" WHERE state <> 'released' AND ("offerId" = ANY(${offers}) OR "couponId" = ANY(${coupons}) OR "campaignId" = ANY(${campaigns})) AND "orderId" <> ${except ?? ""}
    GROUP BY 1, 2, 3, 4`
}
const total = (rows: Counted[], keep: (r: Counted) => boolean) => rows.filter(keep).reduce((sum, r) => ({ total: sum.total + r.total, today: sum.today + r.today, mine: sum.mine + r.mine, year: sum.year + r.year, cents: sum.cents + r.cents }), { total: 0, today: 0, mine: 0, year: 0, cents: 0 })

type Request = Pick<BenefitRequest, "codes" | "rewards" | "choices">
/** Every offer that could reach this order, with the limits already checked. Asked-for coupons and rewards come even when they cannot be used, to say why. */
async function gather(tx: Tx, request: Request, customerId: number | null, day: string, live: Live[], except?: string): Promise<Candidate[]> {
  const found: (Candidate & { own?: { maxUses: number | null; perCustomer: number | null; perDay: number | null } })[] = []
  const promotions = live.filter((o): o is Live<"promotion"> => o.kind === "promotion")
  const ref = (o: Live<"promotion" | "reward">, kind: OfferRef["kind"], chosen: boolean) => ({ offerId: o.id, version: o.version, name: o.name, campaignId: o.campaignId, kind, chosen, points: 0 })
  for (const o of promotions) if (o.definition.trigger === "auto" || (o.definition.trigger === "choice" && request.choices.includes(o.id))) found.push({ ...ref(o, "promotion", o.definition.trigger === "choice"), def: o.definition })
  for (const id of request.choices) check(promotions.some(o => o.id === id && o.definition.trigger === "choice"), "Uma promoção escolhida não está mais disponível. Retire e confira o total.")

  for (const code of new Set(request.codes.map(normalizeCode))) {
    const coupon = await tx.coupon.findUnique({ where: { code } })
    // The same answer for a code that never existed and one this customer cannot use.
    check(coupon, "Cupom inválido. Confira o código.")
    const offer = promotions.find(o => o.id === coupon.offerId)
    const def = offer?.definition ?? (await tx.offer.findUniqueOrThrow({ where: { id: coupon.offerId }, include: { versions: { orderBy: { version: "desc" }, take: 1 } } })).versions[0]?.definition as unknown as Promotion | undefined
    check(def, "Cupom inválido. Confira o código.")
    const blocked = coupon.status !== "active" || !offer ? "Cupom não está ativo" : coupon.startsOn && dayOf(coupon.startsOn)! > day ? "Cupom ainda não começou" : coupon.endsOn && dayOf(coupon.endsOn)! < day ? "Cupom vencido"
      : coupon.customerId !== null && (customerId === null || await rootOf(tx, coupon.customerId) !== customerId) ? "Cupom de outro cliente"
      : coupon.segmentId !== null && (customerId === null || !(await segmentsOf(tx, customerId, [coupon.segmentId])).length) ? "Cliente fora do público do cupom"
      : coupon.perCustomer && customerId === null ? "Identifique o cliente para usar este cupom" : undefined
    found.push({ offerId: coupon.offerId, version: offer?.version ?? 0, kind: "coupon", name: offer?.name ?? "Cupom " + code, campaignId: offer?.campaignId, points: 0, chosen: true, couponId: coupon.id, code, def, blocked,
      minCents: coupon.minCents ?? undefined, capCents: coupon.maxDiscountCents ?? undefined, own: coupon })
  }
  const rewards = live.filter((o): o is Live<"reward"> => o.kind === "reward")
  let points = customerId === null ? 0 : (await balance(tx, customerId, "points")).available
  if (except && customerId !== null) points += (await tx.benefitUse.aggregate({ where: { orderId: except, state: { not: "released" } }, _sum: { points: true } }))._sum.points ?? 0
  for (const asked of request.rewards) {
    check(customerId !== null, "Identifique o cliente para usar uma recompensa.")
    if (asked.grantId !== undefined) {
      const grant = await tx.rewardGrant.findUnique({ where: { id: asked.grantId }, include: { offer: { select: { name: true, campaignId: true } }, uses: { where: { state: { not: "released" }, orderId: { not: except } } } } })
      check(grant && grant.offerId === asked.offerId && await rootOf(tx, grant.customerId) === customerId, "Esta recompensa é de outro cliente.")
      // A given reward keeps the terms it was given with, even after the reward is paused.
      found.push({ offerId: grant.offerId, version: grant.offerVersion, kind: "reward", name: grant.offer.name, campaignId: grant.offer.campaignId, points: 0, chosen: true, grantId: grant.id, def: withoutDates(await versionOf(tx, "reward", grant.offerId, grant.offerVersion)),
        blocked: grant.canceledAt ? "Recompensa cancelada" : grant.uses.length ? "Recompensa já usada" : grant.expiresOn && dayOf(grant.expiresOn)! < day ? "Recompensa vencida" : undefined })
      continue
    }
    const offer = rewards.find(o => o.id === asked.offerId)
    check(offer && offer.definition.points > 0, "Esta recompensa não está mais disponível.")
    const cost = offer.definition.points
    found.push({ ...ref(offer, "reward", true), points: cost, def: offer.definition, blocked: cost > points ? `Faltam ${(cost - points).toLocaleString("pt-BR")} pontos` : undefined })
    points -= Math.min(points, cost)
  }

  const campaigns = await tx.campaign.findMany({ where: { id: { in: [...new Set(found.flatMap(c => c.campaignId ?? []))] } } })
  const limited = found.filter(c => Object.values(c.def.limits).some(Boolean) || c.own?.maxUses || c.own?.perCustomer || c.own?.perDay)
  const used = await usage(tx, limited.map(c => c.offerId), found.flatMap(c => c.couponId ?? []), campaigns.map(c => c.id), customerId === null ? [] : await family(tx, customerId), day, except)
  const { dailyBudget } = await config(tx)
  const spentToday = dailyBudget ? (await tx.$queryRaw<{ cents: number }[]>`SELECT coalesce(sum("itemCents" + "feeCents"), 0)::float8 AS cents FROM "BenefitUse" WHERE state <> 'released' AND kind IN ('promotion', 'coupon') AND "createdAt" >= ${day}::date::timestamp AT TIME ZONE 'America/Sao_Paulo' AND "orderId" <> ${except ?? ""}`)[0].cents : 0
  for (const c of found) {
    if (c.blocked) continue
    const limits = c.def.limits, mine = total(used, r => r.offerId === c.offerId), campaign = campaigns.find(x => x.id === c.campaignId), spent = campaign && total(used, r => r.campaignId === campaign.id), code = c.couponId !== undefined && total(used, r => r.couponId === c.couponId)
    const caps = [c.capCents, limits.budget !== undefined ? limits.budget - mine.cents : undefined, campaign?.budget != null ? campaign.budget - spent!.cents : undefined, dailyBudget && c.kind !== "reward" ? dailyBudget - spentToday : undefined].filter(n => n !== undefined)
    if (caps.length) c.capCents = Math.max(0, Math.min(...caps))
    const personal = limits.perCustomer || limits.perYear || campaign?.perCustomer
    c.blocked = campaign && (campaign.status !== "active" || dayOf(campaign.startsOn)! > day || dayOf(campaign.endsOn)! < day) ? "Campanha fora do ar"
      : campaign?.segmentId && (customerId === null || !(await segmentsOf(tx, customerId, [campaign.segmentId])).length) ? "Cliente fora do público da campanha"
      : personal && customerId === null ? "Identifique o cliente"
      : (limits.total && mine.total >= limits.total) || (campaign?.maxUses && spent!.total >= campaign.maxUses) ? "Quantidade esgotada"
      : limits.perDay && mine.today >= limits.perDay ? "Limite de hoje atingido"
      : (limits.perCustomer && mine.mine >= limits.perCustomer) || (campaign?.perCustomer && spent!.mine >= campaign.perCustomer) ? "Cliente já usou o limite"
      : limits.perYear && mine.year >= limits.perYear ? "Cliente já usou neste ano"
      : code && c.own?.maxUses && code.total >= c.own.maxUses ? "Cupom já usado"
      : code && c.own?.perDay && code.today >= c.own.perDay ? "Limite de hoje do cupom atingido"
      : code && c.own?.perCustomer && code.mine >= c.own.perCustomer ? "Cliente já usou este cupom" : undefined
  }
  // One coupon of each promotion and one of each reward on an order.
  const taken = new Set<string>()
  for (const c of found) if (!c.blocked && c.kind !== "promotion") {
    const key = c.kind + c.offerId
    if (taken.has(key)) c.blocked = c.kind === "coupon" ? "Já há um cupom desta promoção no pedido" : "Já há uma recompensa igual no pedido"
    taken.add(key)
  }
  return found.map(({ own: _own, ...c }) => c)
}
const withoutDates = <T extends { startsOn?: string; endsOn?: string }>(def: T): T => ({ ...def, startsOn: undefined, endsOn: undefined })

/** Offers still on the order. A correction can drop one, which then earns nothing, while its terms stay for a later one. */
export const inForce = (p: Pricing) => p.offers.filter(o => p.priced.applied.some(a => a.kind === o.kind && a.offerId === o.offerId && a.couponId === o.couponId && a.grantId === o.grantId))

/** The published terms behind the offers of an order. One query at a time: a transaction has a single connection. */
export async function termsOf(tx: Tx, offers: Pick<OfferRef, "offerId" | "version">[]) {
  const found: Promotion[] = []
  for (const o of offers) found.push(await versionOf(tx, "promotion", o.offerId, o.version))
  return found
}

export const liveKinds: OfferKind[] = ["promotion", "reward", "points", "cashback", "card", "referral"]
export type Sale = Pick<NewRestaurantOrder, "source" | "orderType"> & { method: string | null; areaId: string | null; feeCents: number }
export type Asked = Request & { cashback: number; manual?: Manual }

/** Refuses a staff discount above the store's limit, over the prices the server worked out. */
export function checkManual(p: Priced, limit: number, unlimited: boolean | undefined) {
  if (!unlimited && p.manualCents > part(p.itemsCents, limit)) throw new LimitError("Desconto acima do limite da loja. Peça a aprovação de quem pode autorizar.")
}

/** Works an order out with today's offers. Nothing is written. */
export async function priceSale(tx: Tx, sale: Sale, costed: CostedLine[], customerId: number | null, asked: Asked, { newCustomer = false, at = Date.now(), except, live, only }: { newCustomer?: boolean; at?: number; except?: string; live?: Live[]; only?: Facts["customer"] } = {}) {
  live ??= await liveOffers(tx, liveKinds)
  const lines = bare(costed), now = clock(at), settings = await config(tx), tiers = await tierProgram(tx)
  const candidates = await gather(tx, asked, customerId, now.day, live, except)
  const segmentIds = [...candidates.map(c => c.def.rules), ...live.flatMap(o => "rules" in o.definition ? [o.definition.rules] : [])].flatMap(r => conditionsOf(r).flatMap(c => c.kind === "segment" ? c.in : []))
  const customer = only !== undefined ? only : customerId !== null ? await shopper(tx, customerId, segmentIds, tiers) : newCustomer ? anyone : null
  const facts: Facts = { source: sale.source, type: sale.orderType, method: sale.method, areaId: sale.areaId, ...now, customer }
  const cashbackOffer = live.find((o): o is Live<"cashback"> => o.kind === "cashback" && inPeriod(o.definition, now.day))
  let cashback: CashbackUse | undefined
  if (asked.cashback > 0) {
    check(customerId !== null, "Identifique o cliente para usar cashback.")
    check(cashbackOffer, "O cashback não está ativo.")
    const held = except ? (await tx.benefitUse.aggregate({ where: { orderId: except, kind: "cashback", state: { not: "released" } }, _sum: { itemCents: true } }))._sum.itemCents ?? 0 : 0
    cashback = { offerId: cashbackOffer.id, version: cashbackOffer.version, name: cashbackOffer.name, asked: asked.cashback, available: (await balance(tx, customerId, "cashback")).available + held, rules: cashbackOffer.definition.use }
  }
  const input = { lines, feeCents: sale.feeCents, facts, manual: asked.manual, cashback, guard: settings.guard }
  let priced = evaluate({ ...input, candidates })
  // A hard margin floor removes the automatic offers instead of selling below it. What the customer was given stays.
  if (settings.marginHard && settings.marginPercent !== null && priced.applied.some(a => a.kind === "promotion")) {
    const { cents, missing } = await neededCosts(tx, costed), net = priced.itemsCents - priced.discountCents
    if (!missing && net > 0 && (net - cents) * 10_000 < settings.marginPercent * net) priced = evaluate({ ...input, candidates: candidates.map(c => c.kind === "promotion" ? { ...c, blocked: "Proteção de margem" } : c) })
  }
  const tier = tiers?.definition.levels.find(l => l.id === customer?.tier)
  const programs = customer ? live.flatMap(o => o.kind === "points" || o.kind === "cashback" || o.kind === "card" || o.kind === "referral" ? [{ offerId: o.id, version: o.version, kind: o.kind, factor: o.kind === "points" ? tier?.points ?? 100 : o.kind === "cashback" ? tier?.cashback ?? 0 : 0 }] : []) : []
  const pricing: Pricing = { lines, facts, feeCents: sale.feeCents, guard: settings.guard, priced, programs, ...(asked.manual ? { manual: asked.manual } : {}),
    ...(cashback ? { cashback: { offerId: cashback.offerId, version: cashback.version, name: cashback.name, asked: cashback.asked } } : {}),
    offers: priced.applied.map(a => { const { def: _d, blocked: _b, ...c } = candidates.find(c => c.offerId === a.offerId && c.couponId === a.couponId && c.grantId === a.grantId)!; return c }) }
  return { pricing, candidates, live, settings }
}

/** An accepted order again, with other items, fee or payment method. Only the offers and terms it already had, on the day it was made. */
export async function repriceOrder(tx: Tx, was: Pricing, change: { lines?: Line[]; feeCents?: number; method?: string | null; areaId?: string | null }): Promise<Pricing> {
  const facts = { ...was.facts, ...(change.method !== undefined ? { method: change.method } : {}), ...(change.areaId !== undefined ? { areaId: change.areaId } : {}) }
  const candidates: Candidate[] = []
  for (const o of was.offers) candidates.push({ ...o, def: withoutDates(await versionOf(tx, o.kind === "reward" ? "reward" : "promotion", o.offerId, o.version) as Promotion | Reward) })
  const rules = was.cashback && (await versionOf(tx, "cashback", was.cashback.offerId, was.cashback.version)).use
  const lines = change.lines ?? was.lines, feeCents = change.feeCents ?? was.feeCents
  const priced = evaluate({ lines, feeCents, facts, candidates, manual: was.manual, guard: was.guard, ...(was.cashback && rules ? { cashback: { ...was.cashback, available: was.priced.cashbackCents, rules } } : {}) })
  return { ...was, lines, facts, feeCents, priced }
}

/** Whether another payment method would change the price that was agreed. */
export async function boundToMethod(tx: Tx, was: Pricing) {
  for (const o of was.offers) if (conditionsOf((await versionOf(tx, "promotion", o.offerId, o.version)).rules).some(c => c.kind === "method")) return true
  return !!was.cashback && was.priced.cashbackCents > 0 && (await versionOf(tx, "cashback", was.cashback.offerId, was.cashback.version)).use.methods.length > 0
}
/** Null when the method keeps the price, or the new total in centavos. */
export async function totalWith(tx: Tx, orderId: string, method: string) {
  const row = await tx.orderPricing.findUnique({ where: { orderId } })
  if (!row) return null
  const was = read(row.data)
  if (was.facts.method === method || !await boundToMethod(tx, was)) return null
  const { priced } = await repriceOrder(tx, was, { method })
  return priced.totalCents === was.priced.totalCents ? null : priced.totalCents
}

export const columns = (p: Priced) => ({ discount: amount(p.discountCents), feeDiscount: amount(p.feeDiscountCents), cashback: amount(p.cashbackCents) })
type Wanted = { kind: string; name: string; offerId: number | null; offerVersion: number | null; couponId: number | null; grantId: number | null; campaignId: number | null; itemCents: number; feeCents: number; points: number; reason: string }
function wanted({ priced, manual, cashback }: Pricing): Wanted[] {
  const none = { couponId: null, grantId: null, campaignId: null, feeCents: 0, points: 0, reason: "" }
  return [...priced.applied.map(a => ({ kind: a.kind as string, name: a.name, offerId: a.offerId, offerVersion: a.version, couponId: a.couponId ?? null, grantId: a.grantId ?? null, campaignId: a.campaignId ?? null, itemCents: a.itemCents, feeCents: a.feeCents, points: a.points, reason: "" })),
    ...(manual && priced.manualCents ? [{ ...none, kind: "manual", name: "Desconto da equipe", offerId: null, offerVersion: null, itemCents: priced.manualCents, reason: manual.reason }] : []),
    ...(cashback && priced.cashbackCents ? [{ ...none, kind: "cashback", name: cashback.name, offerId: cashback.offerId, offerVersion: cashback.version, itemCents: priced.cashbackCents }] : [])]
}

/**
 * Writes the price of an order and holds what it uses. Compared with what the order already holds, so an edit only takes
 * or returns the difference. Call lockCrm first, before the limits are read.
 */
export async function holdBenefits(tx: Tx, orderId: string, customerId: number | null, pricing: Pricing, who: By, approvedBy?: string) {
  const data = JSON.parse(JSON.stringify(pricing)) as Prisma.InputJsonObject
  await tx.orderPricing.upsert({ where: { orderId }, create: { orderId, data }, update: { data } })
  const held = await tx.benefitUse.findMany({ where: { orderId, state: { not: "released" } } }), next = wanted(pricing)
  const same = (a: { kind: string; offerId: number | null; couponId: number | null; grantId: number | null }, b: typeof a) => a.kind === b.kind && a.offerId === b.offerId && a.couponId === b.couponId && a.grantId === b.grantId
  for (const use of held) if (!next.some(n => same(n, use))) await tx.benefitUse.update({ where: { id: use.id }, data: { state: "released", releasedAt: new Date(), usedAt: null } })
  for (const n of next) {
    const use = held.find(h => same(h, n))
    if (use) await tx.benefitUse.update({ where: { id: use.id }, data: { itemCents: n.itemCents, feeCents: n.feeCents, reason: n.reason } })
    else await tx.benefitUse.create({ data: { ...n, orderId, customerId, actor: who.actor, approvedBy: n.kind === "manual" ? approvedBy : undefined } })
  }
  const count = await tx.walletEntry.count({ where: { orderId } })
  const spent = (uses: { kind: string; points: number; itemCents: number }[], currency: "points" | "cashback") => uses.reduce((sum, u) => sum + (currency === "points" ? u.points : u.kind === "cashback" ? u.itemCents : 0), 0)
  for (const currency of ["points", "cashback"] as const) {
    const change = spent(next, currency) - spent(held, currency)
    if (change < 0) await restore(tx, orderId, currency, -change, "Pedido alterado", who)
    if (change > 0) {
      check(customerId !== null, "Identifique o cliente.")
      const from = next.find(n => currency === "points" ? n.points > 0 : n.kind === "cashback")!
      await take(tx, { customerId, currency, offerId: from.offerId!, offerVersion: from.offerVersion!, sourceId: from.offerId!, orderId, kind: "redeem", amount: change, key: `redeem:${orderId}:${currency}:${count}` }, who)
    }
  }
}

/** What the order would earn once finished and paid in full. */
export async function expected(tx: Tx, p: Pricing) {
  const money = { paid: p.priced.totalCents, total: p.priced.totalCents }, earned = { points: 0, cashback: 0, stamps: 0 }
  const extra = extras(await termsOf(tx, inForce(p)))
  for (const g of p.programs) {
    if (g.kind === "points") earned.points += pointsFor(await versionOf(tx, "points", g.offerId, g.version), p.lines, p.priced, p.facts, money, extra, g.factor)
    if (g.kind === "cashback") earned.cashback += cashbackFor(await versionOf(tx, "cashback", g.offerId, g.version), p.lines, p.priced, p.facts, money, extra, g.factor)
    if (g.kind === "card") earned.stamps += stampsFor(await versionOf(tx, "card", g.offerId, g.version), p.lines, p.priced, p.facts, money)
  }
  return earned
}

const benefitShape = { where: { state: { not: "released" } }, orderBy: { id: "asc" }, select: { kind: true, name: true, itemCents: true, feeCents: true, points: true } } satisfies Prisma.Order$benefitsArgs
export { benefitShape }
type Shown = { discount: Prisma.Decimal; feeDiscount: Prisma.Decimal; cashback: Prisma.Decimal; benefits: { kind: string; name: string; itemCents: number; feeCents: number; points: number }[] }
export function presentBenefits(row: Shown): { benefits?: OrderBenefits } {
  if (!row.benefits.length) return {}
  return { benefits: { discount: row.discount.toNumber(), fee: row.feeDiscount.toNumber(), cashback: row.cashback.toNumber(),
    items: row.benefits.map(b => ({ kind: b.kind, name: b.name, amount: (b.itemCents + b.feeCents) / 100, points: b.points })) } }
}
export const changedTotal = (cents: number) => `O total com os benefícios agora é ${reais(cents)}. Confira com o cliente e envie de novo.`
