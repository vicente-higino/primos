import writeExcelFile from "write-excel-file/node"
import { z } from "zod"
import { channelList, consentSources, customerStatuses, defaultConfig, objectives, preferenceKinds, timelineKinds, tones, type CrmConfig } from "../../src/crm/model.ts"
import { type Definitions, type OfferKind } from "../../src/crm/offers.ts"
import { sheetFields } from "../../src/crm/sheets.ts"
import { rhythmList } from "../../src/crm/rhythm.ts"
import { groupKeys } from "../../src/crm/groups.ts"
import { valueBands } from "../../src/crm/value.ts"
import { toCsv } from "../../src/csv.ts"
import { validPeriod } from "../../src/finance.ts"
import { resolvePermissions, type Permission } from "../../src/permissions.ts"
import { approve } from "../approval.ts"
import { check, config, record, today, type Operator, type Tx } from "../crm/common.ts"
import { audiences } from "../crm/audiences.ts"
import { avoidFor, opportunities, suggestionRules } from "../crm/baskets.ts"
import { changeCoupon, couponPage, couponUses, createCoupons } from "../crm/coupons.ts"
import { customerStats, timeline } from "../crm/history.ts"
import { insights, overview, promise, results, rfm } from "../crm/insights.ts"
import { loyaltyResults } from "../crm/loyalty.ts"
import { duplicates, mergeCustomers, mergePreview, undoMerge } from "../crm/merge.ts"
import * as offers from "../crm/offers.ts"
import { anonymize, anonymizeCheck, closeReview, customerCopy, reviewRows } from "../crm/privacy.ts"
import * as profiles from "../crm/profiles.ts"
import { askedOf, changeBenefits, previewEdit, quote, simulate, totemQuote } from "../crm/quote.ts"
import { archiveSegment, membersOf, saveSegment, segmentList, segmentMembers, setMembers } from "../crm/segments.ts"
import { customerValue, lifeCounts, second } from "../crm/retention.ts"
import { decideReferral } from "../crm/settle.ts"
import { customerSheet, exportRows } from "../crm/sheets.ts"
import { setTier } from "../crm/tiers.ts"
import { deliveryPlan } from "../areas.ts"
import { db } from "../db.ts"
import { ordersChanged } from "../live.ts"
import { counting, refuseWhileCounting } from "../cash.ts"
import { currentMenu } from "../menu.ts"
import { repeated } from "../once.ts"
import { paymentConfig } from "../payments/config.ts"
import { key, method, point, source, version } from "./common.ts"
import { forbidden, InputError, operator, parse, readBounded, readJson, type Api, type RequestContext } from "./context.ts"

const words = (max = 240) => z.string().max(max), day = z.iso.date().refine(d => d >= "2000-01-01" && d <= "2100-12-31"), cents = z.int().min(0).max(99_999_999), percent = z.int().min(0).max(10_000), units = z.int().min(1).max(1_000), id = z.string().regex(/^[\w-]{1,64}$/)
const keysOf = <T extends object>(o: T) => Object.keys(o) as [keyof T & string, ...(keyof T & string)[]]
const list = <T extends z.ZodType>(item: T, max = 100) => z.array(item).max(max), some = <T extends z.ZodType>(item: T, max = 100) => list(item, max).min(1)
const orderType = z.enum(["Dine in", "Pickup", "Delivery"]), time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)

// ---- What a manager can configure. Everything is a fixed shape; nothing is ever run.
const selector = z.strictObject({ products: list(id, 500), categories: list(words(80)), options: list(words(80)), notProducts: list(id, 500), notCategories: list(words(80)) })
const no = { not: z.boolean().optional() }, span = { min: z.int().min(0).optional(), max: z.int().min(0).optional() }, around = { before: z.int().min(0).max(60), after: z.int().min(0).max(60) }
const condition = z.discriminatedUnion("kind", [
  z.strictObject({ ...no, kind: z.literal("subtotal"), ...span }), z.strictObject({ ...no, kind: z.literal("items"), of: selector, units: units.optional(), cents: cents.optional() }),
  z.strictObject({ ...no, kind: z.literal("source"), in: some(source) }), z.strictObject({ ...no, kind: z.literal("type"), in: some(orderType) }), z.strictObject({ ...no, kind: z.literal("method"), in: some(method) }), z.strictObject({ ...no, kind: z.literal("area"), in: some(id) }),
  z.strictObject({ ...no, kind: z.literal("weekday"), in: some(z.int().min(1).max(7), 7) }), z.strictObject({ ...no, kind: z.literal("hours"), from: time, to: time }).refine(c => c.from !== c.to), z.strictObject({ ...no, kind: z.literal("identified") }),
  z.strictObject({ ...no, kind: z.literal("tag"), in: some(key) }), z.strictObject({ ...no, kind: z.literal("segment"), in: some(key) }), z.strictObject({ ...no, kind: z.literal("tier"), in: some(id) }), z.strictObject({ ...no, kind: z.literal("first") }),
  z.strictObject({ ...no, kind: z.literal("purchases"), ...span }), z.strictObject({ ...no, kind: z.literal("spent"), ...span }), z.strictObject({ ...no, kind: z.literal("away"), days: z.int().min(1).max(3650) }),
  z.strictObject({ ...no, kind: z.literal("birthday"), ...around }), z.strictObject({ ...no, kind: z.literal("anniversary"), of: z.enum(["registration", "purchase"]), ...around }),
])
const rules = z.strictObject({ all: z.boolean(), groups: list(z.strictObject({ all: z.boolean(), items: list(condition, 20) }), 10) })
const benefit = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("percent"), percent: percent.min(1), of: selector, minUnits: units.optional() }), z.strictObject({ kind: z.literal("amount"), cents: cents.min(1), of: selector, each: z.boolean().optional() }), z.strictObject({ kind: z.literal("price"), cents, of: selector }),
  z.strictObject({ kind: z.literal("buyGet"), buy: selector, units, get: selector, gets: units, percent: percent.min(1), sets: units.optional() }), z.strictObject({ kind: z.literal("bundle"), parts: some(z.strictObject({ of: selector, units }), 8), cents, sets: units.optional() }),
  z.strictObject({ kind: z.literal("steps"), of: selector, by: z.enum(["cents", "units"]), steps: some(z.strictObject({ from: z.int().min(1).max(99_999_999), percent: percent.min(1) }), 10) }), z.strictObject({ kind: z.literal("option"), options: some(words(80).min(1), 40), of: selector, units, percent: percent.min(1) }),
  z.strictObject({ kind: z.literal("delivery"), mode: z.enum(["free", "percent", "amount", "fixed"]), value: z.int().min(0).max(1_000_000) }).refine(b => b.mode !== "percent" || b.value <= 10_000), z.strictObject({ kind: z.literal("points"), factor: z.int().min(100).max(1_000), bonus: z.int().min(0).max(1_000_000) }),
  z.strictObject({ kind: z.literal("cashback"), percent, cents }), z.strictObject({ kind: z.literal("coupon"), offerId: key, days: z.int().min(1).max(365) }),
])
const count = z.int().min(1).max(10_000_000).optional(), limits = z.strictObject({ total: count, perCustomer: count, perDay: count, perYear: count, budget: cents.min(1).optional() }), period = { startsOn: day.optional(), endsOn: day.optional() }, combine = z.enum(["alone", "group", "together"])
const earning = { ...period, rules, of: selector, minCents: cents, includeFee: z.boolean(), includeDiscounted: z.boolean(), includeCashback: z.boolean(), whenRedeeming: z.boolean(), methods: list(method, 40), rounding: z.enum(["down", "nearest", "up"]), holdDays: z.int().min(0).max(365), validDays: z.int().min(1).max(3650).optional(), enrolled: z.boolean() }
const gift = z.discriminatedUnion("kind", [z.strictObject({ kind: z.literal("points"), amount: units.max(1_000_000), days: z.int().min(1).max(3650).optional() }), z.strictObject({ kind: z.literal("cashback"), amount: cents.min(1), days: z.int().min(1).max(3650).optional() }), z.strictObject({ kind: z.literal("coupon"), offerId: key, days: z.int().min(1).max(365) }), z.strictObject({ kind: z.literal("none") })])
const definitions = {
  promotion: z.strictObject({ ...period, text: words(300), internal: words(1000), trigger: z.enum(["auto", "code", "choice"]), priority: z.int().min(0).max(100), combine, group: words(40), rules, benefits: list(benefit, 8), maxCents: cents.min(1).optional(), limits }),
  reward: z.strictObject({ ...period, text: words(300), instructions: words(500), points: z.int().min(0).max(10_000_000), combine: z.enum(["alone", "together"]), rules, benefits: list(benefit, 8), maxCents: cents.min(1).optional(), limits, validDays: z.int().min(1).max(3650).optional() }),
  points: z.strictObject({ ...earning, term: words(30).min(1), earn: z.discriminatedUnion("mode", [z.strictObject({ mode: z.literal("amount"), cents: cents.min(1), points: units.max(100_000) }), z.strictObject({ mode: z.literal("order"), points: units.max(100_000) }), z.strictObject({ mode: z.literal("items"), points: units.max(100_000) })]), maxPerOrder: count, maxPerDay: count, welcome: z.int().min(0).max(1_000_000) }),
  cashback: z.strictObject({ ...earning, percent, cents, maxPerOrder: cents.min(1).optional(), maxPerMonth: cents.min(1).optional(), first: percent, use: z.strictObject({ minCents: cents, percent: percent.min(1), withOffers: z.boolean(), methods: list(method, 40) }) }),
  card: z.strictObject({ ...period, text: words(300), of: selector, rules, needed: z.int().min(2).max(100), perUnit: z.boolean(), minCents: cents, maxPerOrder: count, maxPerDay: count, validDays: z.int().min(1).max(3650).optional(), rewardId: key, repeat: z.boolean(), carry: z.boolean(), enrolled: z.boolean() }),
  tiers: z.strictObject({ ...period, period: z.enum(["always", "days", "month", "year"]), days: z.int().min(1).max(3650), graceDays: z.int().min(0).max(365), levels: list(z.strictObject({ id, name: words(30).min(1), tone: z.enum(keysOf(tones)), spentCents: cents, orders: z.int().min(0).max(100_000), points: z.int().min(100).max(1_000), cashback: percent, benefits: words(300) }), 8).refine(l => new Set(l.map(x => x.id)).size === l.length) }),
  referral: z.strictObject({ ...period, minCents: cents, referrer: gift, referred: gift, holdDays: z.int().min(0).max(365), perMonth: count, total: count }),
} satisfies { [K in OfferKind]: z.ZodType<Definitions[K]> }
const offerShape = z.discriminatedUnion("kind", keysOf(definitions).map(kind => z.object({ kind: z.literal(kind), name: words(80), campaignId: key.nullable(), id: key.optional(), revision: version.optional(), definition: definitions[kind] })) as never) as unknown as z.ZodType<Parameters<typeof offers.saveOffer>[2]>

const reach = { min: z.int().min(0).max(99_999_999).optional(), max: z.int().min(0).max(99_999_999).optional() }, lately = { days: z.int().min(1).max(3650).optional() }
const segmentTest = z.discriminatedUnion("field", [z.strictObject({ ...no, field: z.literal("registered"), days: z.int().min(1).max(3650) }), z.strictObject({ ...no, field: z.literal("purchases"), ...reach, ...lately }), z.strictObject({ ...no, field: z.literal("spent"), ...reach, ...lately }), z.strictObject({ ...no, field: z.literal("ticket"), ...reach }), z.strictObject({ ...no, field: z.literal("last"), ...reach }), z.strictObject({ ...no, field: z.literal("first"), ...reach }), z.strictObject({ ...no, field: z.literal("visited"), ...reach }), z.strictObject({ ...no, field: z.literal("rhythm"), in: list(z.enum(rhythmList), 5) }), z.strictObject({ ...no, field: z.literal("spendsLess") }),
  z.strictObject({ ...no, field: z.literal("recovered"), gap: z.int().min(1).max(3650), days: z.int().min(1).max(3650) }), z.strictObject({ ...no, field: z.literal("product"), in: list(id), ...lately }), z.strictObject({ ...no, field: z.literal("category"), in: list(words(80)), ...lately }), z.strictObject({ ...no, field: z.literal("source"), in: list(source), ...lately }), z.strictObject({ ...no, field: z.literal("type"), in: list(orderType), ...lately }),
  z.strictObject({ ...no, field: z.literal("method"), in: list(method), ...lately }), z.strictObject({ ...no, field: z.literal("area"), in: list(id), ...lately }), z.strictObject({ ...no, field: z.literal("tier"), in: list(id) }), z.strictObject({ ...no, field: z.literal("tag"), in: list(key) }), z.strictObject({ ...no, field: z.literal("consent"), in: list(z.enum(channelList)) }), z.strictObject({ ...no, field: z.literal("birthday") }),
  z.strictObject({ ...no, field: z.literal("points"), min: z.int().min(1).optional(), expiring: z.int().min(1).max(365).optional() }), z.strictObject({ ...no, field: z.literal("cashback"), min: z.int().min(1).optional(), expiring: z.int().min(1).max(365).optional() }), z.strictObject({ ...no, field: z.literal("reward"), expiring: z.int().min(1).max(365).optional() }), z.strictObject({ ...no, field: z.literal("coupon") }), z.strictObject({ ...no, field: z.literal("enrolled") })])
const segmentRules = z.strictObject({ all: z.boolean(), groups: list(z.strictObject({ all: z.boolean(), items: list(segmentTest, 20) }), 10) })

const address = z.object({ label: words(40), address: words(240), reference: words(160), point: point.optional(), instructions: words().optional(), archived: z.boolean().optional(), areaId: id.optional(), street: words().optional(), number: words(20).optional(), complement: words().optional(), district: words().optional(), city: words().optional(), state: words(2).optional(), cep: words(9).optional() })
const fields = z.object({ name: words(120), phone: words(24), shared: z.boolean(), preferredName: words(60), business: z.boolean(), whatsapp: words(24), email: words(160), document: words(24), birthday: z.object({ day: z.int().min(1).max(31), month: z.int().min(1).max(12), year: z.int().min(1900).max(2100).nullable() }).nullable(), origin: words(60), preferredSource: source.nullable(), preferredMethod: method.nullable(),
  status: z.enum(keysOf(customerStatuses)), phones: list(z.object({ phone: words(24), label: words(40) }), 20), addresses: list(address, 200), preferences: list(z.object({ kind: z.enum(keysOf(preferenceKinds)), text: words(120) }), 40), tagIds: list(key, 40) })
const terms = { customerId: key.nullish(), segmentId: key.nullish(), startsOn: day.nullish(), endsOn: day.nullish(), maxUses: count.nullable(), perCustomer: count.nullable(), perDay: count.nullable(), minCents: cents.nullish(), maxDiscountCents: cents.min(1).nullish() }
const campaign = z.object({ name: words(80), description: words(500), objective: z.enum(keysOf(objectives)), segmentId: key.nullable(), startsOn: day, endsOn: day, budget: cents.min(1).nullable(), maxUses: count.unwrap().nullable(), perCustomer: count.unwrap().nullable(), owner: words(60), notes: words(1000) })
const settings = z.object({ version, guard: z.strictObject({ maxPercent: percent.min(1).optional(), maxCents: cents.min(1).optional(), minCents: cents.optional(), exclude: selector.optional() }), marginPercent: percent.nullable(), marginHard: z.boolean(), dailyBudget: cents.min(1).nullable(), manualPercent: percent, policy: words(500), printOffers: z.boolean(), printPoints: z.boolean(),
  activeDays: z.int().min(1).max(365), recoveredDays: z.int().min(1).max(730), maxMessagesPerMonth: z.int().min(0).max(31), rfm: z.strictObject({ days: z.int().min(30).max(1095), recent: z.int().min(1).max(365), stale: z.int().min(2).max(730), often: z.int().min(2).max(1000), spentCents: cents, minimum: z.int().min(5).max(1000) }).refine(r => r.stale > r.recent) })
const template = z.object({ id: key.optional(), version: version.optional(), name: words(80).min(1), channel: z.enum(channelList), purpose: words(40).min(1), body: words(1000).min(1), archived: z.boolean().default(false) })

type Command = { needs: Permission[]; schema: z.ZodType; run: (tx: Tx, who: Operator, body: never) => Promise<unknown>; screens?: boolean }
/** Any one of `needs` opens the command. Each action checks what else it requires. */
const command = <T>(needs: Permission | Permission[], schema: z.ZodType<T>, run: (tx: Tx, who: Operator, body: T) => Promise<unknown>, screens = false): Command => ({ needs: [needs].flat(), schema, run: run as Command["run"], screens })
const live = z.object({ id: key, revision: version }), person = z.object({ customerId: key })
const commands: Record<string, Command> = {
  saveProfile: command("customers.edit", z.object({ id: key.optional(), version: version.optional(), fields }), profiles.saveProfile),
  addNote: command("customers.edit", person.extend({ body: words(1000), restricted: z.boolean() }), profiles.addNote), removeNote: command("customers.edit", z.object({ id: key }), profiles.removeNote),
  consent: command("customers.consent", person.extend({ channels: some(z.object({ channel: z.enum(channelList), granted: z.boolean() }), 20), source: z.enum(keysOf(consentSources)) }), profiles.setConsent),
  enroll: command("customers.edit", person.extend({ enrolled: z.boolean() }), profiles.enroll), referralCode: command("customers.edit", person, profiles.referralCode), setReferrer: command("customers.edit", person.extend({ code: words(20) }), profiles.setReferrer),
  adjust: command(["loyalty.adjust", "cashback.adjust"], person.extend({ currency: z.enum(["points", "cashback", "stamps"]), amount: z.int().min(-10_000_000).max(10_000_000), reason: words(), cardId: key.optional(), opening: z.boolean().optional() }), profiles.adjust),
  setTier: command("loyalty.adjust", person.extend({ tier: id.nullable(), until: day.nullable(), reason: words() }), setTier),
  issueReward: command("rewards.issue", person.extend({ offerId: key, reason: words(), expiresOn: day.nullable() }), profiles.issueReward), cancelReward: command("rewards.issue", z.object({ id: key, reason: words() }), profiles.cancelReward),
  saveTag: command("customers.edit", z.object({ id: key.optional(), version: version.optional(), name: words(40), tone: z.enum(keysOf(tones)), archived: z.boolean() }), profiles.saveTag), tagMany: command("customers.edit", z.object({ tagId: key, segmentId: key, remove: z.boolean(), expected: z.int().min(0) }), profiles.tagMany),
  saveSegment: command(["customers.edit", "campaigns.manage"], z.object({ id: key.optional(), version: version.optional(), name: words(60), rules: segmentRules.nullable() }), saveSegment), archiveSegment: command(["customers.edit", "campaigns.manage"], z.object({ id: key, version, archived: z.boolean() }), archiveSegment), setMembers: command(["customers.edit", "campaigns.manage"], z.object({ id: key, add: list(key, 5_000), remove: list(key, 5_000) }), setMembers),
  merge: command("customers.merge", z.object({ targetId: key, sourceId: key, targetVersion: version, sourceVersion: version, fields, expected: z.object({ points: z.int(), cashback: z.int(), debt: z.int() }) }), mergeCustomers), undoMerge: command("customers.merge", z.object({ id: key }), undoMerge),
  anonymize: command("customers.consent", person.extend({ version, reason: words() }), anonymize),
  saveOffer: command(["promotions.edit", "loyalty.manage"], offerShape, async (tx, who, b) => { check(who.access[b.kind === "promotion" ? "promotions.edit" : "loyalty.manage"], "Sua função não permite esta alteração."); return offers.saveOffer(tx, who, b) }),
  publishOffer: command(["promotions.publish", "loyalty.manage"], live.extend({ accept: z.boolean().optional() }), offers.publishOffer, true), setOffer: command(["promotions.publish", "promotions.pause", "loyalty.manage"], live.extend({ status: z.enum(["active", "paused", "archived"]) }), offers.setOfferStatus, true),
  duplicateOffer: command(["promotions.edit", "loyalty.manage"], z.object({ id: key, name: words(80), startsOn: day.nullish(), endsOn: day.nullish() }), async (tx, who, b) => { const o = await tx.offer.findUnique({ where: { id: b.id }, select: { kind: true } }); check(o && who.access[o.kind === "promotion" ? "promotions.edit" : "loyalty.manage"], "Sua função não permite esta alteração."); return offers.duplicateOffer(tx, who, b) }),
  createCoupons: command("coupons.manage", z.object({ ...terms, offerId: key, code: words(40).optional(), count: z.int().min(1).max(5_000), prefix: words(12), batch: words(80) }), createCoupons), setCoupon: command("coupons.manage", z.object({ id: key.optional(), batch: words(80).min(1).optional(), status: z.enum(["active", "paused", "canceled"]) }), changeCoupon),
  saveCampaign: command("campaigns.manage", z.object({ id: key.optional(), revision: version.optional(), fields: campaign }), offers.saveCampaign), setCampaign: command("campaigns.manage", live.extend({ status: z.enum(["active", "paused", "archived"]) }), offers.setCampaignStatus, true), duplicateCampaign: command("campaigns.manage", z.object({ id: key, name: words(60), startsOn: day, endsOn: day }), offers.duplicateCampaign),
  decideReferral: command("crm.review", z.object({ id: key, approve: z.boolean(), reason: words() }), decideReferral), closeReview: command("crm.review", z.object({ id: key, note: words(500) }), closeReview),
  settings: command("promotions.override", settings, async (tx, who, { version, ...values }) => {
    const now = await config(tx), { count } = await tx.crmSettings.updateMany({ where: { id: 1, version }, data: { version: { increment: 1 }, values: JSON.parse(JSON.stringify({ ...values, suggest: now.suggest, cashbackPolicy: now.cashbackPolicy } satisfies CrmConfig)) } })
    check(count, "As configurações mudaram em outra tela. Reabra.")
    const changed = (Object.keys(values) as (keyof typeof values)[]).filter(k => JSON.stringify(values[k]) !== JSON.stringify(now[k] ?? defaultConfig[k]))
    await record(tx, who, "Limites e preferências alterados", "Promoções", changed.join(", "))
  }, true),
  suggestions: command("promotions.override", z.object({ version, on: z.boolean() }), async (tx, who, b) => {
    const { version: _, ...now } = await config(tx)
    check((await tx.crmSettings.updateMany({ where: { id: 1, version: b.version }, data: { version: { increment: 1 }, values: JSON.parse(JSON.stringify({ ...now, suggest: b.on } satisfies CrmConfig)) } })).count, "As configurações mudaram em outra tela. Reabra.")
    await record(tx, who, b.on ? "Sugestões no pedido ligadas" : "Sugestões no pedido desligadas", "Novo pedido")
  }),
  policyText: command("customers.consent", z.object({ version, policy: words(500).min(1) }), async (tx, who, b) => {
    const { version: _, ...now } = await config(tx)
    check((await tx.crmSettings.updateMany({ where: { id: 1, version: b.version }, data: { version: { increment: 1 }, values: JSON.parse(JSON.stringify({ ...now, policy: b.policy.trim() })) } })).count, "As configurações mudaram em outra tela. Reabra.")
    await record(tx, who, "Texto de permissão alterado", "Contato", b.policy.trim())
  }),
  saveTemplate: command("campaigns.manage", template, async (tx, _who, { id, version, archived, ...data }) => {
    if (id === undefined) return (await tx.messageTemplate.create({ data })).id
    check((await tx.messageTemplate.updateMany({ where: { id, version }, data: { ...data, archivedAt: archived ? new Date() : null, version: { increment: 1 } } })).count, "O modelo mudou em outra tela. Reabra.")
    return id
  }),
}

/** Their ledger rows are named after the request. The others never see it, so it cannot end up in a table. */
const keyed = new Set(["adjust", "issueReward"])

const asked = z.object({ codes: list(words(40), 5), rewards: list(z.object({ offerId: key, grantId: key.optional() }), 5), choices: list(key, 5), cashback: cents, manual: z.object({ percent: percent.min(1).optional(), cents: cents.min(1).optional(), reason: words() }).refine(m => (m.percent === undefined) !== (m.cents === undefined) && m.reason.trim().length > 0, "manual").optional() })
export const benefitRequest = asked.extend({ expectedCents: z.int().min(0).max(999_999_999) })
export const discountApproval = z.object({ login: z.string().max(32), pin: z.string().regex(/^\d{4,8}$/) }).optional()
const quoteLine = z.object({ id: z.string().min(1).max(100), productId: z.string(), name: words(120), quantity: units, changes: z.record(z.string(), z.string()).optional() })
const quoteShape = z.object({ source, orderType, method: method.nullable(), areaId: id.nullable(), feeCents: z.int().min(0).max(999_999), customerId: key.nullable(), newCustomer: z.boolean(), lines: some(quoteLine), asked, orderId: z.string().max(100).optional() })

/**
 * Who answers for a staff discount: the actor, or someone else with a PIN. Whether it passes the store's limit is
 * decided in the order's transaction, over the server's own prices.
 */
export async function authorizeDiscount(c: RequestContext, manual: object | undefined, approval: z.infer<typeof discountApproval>): Promise<{ approvedBy?: string; unlimited?: boolean }> {
  if (!manual) return {}
  const { staff, access, device } = c.var
  if (!staff || !access) forbidden()
  if (access["promotions.override"]) return { unlimited: true }
  if (!approval) {
    if (access["orders.discount"]) return {}
    throw new InputError("Peça a aprovação de quem pode dar descontos.", 403)
  }
  const approver = await db.staff.findUnique({ where: { login: approval.login }, select: { role: { select: { permissions: true, system: true } } } })
  const unlimited = !!approver && resolvePermissions(approver.role.permissions, approver.role.system).includes("promotions.override")
  return { approvedBy: await approve(approval, unlimited ? "promotions.override" : "orders.discount", staff.login, device.id), unlimited }
}

// Guessing codes: twenty wrong ones in ten minutes stop that screen for a while, wherever they are typed.
const guesses = new Map<string, { wrong: number; until: number }>()
export async function withCodes<T>(c: RequestContext, codes: string[] | undefined, work: () => Promise<T>): Promise<T> {
  if (!codes?.length) return work()
  const { id } = c.var.device, now = Date.now()
  if ((guesses.get(id)?.until ?? 0) < now) guesses.delete(id)
  if ((guesses.get(id)?.wrong ?? 0) >= 20) throw new InputError("Muitos cupons errados nesta tela. Aguarde alguns minutos.", 409)
  try { return await work() } catch (error) {
    if (error instanceof Error && error.message.startsWith("Cupom inválido")) {
      const seen = guesses.get(id)
      guesses.set(id, { wrong: (seen?.wrong ?? 0) + 1, until: seen?.until ?? now + 10 * 60_000 })
    }
    throw error
  }
}

export function registerCrm(app: Api) {
  const who = (c: RequestContext, permission: Permission | Permission[]): Operator => { const { access, actor, deviceId } = operator(c, permission, true); return { access, actor, deviceId } }
  const number = (c: RequestContext) => parse(z.object({ id: z.string().regex(/^\d{1,10}$/).transform(Number).pipe(key) }), c.req.param()).id
  const found = <T>(c: RequestContext, value: T | null) => value === null ? c.json({ error: "Registro não encontrado." }, 404) : c.json(value)
  const offset = z.string().regex(/^\d{1,7}$/).transform(Number).default(0), optional = z.string().transform(Number).pipe(key).optional()

  app.post("/api/crm", async c => {
    const { action, requestId, ...input } = parse(z.looseObject({ action: words(40), requestId: z.uuid() }), await readJson(c))
    const found = Object.hasOwn(commands, action) ? commands[action] : undefined
    if (!found) throw new InputError("Operação desconhecida.")
    const operator = who(c, found.needs), body = parse(found.schema, input, "Confira os campos e os valores.")
    const result = await db.$transaction(async tx => await repeated(tx, requestId, operator, { action, body }) ? undefined : found.run(tx, operator, (keyed.has(action) ? { ...body as object, requestId } : body) as never), { timeout: 60_000 })
    if (found.screens) ordersChanged()
    return c.json({ ok: true, ...(typeof result === "number" || typeof result === "string" ? { id: result } : {}) })
  })

  // ---- Taking orders. Any screen that registers orders may ask, the Delivery and Caixa ones too.
  app.post("/api/crm/quote", async c => {
    operator(c, "orders.create")
    const input = parse(quoteShape, await readJson(c), "Confira os itens do pedido.")
    return c.json(await withCodes(c, input.asked.codes, () => quote(input)))
  })
  // The Totem: automatic promotions for whoever is in front of it, unidentified and paying later at the Caixa.
  app.post("/api/crm/totem", async c => {
    if (c.var.device.terminal !== "Kiosk") forbidden()
    const { lines, orderType } = parse(z.strictObject({ lines: quoteShape.shape.lines, orderType: z.enum(["Dine in", "Pickup"]) }), await readJson(c), "Confira os itens do pedido.")
    return c.json(await totemQuote(lines, orderType))
  })
  app.post("/api/crm/orders", async c => {
    const { actor, deviceId } = operator(c, ["cash.operate", "cash.allShifts", "orders.editOpen", "orders.editAny"])
    const { approval, requestId, ...body } = parse(z.object({ requestId: z.uuid(), orderId: z.string().min(1).max(100), revision: version, method: method.nullable(), asked, expectedCents: z.int().min(0), customerId: key.nullable().optional(), approval: discountApproval }), await readJson(c), "Confira os benefícios.")
    const authority = await authorizeDiscount(c, body.asked.manual, approval)
    await withCodes(c, body.asked.codes, () => db.$transaction(async tx => { if (!await repeated(tx, requestId, { actor, deviceId }, body)) await changeBenefits(tx, { actor, deviceId }, { ...body, ...authority }) }, { timeout: 15_000 }))
    ordersChanged()
    return c.json({ ok: true })
  })
  // Read before an order starts, so keying it in never waits. Which products go together, and nothing about anyone.
  app.get("/api/crm/suggestions", async c => { operator(c, "orders.create"); return c.json(await suggestionRules()) })
  app.post("/api/crm/suggestions/avoid", async c => { operator(c, "orders.create"); return c.json(await avoidFor(parse(person, await readJson(c)).customerId)) })
  app.get("/api/crm/orders/:id", async c => { operator(c, ["cash.operate", "cash.allShifts", "orders.editOpen", "orders.editAny"]); return found(c, await askedOf(parse(z.object({ id: z.string().min(1).max(100) }), c.req.param()).id)) })
  app.post("/api/crm/preview-edit", async c => {
    operator(c, ["orders.editOpen", "orders.editAny"])
    const { orderId, ...change } = parse(z.object({ orderId: z.string().min(1).max(100), lines: some(quoteLine).optional(), feeCents: z.int().min(0).max(999_999).optional(), areaId: id.nullable().optional(), method: method.nullable().optional() }), await readJson(c))
    return c.json(await previewEdit(orderId, change))
  })

  // ---- Clientes
  app.get("/api/crm/lists", async c => {
    const { access } = who(c, ["customers.view", "promotions.view", "promotions.results", "coupons.manage", "campaigns.manage"])
    const [{ items }, { methods }, plan, tags, segments, all] = await Promise.all([currentMenu(), paymentConfig(db), deliveryPlan(db), profiles.tagList(), db.segment.findMany({ where: { archivedAt: null }, orderBy: { nameKey: "asc" }, select: { id: true, name: true, dynamic: true } }), db.offer.findMany({ where: { status: { not: "archived" } }, orderBy: { name: "asc" }, include: { versions: { orderBy: { version: "desc" }, take: 1 } } })])
    const { version: settingsVersion, ...values } = await config()
    return c.json({ today: today(), products: items.filter(i => i.availability !== "archived").map(i => ({ id: i.id, name: i.name, category: i.category, options: [...new Set([...i.groups.flatMap(g => g.options.map(o => o.label)), ...i.extras.map(e => e.label)])] })), methods: methods.map(m => ({ id: m.id, name: m.name, active: m.active })), areas: [{ id: "default", name: "Área padrão" }, ...plan.areas.filter(a => a.active).map(a => ({ id: a.id, name: a.name }))], tags, segments,
      offers: all.map(o => ({ id: o.id, kind: o.kind, name: o.name, status: o.status, version: o.version, trigger: (o.versions[0]?.definition as { trigger?: string } | undefined)?.trigger ?? null })), tiers: all.filter(o => o.kind === "tiers" && o.status === "active").flatMap(o => (o.versions[0]?.definition as unknown as Definitions["tiers"]).levels.map(l => ({ id: l.id, name: l.name, tone: l.tone }))),
      campaigns: await db.campaign.findMany({ where: { status: { not: "archived" } }, orderBy: { startsOn: "desc" }, select: { id: true, name: true } }), config: { ...values, version: settingsVersion }, staff: access["campaigns.manage"] ? (await db.staff.findMany({ where: { enabled: true }, orderBy: { login: "asc" }, select: { login: true } })).map(s => s.login) : [] })
  })
  // Sales figures wait until a drawer counted without its expected cash is closed, here as in the other reports.
  const blind = (c: RequestContext, to: string) => refuseWhileCounting(c.var.staff!, to)
  app.get("/api/crm/overview", async c => { const { access } = who(c, ["customers.view", "promotions.view"]); return c.json(await overview(await counting(c.var.staff!) ? { ...access, "promotions.results": false, "customers.insights": false } : access)) })
  // Names and numbers travel in the body, never in an address.
  app.post("/api/crm/customers", async c => {
    const { access } = who(c, "customers.view"), q = parse(z.object({ search: words(120).optional(), tag: key.optional(), segment: key.optional(), group: z.enum(groupKeys).optional(), came: z.object({ kind: z.enum(["new", "back"]), from: day, to: day }).refine(p => validPeriod(p.from, p.to, today())).optional(), status: z.enum(keysOf(customerStatuses)).optional(), sort: z.enum(["name", "recent", "spent"]).optional(), offset: z.int().min(0).max(1_000_000).default(0) }), await readJson(c))
    return c.json(await profiles.customerPage(q, q.offset, access))
  })
  app.get("/api/crm/customers/:id", async c => found(c, await profiles.profile(number(c), who(c, "customers.view").access)))
  app.get("/api/crm/customers/:id/stats", async c => c.json(await customerStats(number(c), who(c, "customers.view").access)))
  app.post("/api/crm/customers/:id/timeline", async c => {
    const { access } = who(c, "customers.view"), q = parse(z.object({ kinds: list(z.enum(keysOf(timelineKinds)), 20).optional(), from: day.optional(), to: day.optional(), search: words(80).optional(), before: z.string().regex(/^[\d-]{10}T[\d:.]+Z\|[\w-]{2,120}$/).optional() }), await readJson(c))
    return c.json(await timeline(number(c), q, access))
  })
  app.get("/api/crm/customers/:id/anonymize", async c => { who(c, "customers.consent"); return c.json(await anonymizeCheck(db, number(c))) })
  app.get("/api/crm/customers/:id/copy", async c => { const operator = who(c, "customers.consent"), id = number(c); return c.body(JSON.stringify(await db.$transaction(tx => customerCopy(tx, operator, id), { timeout: 30_000 }), null, 2), 200, { "content-type": "application/json; charset=utf-8" }) })
  app.get("/api/crm/tags", async c => { who(c, "customers.view"); return c.json(await profiles.tagList()) })
  app.get("/api/crm/segments", async c => { who(c, ["customers.view", "campaigns.manage"]); return c.json(await segmentList()) })
  app.post("/api/crm/segments/preview", async c => { const { access } = who(c, ["customers.view", "campaigns.manage"]), ids = await membersOf(db, parse(segmentRules, await readJson(c))); return c.json({ count: ids.length, sample: !access["customers.view"] ? [] : (await db.customer.findMany({ where: { id: { in: ids.slice(0, 5) } }, select: { name: true } })).map(r => r.name) }) })
  app.get("/api/crm/duplicates", async c => { who(c, "customers.merge"); return c.json(await duplicates()) })
  app.get("/api/crm/merge", async c => { who(c, "customers.merge"); const q = parse(z.object({ target: z.string().transform(Number).pipe(key), source: z.string().transform(Number).pipe(key) }), c.req.query()); return found(c, await mergePreview(q.target, q.source)) })
  const range = z.object({ from: day, to: day, compareFrom: day.optional(), compareTo: day.optional(), by: z.enum(["offer", "campaign", "coupon"]).default("offer") }).refine(p => validPeriod(p.from, p.to, today()) && (p.compareFrom && p.compareTo ? validPeriod(p.compareFrom, p.compareTo, today()) : p.compareFrom === p.compareTo))
  const compared = (q: z.infer<typeof range>) => q.compareFrom ? { from: q.compareFrom, to: q.compareTo! } : null
  app.get("/api/crm/insights", async c => { who(c, "customers.insights"); const q = parse(range, c.req.query(), "Escolha um período de até 366 dias."); await blind(c, q.to); return c.json(await insights(q.from, q.to, compared(q))) })
  // How many are at each moment now. The names behind a number need customers.view, in the list of customers.
  app.get("/api/crm/groups", async c => { who(c, "customers.insights"); await blind(c, today()); return c.json(await lifeCounts(db)) })
  app.get("/api/crm/second", async c => { who(c, "customers.insights"); const q = parse(range, c.req.query(), "Escolha um período de até 366 dias."); await blind(c, q.to); return c.json(await second(q.from, q.to)) })
  app.get("/api/crm/value", async c => {
    const { access } = who(c, "customers.insights"), q = parse(range.and(z.object({ band: z.enum(valueBands).optional(), offset })), c.req.query(), "Escolha um período de até 366 dias.")
    await blind(c, q.to)
    return c.json(await customerValue(q.from, q.to, q.band ?? null, q.offset, access))
  })
  app.get("/api/crm/loyalty", async c => { const { access } = who(c, "customers.insights"), q = parse(range, c.req.query(), "Escolha um período de até 366 dias."); await blind(c, q.to); return c.json(await loyaltyResults(q.from, q.to, access)) })
  app.get("/api/crm/opportunities", async c => { const { access } = who(c, "customers.insights"); await blind(c, today()); return c.json(await opportunities(access)) })
  app.get("/api/crm/rfm", async c => { const { access } = who(c, "customers.insights"); await blind(c, today()); const report = await rfm(); return c.json(access["customers.view"] ? report : { ...report, rows: [] }) })
  app.get("/api/crm/referrals", async c => {
    who(c, "customers.view")
    const rows = await db.referral.findMany({ orderBy: { id: "desc" }, take: 200, include: { referrer: { select: { name: true } }, referred: { select: { name: true } } } }), state = await db.referral.groupBy({ by: ["state"], _count: true })
    return c.json({ rows: rows.map(r => ({ id: r.id, referrerId: r.referrerId, referrer: r.referrer.name, referredId: r.referredId, referred: r.referred.name, state: r.state, detail: r.detail, at: r.createdAt.toISOString(), decidedBy: r.decidedBy })), totals: Object.fromEntries(state.map(s => [s.state, s._count])) })
  })

  // ---- Promoções and Fidelidade
  const seesOffers: Permission[] = ["promotions.view", "customers.view", "coupons.manage", "campaigns.manage"]
  app.get("/api/crm/offers", async c => { who(c, seesOffers); const q = parse(z.object({ kinds: words(80).transform(v => v.split(",")).pipe(z.array(z.enum(keysOf(definitions))).min(1)), archived: z.literal("1").optional() }), c.req.query()); return c.json(await offers.offerRows(q.kinds, !!q.archived)) })
  app.get("/api/crm/offers/:id/history", async c => { who(c, seesOffers); return found(c, await offers.offerHistory(number(c))) })
  app.post("/api/crm/offers/check", async c => { who(c, ["promotions.view", "promotions.edit", "loyalty.manage"]); const body = parse(offerShape, await readJson(c), "Confira os campos e os valores."); const { products, warnings } = await offers.offerWarnings(body.kind, body.definition, body.id ?? null); const sees = c.var.access!["finance.costs"] || c.var.access!["finance.results"]; return c.json({ warnings, products: sees ? products : products.map(p => ({ ...p, costCents: null, marginCents: null, marginPercent: null })) }) })
  app.get("/api/crm/offers/:id/image", async c => { who(c, [...seesOffers, "orders.create"]); const row = await db.offerImage.findUnique({ where: { offerId: number(c) } }); return row ? c.body(new Uint8Array(row.data), 200, { "content-type": row.type, "content-security-policy": "sandbox; default-src 'none'" }) : c.json({ error: "Sem imagem." }, 404) })
  app.put("/api/crm/offers/:id/image", async c => {
    const operator = who(c, "loyalty.manage"), offerId = number(c), bytes = await readBounded(c.req.raw.body, 400_000, "Use uma imagem de até 400 KB."), start = bytes.subarray(0, 12).toString("latin1")
    const type = start.startsWith("\x89PNG") ? "image/png" : start.startsWith("\xff\xd8\xff") ? "image/jpeg" : start.startsWith("RIFF") && start.endsWith("WEBP") ? "image/webp" : null
    if (!type) throw new InputError("Use uma imagem PNG, JPG ou WebP.")
    await db.$transaction(async tx => { check(await tx.offer.count({ where: { id: offerId, kind: "reward" } }), "Recompensa não encontrada."); const data = new Uint8Array(bytes); await tx.offerImage.upsert({ where: { offerId }, create: { offerId, type, data }, update: { type, data } }); await record(tx, operator, "Imagem da recompensa", "#" + offerId) })
    return c.json({ ok: true })
  })
  app.get("/api/crm/coupons", async c => { who(c, ["coupons.manage", "promotions.view"]); const q = parse(z.object({ search: words(40).optional(), offer: optional, batch: words(80).optional(), status: words(20).optional(), offset }), c.req.query()); return c.json(await couponPage({ ...q, offerId: q.offer }, q.offset)) })
  app.get("/api/crm/coupons/:id/uses", async c => { who(c, "coupons.manage"); return c.json(await couponUses(number(c))) })
  app.get("/api/crm/audiences", async c => { const { access } = who(c, "campaigns.manage"); return c.json(await audiences(await counting(c.var.staff!) ? { ...access, "customers.insights": false } : access)) })
  app.get("/api/crm/campaigns", async c => { who(c, ["promotions.view", "campaigns.manage"]); return c.json(await offers.campaignRows(c.req.query("archived") === "1")) })
  app.get("/api/crm/calendar", async c => {
    who(c, "promotions.view")
    const { from, to } = parse(z.object({ from: day, to: day }).refine(p => p.to >= p.from && Date.parse(p.to) - Date.parse(p.from) <= 62 * 86_400_000), c.req.query(), "Escolha até dois meses.")
    const rows = await offers.offerRows(["promotion", "reward", "card"]), shown = rows.filter(r => { const d = r.definition as { startsOn?: string; endsOn?: string }; return r.version > 0 && (!d.startsOn || d.startsOn <= to) && (!d.endsOn || d.endsOn >= from) })
    const active = shown.filter(r => r.kind === "promotion" && r.status === "active"), conflicts = active.flatMap((a, i) => active.slice(i + 1).flatMap(b => { const x = a.definition as Definitions["promotion"], y = b.definition as Definitions["promotion"]; return x.combine !== "alone" && y.combine !== "alone" && !(x.combine === "group" && x.group === y.group) && offers.overlaps(x, y) ? [[a.id, b.id]] : [] }))
    const ending = await db.coupon.groupBy({ by: ["endsOn"], where: { status: "active", endsOn: { gte: new Date(from), lte: new Date(to) } }, _count: true })
    return c.json({ offers: shown, campaigns: (await offers.campaignRows()).filter(x => x.startsOn <= to && x.endsOn >= from), conflicts, coupons: ending.map(e => ({ day: e.endsOn!.toISOString().slice(0, 10), count: e._count })) })
  })
  app.post("/api/crm/simulate", async c => {
    const { access } = who(c, ["promotions.view", "loyalty.manage"])
    const input = parse(quoteShape.omit({ orderId: true, newCustomer: true }).extend({ day, minute: z.int().min(0).max(1439), points: z.int().min(0), cashback: cents, terminalId: words(40).optional(), shopper: z.object({ tags: list(key), segments: list(key), tier: id.nullable(), enrolled: z.boolean(), purchases: z.int().min(0), spentCents: cents, firstOn: day.nullable(), lastOn: day.nullable(), registeredOn: day.nullable(), birthday: z.object({ day: z.int().min(1).max(31), month: z.int().min(1).max(12) }).nullable() }).nullable() }), await readJson(c), "Confira os itens e o cliente da simulação.")
    return c.json(await simulate(input, access["finance.costs"] || access["finance.results"]))
  })
  app.get("/api/crm/results", async c => { const { access } = who(c, "promotions.results"), q = parse(range, c.req.query(), "Escolha um período de até 366 dias."); await blind(c, q.to); return c.json(await results(q.from, q.to, q.by, compared(q), access)) })
  app.get("/api/crm/promise", async c => { who(c, ["promotions.results", "finance.results"]); return c.json(await promise(db)) })
  app.get("/api/crm/templates", async c => { who(c, ["campaigns.manage", "customers.consent"]); return c.json(await db.messageTemplate.findMany({ where: { archivedAt: null }, orderBy: { id: "asc" } })) })
  /** How many of a segment a future message could reach today. Consent is read again at each real sending. */
  app.get("/api/crm/audience", async c => {
    who(c, "campaigns.manage")
    const q = parse(z.object({ segment: z.string().transform(Number).pipe(key), channel: z.enum(channelList) }), c.req.query()), ids = await segmentMembers(db, q.segment)
    const [row] = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM (SELECT DISTINCT ON ("customerId") granted FROM "Consent" WHERE channel = ${q.channel} AND "customerId" = ANY(${ids}) ORDER BY "customerId", id DESC) c WHERE granted`
    return c.json({ members: ids.length, allowed: row.n })
  })

  // ---- Review, audit, spreadsheets
  app.get("/api/crm/reviews", async c => { who(c, "crm.review"); return c.json(await reviewRows(c.req.query("closed") === "1")) })
  app.get("/api/crm/events", async c => {
    who(c, "crm.audit")
    const q = parse(z.object({ before: optional, search: words(80).optional() }), c.req.query())
    const rows = await db.crmEvent.findMany({ where: { id: q.before ? { lt: q.before } : undefined, ...(q.search ? { OR: ["action", "target", "detail", "actor"].map(field => ({ [field]: { contains: q.search, mode: "insensitive" } })) } : {}) }, orderBy: { id: "desc" }, take: 51 })
    return c.json({ more: rows.length > 50, rows: rows.slice(0, 50).map(({ createdAt, restricted: _r, deviceId: _d, ...r }) => ({ ...r, at: createdAt.toISOString() })) })
  })
  app.post("/api/crm/sheet", async c => {
    const operator = who(c, "customers.export"), q = parse(z.object({ map: words(400).optional(), fill: z.literal("1").optional(), save: z.literal("1").optional() }), c.req.query())
    let map = null
    if (q.map) { try { map = parse(z.partialRecord(z.enum(keysOf(sheetFields)), z.int().min(0).max(200)), JSON.parse(q.map)) } catch { throw new InputError("Confira as colunas.") } }
    return c.json(await customerSheet(await readBounded(c.req.raw.body, 5_000_000, "Use uma planilha de até 5 MB."), map, !!q.fill, q.save ? operator : null))
  })
  const file = async (c: RequestContext, rows: (string | number | null)[][], format: string) => {
    if (format === "csv") return c.body(toCsv(rows), 200, { "content-type": "text/csv; charset=utf-8" })
    const buffer = await writeExcelFile(rows.map((r, i) => r.map(v => v === null || v === "" ? null : typeof v === "number" ? { type: Number, value: v } : { type: String, value: v, ...(i ? {} : { fontWeight: "bold" as const }) })) as never).toBuffer()
    return c.body(new Uint8Array(buffer), 200, { "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })
  }
  const format = z.enum(["csv", "xlsx"])
  app.get("/api/crm/export/customers", async c => { const operator = who(c, "customers.export"), q = parse(z.object({ format, segment: optional, channel: z.enum(channelList).optional() }), c.req.query()); const ids = q.segment ? await segmentMembers(db, q.segment) : null; return file(c, await db.$transaction(tx => exportRows(tx, operator, ids, q.channel ?? null), { timeout: 60_000 }), q.format) })
  app.get("/api/crm/export/coupons", async c => {
    const operator = who(c, "coupons.manage"), q = parse(z.object({ format, batch: words(80).optional(), offer: optional }), c.req.query()), { rows } = await couponPage({ batch: q.batch, offerId: q.offer }, 0, 20_000)
    await db.$transaction(tx => record(tx, operator, "Cupons exportados", q.batch ?? "Todos", rows.length + " códigos"))
    return file(c, [["Código", "Promoção", "Lote", "Situação", "Começa", "Vence", "Usos", "Limite", "Desconto dado", "Vendas"], ...rows.map(r => [r.code, r.offer, r.batch, r.status, r.startsOn, r.endsOn, r.uses, r.maxUses, r.discountCents / 100, r.revenueCents / 100])], q.format)
  })
  app.get("/api/crm/export/results", async c => {
    const operator = who(c, "promotions.results"), q = parse(range.and(z.object({ format })), c.req.query(), "Escolha um período de até 366 dias.")
    await blind(c, q.to)
    const r = await results(q.from, q.to, q.by, null, operator.access), reais = (v: number | null) => v === null ? null : v / 100
    await db.$transaction(tx => record(tx, operator, "Resultados exportados", `${q.from} a ${q.to}`))
    return file(c, [["Oferta", "Pedidos", "Clientes", "Novos clientes", "Itens sem desconto", "Descontos", "Desconto na entrega", "Recebido", "Ingredientes", "Taxas", "Entregadores", "Contribuição", "Cashback usado", "Cashback dado", "Pontos usados", "Pontos dados"], ...r.rows.map(x => [x.name, x.orders, x.customers, x.newCustomers, reais(x.grossCents), reais(x.discountCents), reais(x.deliveryCents), reais(x.netCents), reais(x.ingredientsCents), reais(x.feesCents), reais(x.couriersCents), reais(x.contributionCents), reais(x.cashbackUsed), reais(x.cashbackGiven), x.pointsUsed, x.pointsGiven])], q.format)
  })
}
