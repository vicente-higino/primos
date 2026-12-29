import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { restaurant } from "./payment-tools.ts"
import { audit, filled, plain as simple } from "./operations.ts"
import { db } from "../server/db.ts"
import { currentMenu } from "../server/menu.ts"
import { changeOrder, listOrders, searchOrders } from "../server/orders.ts"
import type { BenefitRequest, OfferRow, Profile, ProfileFields, Quote } from "../src/crm/model.ts"
import { noBenefits } from "../src/crm/model.ts"
import { always, everyItem, type Benefit, type CashbackProgram, type Condition, type Definitions, type OfferKind, type PointsProgram, type Promotion, type Reward, type Rules, type StampCard } from "../src/crm/offers.ts"
import { financialDate } from "../src/finance.ts"
import { prepare } from "../src/recipes.ts"

export const today = () => financialDate(Date.now())
export const when = (...items: Condition[]): Rules => ({ all: true, groups: [{ all: true, items }] })
const earning = { rules: always, of: everyItem, minCents: 0, includeFee: false, includeDiscounted: true, includeCashback: false, whenRedeeming: true, methods: [], rounding: "down" as const, holdDays: 0, enrolled: false }
export const promotion = (benefits: Benefit | Benefit[], part: Partial<Promotion> = {}): Promotion => ({ text: "", internal: "", trigger: "auto", priority: 0, combine: "together", group: "", rules: always, limits: {}, ...part, benefits: [benefits].flat() })
export const reward = (benefits: Benefit | Benefit[], part: Partial<Reward> = {}): Reward => ({ text: "", instructions: "", points: 0, combine: "together", rules: always, limits: {}, ...part, benefits: [benefits].flat() })
export const points = (part: Partial<PointsProgram> = {}): PointsProgram => ({ ...earning, term: "pontos", earn: { mode: "amount", cents: 100, points: 1 }, welcome: 0, ...part })
export const cashback = (part: Partial<CashbackProgram> = {}): CashbackProgram => ({ ...earning, percent: 500, cents: 0, first: 0, use: { minCents: 0, percent: 10_000, withOffers: true, methods: [] }, ...part })
export const card = (rewardId: number, part: Partial<StampCard> = {}): StampCard => ({ text: "", of: everyItem, rules: always, needed: 3, perUnit: true, minCents: 0, rewardId, repeat: true, carry: true, enrolled: false, ...part })

/** The payments harness plus Clientes and Promoções. Everything goes through the HTTP routes. */
export async function crm() {
  const base = await restaurant(), { call, boss } = base
  const send = (action: string, body: object, headers = boss, requestId: string = randomUUID()) => call<{ ok: boolean; id?: number | string }>("POST", "crm", headers, { action, requestId, ...body })
  const run = async (action: string, body: object, headers = boss) => { const reply = await send(action, body, headers); assert.equal(reply.status, 200, action + ": " + reply.error); return reply.data.id as number }
  const refused = async (action: string, body: object, message: RegExp, headers = boss, status = 409) => { const reply = await send(action, body, headers); assert.equal(reply.status, status, action + ": " + JSON.stringify(reply.data)); assert.match(reply.error!, message) }
  const get = async <T>(path: string, headers = boss) => { const reply = await call<T>("GET", "crm/" + path, headers); assert.equal(reply.status, 200, path + ": " + reply.error); return reply.data }
  const row = async (id: number) => { const { kind } = await db.offer.findUniqueOrThrow({ where: { id } }); return (await get<OfferRow[]>("offers?kinds=" + kind)).find(o => o.id === id)! }
  const draft = <K extends OfferKind>(kind: K, name: string, definition: Definitions[K], more: object = {}) => run("saveOffer", { kind, name, campaignId: null, definition, ...more })
  const publish = async (id: number, more: object = {}) => run("publishOffer", { id, revision: (await db.offer.findUniqueOrThrow({ where: { id } })).revision, ...more })
  const status = async (id: number, status: string) => run("setOffer", { id, revision: (await db.offer.findUniqueOrThrow({ where: { id } })).revision, status })
  const offer = async <K extends OfferKind>(kind: K, name: string, definition: Definitions[K], more: object = {}) => { const id = await draft(kind, name, definition, more); await publish(id, kind === "cashback" ? { accept: true } : {}); return id }
  let phone = 21_970_000_000
  const fields = (name: string, part: Partial<ProfileFields> = {}): ProfileFields => ({ name, phone: String(++phone), shared: false, preferredName: "", business: false, whatsapp: "", email: "", document: "", birthday: null, origin: "", preferredSource: null, preferredMethod: null, status: "active", phones: [], addresses: [], preferences: [], tagIds: [], ...part })
  const person = async (name: string, part: Partial<ProfileFields> = {}) => run("saveProfile", { fields: fields(name, part) })
  const profile = (id: number) => get<Profile>("customers/" + id)
  const menu = await currentMenu(), plain = menu.items.filter(i => simple(i) && !i.components?.length && i.availability === "active")
  type Ask = Partial<Omit<BenefitRequest, "expectedCents">> & { expectedCents?: number }
  type Input = { customerId?: number; items?: [index: number, quantity: number][]; ask?: Ask | null; part?: Record<string, unknown>; headers?: typeof boss }
  const lines = (items: [number, number][] = [[0, 1]]) => items.map(([i, quantity]) => ({ productId: plain[i].id, name: plain[i].name, id: randomUUID(), quantity, stations: [plain[i].station], changes: filled(plain[i]) }))
  const subtotal = (items: [number, number][] = [[0, 1]]) => items.reduce((sum, [i, q]) => sum + Math.round(prepare(plain[i], filled(plain[i])).price * 100) * q, 0)
  const quote = async ({ customerId, items, ask, part = {}, headers = boss }: Input) => { const { expectedCents: _, ...asked } = ask ?? {}, d = part.delivery as { fee: string; areaId?: string; collection: string } | undefined
    return call<Quote>("POST", "crm/quote", headers, { source: part.source ?? "Counter", orderType: part.orderType ?? "Pickup", method: part.preferredMethod ?? (d && d.collection !== "prepaid" ? d.collection : null), areaId: d?.areaId ?? null, feeCents: d ? Math.round(Number(d.fee) * 100) : 0, customerId: customerId ?? null, newCustomer: false, lines: lines(items).map(({ stations: _s, ...l }) => l), asked: { ...noBenefits, ...asked } }) }
  /** A quoted order, sent with the total the quote gave. */
  const place = async (input: Input = {}) => {
    const { customerId, items, ask = {}, part = {}, headers = boss } = input, now = new Date().toISOString()
    const customer = customerId === undefined ? null : await db.customer.findUniqueOrThrow({ where: { id: customerId } })
    let total = subtotal(items) + (part.delivery ? Math.round(Number((part.delivery as { fee: string }).fee) * 100) : 0), expectedCents = ask?.expectedCents
    if (ask && expectedCents === undefined) { const q = await quote(input); if (q.status !== 200) return q as never; expectedCents = q.data.priced.totalCents }
    if (expectedCents !== undefined) total = expectedCents
    return call<{ id: string; total: number; number: string; revision: number; benefits?: { discount: number; cashback: number; fee: number } }>("POST", "orders", headers, { id: randomUUID(), menuVersion: menu.version, customer: customer?.name ?? "Teste", customerId, customerVersion: customer?.version, orderType: "Pickup", createdAt: now, promisedAt: now, status: "new", source: "Counter", total: total / 100, lines: lines(items),
      ...part, ...(ask ? { benefits: { ...noBenefits, ...ask, expectedCents } } : {}) })
  }
  const sold = async (input: Input = {}) => { const reply = await place(input); assert.equal(reply.status, 201, reply.error); return reply.data }
  const cook = async (id: string) => { const o = (await listOrders()).find(o => o.id === id)!; for (const { station } of o.stationTasks) for (const status of ["preparing", "ready"] as const) assert.ok("order" in await changeOrder(id, { station, status }, audit, o.revision)) }
  const settle = async (o: { id: string; total: number }, method = "pix") => { const revision = (await db.order.findUniqueOrThrow({ where: { id: o.id } })).revision, reply = await base.pay(o, method, { revision }); assert.equal(reply.status, 200, reply.error) }
  /** Sold, paid, cooked and handed over. */
  const finish = async (input: Input = {}, method = "pix") => { const o = await sold(input); await settle(o, method); await cook(o.id); const { revision } = await db.order.findUniqueOrThrow({ where: { id: o.id } }), done = await changeOrder(o.id, { status: "completed" }, audit, revision); assert.ok("order" in done, JSON.stringify(done)); return o }
  const correct = async (id: string, body: Record<string, unknown>) => {
    // Older ones leave the live list and are found by number, as on the screen.
    const o = (await listOrders()).find(o => o.id === id) ?? (await searchOrders((await db.order.findUniqueOrThrow({ where: { id } })).number)).orders.find(o => o.id === id)!, receipts = o.receipt ? (o.receipt.parts ?? [o.receipt]).map(p => p.id) : []
    return call("POST", "corrections", boss, { orderId: id, status: o.status, revision: o.revision ?? 0, paymentId: receipts[0] ?? null, ...(receipts.length > 1 ? { paymentIds: receipts } : {}), deliveryVersion: o.delivery?.version ?? null, reason: "Teste", shiftId: 1, confirmed: true, requestId: randomUUID(), ...body })
  }
  /** Ledger rules that must hold at any moment, for every customer. */
  async function reconcile() {
    const [bad] = await db.$queryRaw<{ over: number; cover: number; mixed: number; owed: number }[]>`SELECT
      (SELECT count(*)::int FROM (SELECT l.id FROM "WalletEntry" l JOIN "WalletSplit" s ON s."lotId" = l.id GROUP BY l.id, l.amount HAVING sum(s.amount) > l.amount) x) AS over,
      (SELECT count(*)::int FROM (SELECT o.id FROM "WalletEntry" o JOIN "WalletSplit" s ON s."outId" = o.id GROUP BY o.id, o.amount HAVING sum(s.amount) > -o.amount) x) AS cover,
      (SELECT count(*)::int FROM "WalletSplit" s JOIN "WalletEntry" o ON o.id = s."outId" JOIN "WalletEntry" l ON l.id = s."lotId" WHERE o.currency <> l.currency OR o."customerId" <> l."customerId") AS mixed,
      (SELECT count(*)::int FROM "BenefitUse" u WHERE u.state = 'released' AND u.points > 0 AND (SELECT coalesce(sum(amount), 0) FROM "WalletEntry" w WHERE w."orderId" = u."orderId" AND w.currency = 'points' AND w.kind IN ('redeem', 'restore')) < -(SELECT coalesce(sum(v.points), 0) FROM "BenefitUse" v WHERE v."orderId" = u."orderId" AND v.state <> 'released')) AS owed`
    assert.deepEqual(bad, { over: 0, cover: 0, mixed: 0, owed: 0 })
  }
  return { ...base, send, run, refused, get, row, draft, publish, status, offer, fields, person, profile, menu, plain, lines, subtotal, quote, place, sold, cook, settle, finish, correct, reconcile, close: () => db.$disconnect() }
}
