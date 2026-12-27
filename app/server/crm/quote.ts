import { noBenefits, type BenefitRequest, type Preference, type Quote, type TotemQuote } from "../../src/crm/model.ts"
import { evaluate, judge, type Candidate, type Facts, type Shopper } from "../../src/crm/engine.ts"
import { conditionsOf, describe, type Reward } from "../../src/crm/offers.ts"
import type { OrderLine, OrderSource, RestaurantOrder } from "../../src/domain.ts"
import { requirements, tracked } from "./stockRefs.ts"
import { db } from "../db.ts"
import { currentMenu } from "../menu.ts"
import { activeReceipts } from "../receipts.ts"
import { amount, changedTotal, checkManual, columns, expected, holdBenefits, liveKinds, pricedLines, priceSale, read, repriceOrder, type Asked, type CostedLine, type Pricing } from "./pricing.ts"
import { check, clock, config, dayOf, liveOffers, lockCrm, record, rootOf, today, type By, type Live, type Tx } from "./common.ts"
import { neededCosts } from "./costs.ts"
import { namesFor } from "./offers.ts"
import { loyaltyOf } from "./profiles.ts"
import { syncOrder } from "./settle.ts"
import { feeOf, ruleInForce } from "../../src/payments.ts"
import { feeRow } from "../payments/config.ts"
import { refuseWhileCharging } from "../payments/charging.ts"

export type QuoteInput = { source: OrderSource; orderType: RestaurantOrder["orderType"]; method: string | null; areaId: string | null; feeCents: number; customerId: number | null; newCustomer: boolean
  lines: Pick<OrderLine, "id" | "productId" | "name" | "quantity" | "changes">[]; asked: Omit<BenefitRequest, "expectedCents">
  /** Changing the benefits of a saved order. */
  orderId?: string }

/** Whether Novo pedido has anything to ask the server about. While false, orders are keyed in exactly as before. */
export async function programsOn() {
  const live = await db.offer.groupBy({ by: ["kind"], where: { status: "active" }, _count: true })
  return { offers: live.some(o => o.kind === "promotion"), loyalty: live.some(o => o.kind !== "promotion") }
}

/** What the Totem shows: the total and each discount. Names stay out when Limites says slips do not name offers. */
export async function totemQuote(lines: QuoteInput["lines"], orderType: "Dine in" | "Pickup"): Promise<TotemQuote> {
  const { priced } = await quote({ source: "Kiosk", orderType, method: null, areaId: null, feeCents: 0, customerId: null, newCustomer: false, lines, asked: noBenefits }), { printOffers } = await config(db)
  return { totalCents: priced.totalCents, items: priced.applied.flatMap(a => a.itemCents > 0 ? [{ name: printOffers ? a.name : "Desconto", cents: a.itemCents }] : []) }
}

/** The price an order would have now, with what the customer could still use. Reads only: nothing is held. */
export async function quote(input: QuoteInput): Promise<Quote> {
  return db.$transaction(async tx => {
    // A saved order keeps the prices and the hour it was accepted with.
    const saved = input.orderId ? await tx.order.findUnique({ where: { id: input.orderId }, include: { lines: { orderBy: { position: "asc" } }, delivery: true, pricing: true } }) : null
    const { items } = await currentMenu(tx), lines = saved ? (saved.pricing ? read(saved.pricing.data).lines : await acceptedLines(tx, saved)) : pricedLines(input.lines, items, input.source)
    const customerId = input.customerId === null ? null : await rootOf(tx, input.customerId), live = await liveOffers(tx, liveKinds)
    const sale = { source: input.source, orderType: input.orderType, method: input.method, areaId: input.areaId, feeCents: input.feeCents }
    const { pricing } = await priceSale(tx, sale, lines, customerId, input.asked, { newCustomer: input.newCustomer, except: input.orderId, live, ...(saved ? { at: +saved.createdAt } : {}) })
    const profile = customerId === null ? null : await tx.customer.findUnique({ where: { id: customerId }, select: { preferences: true, status: true } }), loyalty = customerId === null ? null : await loyaltyOf(tx, customerId)
    // What this same order holds can be used on it again.
    if (loyalty && saved) for (const u of await tx.benefitUse.findMany({ where: { orderId: saved.id, state: "reserved" }, select: { kind: true, points: true, itemCents: true } })) {
      loyalty.points.available += u.points
      if (u.kind === "cashback") loyalty.cashback.available += u.itemCents
    }
    const names = await namesFor(tx), day = clock().day, chosen = (id: number, grantId?: number) => input.asked.rewards.some(r => r.offerId === id && r.grantId === grantId)
    const rewards: Quote["rewards"] = []
    if (loyalty) {
      for (const g of loyalty.grants) if (!chosen(g.offerId, g.id)) rewards.push({ offerId: g.offerId, grantId: g.id, name: g.name, text: g.source + (g.expiresOn ? " · até " + g.expiresOn.split("-").reverse().join("/") : ""), points: 0, missing: 0, problem: null })
      const using = pricing.offers.reduce((sum, o) => sum + o.points, 0)
      for (const o of live) if (o.kind === "reward") {
        const def = o.definition as Reward, missing = def.points - (loyalty.points.available - using)
        if (!def.points || chosen(o.id) || (def.startsOn && def.startsOn > day) || (def.endsOn && def.endsOn < day)) continue
        // Within a fifth of the cost counts as nearly there. Farther ones stay out of the way.
        if (missing > def.points / 5) continue
        const { ok, failed } = judge({ all: true, groups: [{ all: true, items: conditionsOf(def.rules).filter(c => ["source", "type", "weekday", "hours"].includes(c.kind)) }] }, pricing.facts, pricing.lines)
        rewards.push({ offerId: o.id, name: o.name, text: def.text || describe("reward", def, names), points: def.points, missing: Math.max(0, missing), problem: await unavailable(tx, def, items) ?? (!ok && failed.length ? "Fora do horário ou do canal" : null) })
      }
    }
    const promotions = live.filter((o): o is Live<"promotion"> => o.kind === "promotion")
    const mine = customerId === null ? [] : await tx.coupon.findMany({ where: { customerId, status: "active", AND: [{ OR: [{ endsOn: null }, { endsOn: { gte: new Date(day) } }] }, { OR: [{ startsOn: null }, { startsOn: { lte: new Date(day) } }] }] }, include: { offer: { select: { name: true, status: true } }, _count: { select: { uses: { where: { state: { not: "released" } } } } } }, take: 20 })
    return { priced: pricing.priced, earned: await expected(tx, pricing), loyalty, preferences: (profile?.preferences ?? []) as Preference[], warning: profile?.status === "restricted" ? "Cliente com restrição. Leia as observações." : null, rewards,
      choices: promotions.filter(o => o.definition.trigger === "choice" && !input.asked.choices.includes(o.id)).map(o => ({ offerId: o.id, name: o.name, text: o.definition.text || describe("promotion", o.definition, names) })),
      coupons: mine.filter(c => c.offer.status === "active" && (c.maxUses === null || c._count.uses < c.maxUses) && !input.asked.codes.includes(c.code)).map(c => ({ code: c.code, name: c.offer.name, endsOn: dayOf(c.endsOn) })),
      asksMethod: promotions.some(o => o.definition.trigger !== "code" && conditionsOf(o.definition.rules).some(c => c.kind === "method")) }
  }, { timeout: 15_000 })
}
/** A free or discounted product that is off the menu or out of stock. Nothing is ever offered in its place. */
async function unavailable(tx: Tx, def: Reward, items: Awaited<ReturnType<typeof currentMenu>>["items"]) {
  const wanted = def.benefits.flatMap(b => "of" in b ? b.of.products : b.kind === "buyGet" ? b.get.products : [])
  if (!wanted.length) return null
  const found = items.filter(i => wanted.includes(i.id) && i.availability === "active")
  for (const item of found) if (await tracked(tx, requirements([{ quantity: 1, parts: item.parts.filter(p => !item.removable.includes(p.name)) }]))) return null
  return "Produto indisponível"
}

/** What an open order holds now, so the screen starts from it. The staff discount comes without its approval. */
export async function askedOf(orderId: string) {
  const order = await db.order.findUnique({ where: { id: orderId }, include: { pricing: true, delivery: true } })
  if (!order) return null
  const was = order.pricing && read(order.pricing.data), customer = order.customerId === null ? null : await db.customer.findUnique({ where: { id: (await rootOf(db, order.customerId))! }, select: { id: true, name: true } })
  return { method: was?.facts.method ?? order.preferredMethod ?? (order.delivery && order.delivery.collection !== "prepaid" ? order.delivery.collection : null), feeCents: was?.feeCents ?? order.delivery?.fee.times(100).toNumber() ?? 0, customer,
    asked: { codes: was?.offers.flatMap(o => o.code ?? []) ?? [], rewards: was?.offers.filter(o => o.kind === "reward").map(o => ({ offerId: o.offerId, ...(o.grantId ? { grantId: o.grantId } : {}) })) ?? [], choices: was?.offers.filter(o => o.kind === "promotion" && o.chosen).map(o => o.offerId) ?? [], cashback: was?.priced.cashbackCents ? was.cashback!.asked : 0, ...(was?.manual ? { manual: was.manual } : {}) } }
}

export type BenefitChange = { orderId: string; revision: number; method: string | null; asked: Asked; expectedCents: number; customerId?: number | null; approvedBy?: string; unlimited?: boolean }
/**
 * Changes the benefits of an open order before any payment, with today's offers and the prices already agreed. The kitchen
 * keeps its work: no ticket is touched.
 */
export async function changeBenefits(tx: Tx, who: By, body: BenefitChange) {
  await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${body.orderId} FOR UPDATE`
  await refuseWhileCharging(tx, body.orderId)
  const order = await tx.order.findUnique({ where: { id: body.orderId }, include: { lines: { orderBy: { position: "asc" } }, delivery: true, pricing: true, payments: activeReceipts, courtesies: { where: { revokedAt: null } } } })
  check(order && !order.canceledAt && order.status !== "completed" && order.revision === body.revision, "O pedido mudou. Confira antes de continuar.")
  check(!order.payments.length, "Pedido com pagamento registrado. Estorne antes de mudar os benefícios.")
  check(!order.courtesies.length, "Desfaça a cortesia antes de mudar os benefícios.")
  check(!order.onlinePaid && order.source !== "iFood", "Pedido do iFood não recebe benefícios.")
  check(!order.delivery || ["waiting", "assigned", "returned"].includes(order.delivery.state), "Esta entrega já saiu.")
  await lockCrm(tx)
  const was = order.pricing && read(order.pricing.data), customerId = body.customerId === undefined ? order.customerId === null ? null : await rootOf(tx, order.customerId) : body.customerId
  if (body.customerId !== undefined && body.customerId !== null) check(await tx.customer.count({ where: { id: body.customerId, mergedIntoId: null, anonymizedAt: null } }), "Cliente não encontrado.")
  const feeCents = was ? was.feeCents : order.delivery?.fee.times(100).toNumber() ?? 0
  const lines = was?.lines ?? await acceptedLines(tx, order), at = +order.createdAt
  // The day and hour are the order's: opening the Caixa later does not lose a happy hour, or gain one.
  // At the door the method is the one agreed for it, whatever the screen sent.
  const method = order.delivery && order.delivery.collection !== "prepaid" ? order.delivery.collection : body.method
  const { pricing, settings } = await priceSale(tx, { source: order.source, orderType: order.orderType as RestaurantOrder["orderType"], method, areaId: order.delivery?.areaId ?? null, feeCents }, lines, customerId, body.asked, { at, except: order.id })
  check(pricing.priced.totalCents === body.expectedCents, changedTotal(pricing.priced.totalCents))
  checkManual(pricing.priced, settings.manualPercent, body.unlimited)
  const cash = order.delivery?.collection === "cash" ? order.delivery.tendered : null
  check(!cash || cash.equals(order.total) || cash.gte(amount(pricing.priced.totalCents)), "O novo total passa do valor combinado para troco. Altere o troco em Editar pedido antes.")
  const change = body.customerId !== undefined && body.customerId !== order.customerId
  if (change) {
    // Another person never inherits what was held for the first one.
    await holdBenefits(tx, order.id, order.customerId === null ? null : await rootOf(tx, order.customerId), { ...pricing, offers: [], manual: undefined, cashback: undefined, priced: { ...pricing.priced, applied: [], manualCents: 0, cashbackCents: 0 } }, who)
    await tx.order.update({ where: { id: order.id }, data: { customerId: body.customerId } })
  }
  const total = amount(pricing.priced.totalCents)
  await tx.order.update({ where: { id: order.id }, data: { ...columns(pricing.priced), total, preferredMethod: order.delivery ? order.preferredMethod : body.method ?? order.preferredMethod, revision: { increment: 1 } } })
  if (order.delivery) await tx.delivery.update({ where: { orderId: order.id }, data: { fee: amount(pricing.priced.feeCents - pricing.priced.feeDiscountCents), version: { increment: 1 }, ...(order.delivery.tendered?.equals(order.total) ? { tendered: total } : {}),
    events: { create: { ...who, state: order.delivery.state, courierId: order.delivery.courierId, reason: "Benefícios alterados" } } } })
  await holdBenefits(tx, order.id, customerId, pricing, who, body.approvedBy)
  await syncOrder(tx, order.id, who)
  await record(tx, who, "Benefícios do pedido", "#" + order.number, `${pricing.priced.applied.map(a => a.name).join(", ") || "Sem ofertas"} · total ${(+order.total).toFixed(2)} → ${total.toFixed(2)}${body.approvedBy ? " · aprovado por " + body.approvedBy : ""}`.replaceAll(".", ","), customerId === null ? {} : { customerId })
}
type Saved = { id: string; source: OrderSource; menuVersion: number | null; total: { times: (n: number) => { toNumber: () => number } }; delivery: { fee: { times: (n: number) => { toNumber: () => number } } } | null; lines: { id: string; productId: string | null; name: string; quantity: number; choices: unknown }[] }
/** Prices of an order saved without benefits, from the menu it was accepted under. Refused when they do not add up to what was agreed. */
export async function acceptedLines(tx: Tx, order: Saved): Promise<CostedLine[]> {
  const menu = order.menuVersion === null ? null : await tx.menuRevision.findUnique({ where: { version: order.menuVersion } })
  check(menu && order.lines.every(l => l.productId), "Este pedido é antigo e não aceita benefícios.")
  const lines = pricedLines(order.lines.map(l => ({ id: l.id, productId: l.productId!, name: l.name, quantity: l.quantity, changes: (l.choices ?? {}) as Record<string, string> })), menu.items as never, order.source)
  check(lines.reduce((sum, l) => sum + l.units * l.unitCents, 0) === order.total.times(100).toNumber() - (order.delivery?.fee.times(100).toNumber() ?? 0), "Os preços deste pedido mudaram depois de aceito. Ele não aceita benefícios.")
  return lines
}

/** The total an edit would reach under the terms the customer already has. For the correction screen, which confirms it before saving. */
export async function previewEdit(orderId: string, change: { lines?: QuoteInput["lines"]; feeCents?: number; areaId?: string | null; method?: string | null }) {
  return db.$transaction(async tx => {
    const order = await tx.order.findUnique({ where: { id: orderId }, include: { pricing: true, lines: true } })
    if (!order?.pricing) return null
    const was = read(order.pricing.data), { items } = await currentMenu(tx), same = (a: Record<string, string> | undefined, b: unknown) => JSON.stringify(Object.entries(a ?? {}).sort()) === JSON.stringify(Object.entries((b ?? {}) as object).sort())
    // Units already agreed keep their price while the edit only adds; otherwise the correction prices everything again.
    const adds = change.lines && order.lines.every(old => change.lines!.filter(l => l.productId === old.productId && same(l.changes, old.choices)).reduce((n, l) => n + l.quantity, 0) >= order.lines.filter(o => o.productId === old.productId && same(o.choices as Record<string, string>, old.choices)).reduce((n, o) => n + o.quantity, 0))
    let lines: Pricing["lines"] | undefined
    if (change.lines) {
      const fresh = pricedLines(change.lines, items, order.source)
      if (!adds) lines = fresh
      else {
        const left = new Map(order.lines.map(o => [o.id, o.quantity]))
        lines = [...was.lines]
        for (const l of fresh) {
          const old = change.lines.find(x => x.id === l.id)!
          let units = l.units
          for (const o of order.lines) if (o.productId === l.productId && same(old.changes, o.choices)) { const n = Math.min(units, left.get(o.id)!); left.set(o.id, left.get(o.id)! - n); units -= n }
          if (units) lines.push({ ...l, id: "new-" + l.id, units })
        }
      }
    }
    const { priced } = await repriceOrder(tx, was, { ...change, lines })
    return { priced, itemsCents: priced.itemsCents - priced.discountCents - priced.cashbackCents, feeCents: priced.feeCents - priced.feeDiscountCents }
  })
}

// ---- Simulator

export type SimulationInput = Omit<QuoteInput, "orderId" | "newCustomer"> & { day: string; minute: number; shopper: Omit<Shopper, "id"> | null; points: number; cashback: number; terminalId?: string }
/** The same calculation as a sale, on any day and for a made-up customer. It only reads. */
export async function simulate(input: SimulationInput, costs: boolean) {
  return db.$transaction(async tx => {
    const { items } = await currentMenu(tx), lines = pricedLines(input.lines, items, input.source), at = Date.parse(input.day + "T00:00:00-03:00") + input.minute * 60_000
    const sale = { source: input.source, orderType: input.orderType, method: input.method, areaId: input.areaId, feeCents: input.orderType === "Delivery" ? input.feeCents : 0 }, live = await liveOffers(tx, liveKinds)
    const customer: Shopper | null | undefined = input.customerId !== null ? undefined : input.shopper && { id: 0, ...input.shopper }
    const customerId = input.customerId === null ? null : await rootOf(tx, input.customerId)
    // A made-up customer has no balance to read, so its rewards and cashback are judged here with the numbers typed.
    const invented = customerId === null && !!customer, asked = invented ? { ...input.asked, rewards: [], cashback: 0 } : input.asked
    const { pricing, candidates, settings } = await priceSale(tx, sale, lines, customerId, asked, { at, live, ...(customer === undefined ? {} : { only: customer }) })
    let priced = pricing.priced, offers = pricing.offers
    if (invented) {
      const extra = input.asked.rewards.flatMap(r => { const o = live.find(o => o.kind === "reward" && o.id === r.offerId) as Live<"reward"> | undefined; return o ? [{ offerId: o.id, version: o.version, kind: "reward" as const, name: o.name, points: o.definition.points, chosen: true, def: o.definition, blocked: o.definition.points > input.points ? "Pontos insuficientes" : undefined }] : [] })
      const cashback = live.find((o): o is Live<"cashback"> => o.kind === "cashback"), all: Candidate[] = [...candidates, ...extra]
      priced = evaluate({ lines: pricing.lines, feeCents: sale.feeCents, facts: pricing.facts, candidates: all, manual: input.asked.manual, guard: settings.guard, ...(cashback && input.asked.cashback ? { cashback: { offerId: cashback.id, version: cashback.version, name: cashback.name, asked: input.asked.cashback, available: input.cashback, rules: cashback.definition.use } } : {}) })
      offers = priced.applied.map(a => { const { def: _d, blocked: _b, ...c } = all.find(c => c.offerId === a.offerId && c.couponId === a.couponId)!; return c })
    }
    const whole = { ...pricing, priced, offers }, cost = await neededCosts(tx, lines), day = today()
    const rule = input.method ? ruleInForce((await tx.paymentFee.findMany({ where: { methodId: input.method } })).map(feeRow), input.method, input.terminalId ?? null, day) : undefined
    const category = input.method ? (await tx.paymentMethod.findUnique({ where: { id: input.method }, select: { category: true } }))?.category : undefined
    const fee = category === "cash" || category === "customerCredit" ? 0 : rule ? feeOf(priced.totalCents, rule) : null
    const contribution = cost.missing || fee === null ? null : priced.totalCents - cost.cents - fee
    return { priced, facts: pricing.facts as Facts, lines: pricing.lines, earned: await expected(tx, whole), rewards: live.flatMap(o => o.kind === "reward" && (o.definition as Reward).points ? [{ offerId: o.id, name: o.name, points: (o.definition as Reward).points }] : []),
      costs: costs ? { ingredientsCents: cost.cents, missing: cost.missing, feeCents: fee, contributionCents: contribution, margin: contribution === null || !priced.totalCents ? null : contribution / priced.totalCents } : null }
  }, { timeout: 15_000 })
}
