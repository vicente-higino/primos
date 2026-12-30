import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { card, crm, points, promotion, reward, today } from "./crm-tools.ts"
import { isolated } from "./operations.ts"
import { forgetBaskets } from "../server/crm/baskets.ts"
import { membersOf } from "../server/crm/segments.ts"
import { db } from "../server/db.ts"
import type { Opportunities } from "../src/crm/baskets.ts"
import type { Audience, LifeCount } from "../src/crm/groups.ts"
import type { CustomerPage, CustomerStats, MergePreview } from "../src/crm/model.ts"
import { everyItem } from "../src/crm/offers.ts"
import type { Insights, LoyaltyResults, Overview, Results } from "../src/crm/reports.ts"
import type { SecondReport } from "../src/crm/second.ts"
import type { Avoid, SuggestionRules } from "../src/crm/suggest.ts"
import type { ValueReport } from "../src/crm/value.ts"
import { addDays } from "../src/payments.ts"
import type { Permission } from "../src/permissions.ts"

test("customer intelligence: rhythm, second purchase, value, baskets, loyalty and campaigns", { skip: !isolated }, async t => {
  const x = await crm(), { run, refused, get, call, boss, person, profile, plain, offer, finish } = x, day = today()
  const staff = (login: string, ...permissions: Permission[]) => x.employee(login, permissions)
  let made = 0
  /** Finished and paid orders of the past, written as the sale leaves them. `at` counts days back; the hour is São Paulo's. */
  const past = async (customerId: number | null, at: number[], more: { items?: string[]; cents?: number; hour?: number; choices?: object; source?: string; paid?: boolean; canceled?: boolean; status?: string; type?: string } = {}) => {
    const ids: string[] = []
    for (const ago of at) {
      const id = "past" + ++made, when = new Date(Date.parse(addDays(day, -ago) + "T00:00:00-03:00") + (more.hour ?? 12) * 3_600_000 + made), total = (more.cents ?? 5_000) / 100
      await db.order.create({ data: { id, number: "H" + made, source: (more.source ?? "Counter") as never, customer: "x", customerId, orderType: more.type ?? "Pickup", status: (more.status ?? "completed") as never, createdAt: when, promisedAt: when, total, canceledAt: more.canceled ? when : null,
        lines: { create: (more.items ?? [plain[0].id]).map((productId, i) => ({ id: randomUUID(), position: i + 1, name: x.menu.items.find(m => m.id === productId)?.name ?? "Antigo", productId, quantity: 1, choices: more.choices ?? {}, parts: [], stations: [] })) } } })
      if (more.paid !== false) await db.payment.create({ data: { orderId: id, shiftId: 1, method: "pix", category: "pix", methodName: "Pix", amount: total, tendered: total, fee: 0, net: total, paidAt: when, deviceId: "t", recordedBy: "gerente" } })
      ids.push(id)
    }
    return ids
  }
  const list = async (body: object, headers = boss) => { const r = await call<CustomerPage>("POST", "crm/customers", headers, body); assert.equal(r.status, 200, r.error); return r.data }
  const inGroup = async (group: string) => (await list({ group })).rows.map(r => r.id)
  const stats = (id: number, headers = boss) => get<CustomerStats>(`customers/${id}/stats`, headers), every = (step: number, from: number, count: number) => Array.from({ length: count }, (_, i) => from + i * step)
  try {
    const weekly = await person("Semanal Parou"), monthly = await person("Mensal Normal"), fresh = await person("Novo Ontem"), once = await person("Uma Vez"), falling = await person("Caindo Aos Poucos"), back = await person("Voltou Agora"), steady = await person("Sempre Aqui")
    await past(weekly, every(7, 24, 10))
    await past(monthly, every(30, 24, 7))
    await past(fresh, [1])
    await past(once, [40], { cents: 3_000 })
    await past(falling, [2, 20, 40, 60, ...every(6, 92, 14)])
    await past(back, [5, 100])
    await past(steady, every(6, 1, 40), { hour: 19 })

    await t.test("rhythm: each against their own interval, several orders a day are one day", async () => {
      assert.ok((await inGroup("far")).includes(weekly))
      for (const group of ["late", "far", "falling"]) for (const id of [monthly, fresh, once, steady]) assert.ok(!(await inGroup(group)).includes(id), group + " " + id)
      assert.deepEqual([(await inGroup("falling")).includes(falling), (await inGroup("recovered")).includes(back), (await inGroup("waiting")).includes(once), (await inGroup("first")).includes(fresh)], [true, true, true, true])
      const s = await stats(monthly)
      assert.deepEqual([s.rhythm!.status, s.rhythm!.usual], ["steady", 30])
      await past(monthly, [24, 24, 24], { hour: 20 })
      assert.equal((await stats(monthly)).rhythm!.usual, 30)
      assert.equal((await stats(once)).rhythm!.status, "unknown")
      // One holiday does not make the usual interval longer.
      const away = await person("Férias Longas")
      await past(away, [...every(7, 30, 6), ...every(7, 150, 6)])
      assert.deepEqual([(await stats(away)).rhythm!.usual, (await inGroup("far")).includes(away)], [7, true])
      const [row] = (await list({ search: "semanal parou" })).rows
      assert.equal(row.rhythm!.text, "Normalmente compra a cada 7 dias. Última compra há 24 dias.")
    })
    await t.test("cancelled, unpaid, unaccepted and refunded orders are no purchases", async () => {
      const id = await person("Só Problemas")
      await past(id, [3], { canceled: true }); await past(id, [4], { paid: false }); await past(id, [5], { status: "new" })
      assert.equal((await stats(id)).orders, 0)
      const [whole] = await past(id, [6]), payment = await db.payment.findFirstOrThrow({ where: { orderId: whole } })
      assert.equal((await stats(id)).orders, 1)
      const refund = (amount: number, revision: number) => db.orderCorrection.create({ data: { orderId: whole, revision, action: "refund", reason: "x", actor: "x", deviceId: "x", before: {}, beforeTotal: 50, afterTotal: 50, refund: amount, paymentId: payment.id } })
      await refund(20, 1)
      assert.equal((await stats(id)).netCents, 3_000, "a partial refund leaves the rest")
      await refund(30, 2)
      assert.equal((await stats(id)).orders, 0, "a whole refund ends it")
      await db.payment.update({ where: { id: payment.id }, data: { reversedAt: new Date(), reversedBy: "gerente", reversalReason: "x", reversalDevice: "x" } })
      assert.equal((await stats(id)).orders, 0)
    })
    await t.test("the day is São Paulo's", async () => {
      const id = await person("Quase Meia Noite")
      await past(id, [10], { hour: 23.5 }); await past(id, [10], { hour: 0.2 }); await past(id, [9], { hour: 0.2 })
      const s = await stats(id)
      assert.deepEqual([s.firstOn, s.lastOn, s.orders], [addDays(day, -10), addDays(day, -9), 3])
    })
    await t.test("segments: the new rules, saved, previewed and refused when wrong", async () => {
      const rules = (...items: object[]) => ({ all: true, groups: [{ all: true, items }] }) as never
      assert.ok((await membersOf(db, rules({ field: "rhythm", in: ["late", "far"] }))).includes(weekly))
      assert.ok(!(await membersOf(db, rules({ field: "rhythm", in: ["late", "far"], not: true }))).includes(weekly))
      assert.deepEqual([await membersOf(db, rules({ field: "rhythm", in: ["far"] }), weekly), await membersOf(db, rules({ field: "rhythm", in: ["far"] }), steady)], [[weekly], []], "one customer, as an order in progress asks")
      assert.ok((await membersOf(db, rules({ field: "first", max: 10 }))).includes(fresh))
      assert.deepEqual((await membersOf(db, rules({ field: "visited", min: 99, max: 101 }))).filter(id => [back, weekly, once].includes(id)), [back])
      const id = await run("saveSegment", { name: "Demorando", rules: rules({ field: "rhythm", in: ["late", "far"] }) })
      assert.ok((await list({ segment: id })).rows.some(r => r.id === weekly))
      await refused("saveSegment", { name: "Errado", rules: rules({ field: "rhythm", in: ["perdido"] }) }, /./, boss, 400)
      await refused("saveSegment", { name: "Vazio", rules: rules({ field: "rhythm", in: [] }) }, /Complete/)
      assert.equal((await db.customerTag.count()), 0, "no tag is written")
    })
    await t.test("the figures and the lists behind them agree", async () => {
      const groups = await get<LifeCount[]>("groups")
      for (const g of groups) assert.equal((await list({ group: g.key })).total, g.customers, g.key)
      const from = addDays(day, -29), { current } = await get<Insights>(`insights?from=${from}&to=${day}`)
      assert.equal((await list({ came: { kind: "new", from, to: day } })).total, current.newCustomers)
      assert.equal((await list({ came: { kind: "back", from, to: day } })).total, current.returning)
      assert.ok(current.medianDays! > 0 && current.monthlyCents! > 0)
      const o = await get<Overview>("overview")
      assert.equal(o.moments!.late, groups.filter(g => g.key === "late" || g.key === "far").reduce((sum, g) => sum + g.customers, 0))
      assert.equal(o.moments!.waiting, groups.find(g => g.key === "waiting")!.customers)
      assert.equal((await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM "Customer" WHERE status = 'inactive'`)[0].n, 0, "reading classifies nobody")
    })
    await t.test("second purchase: only finished deadlines, and older dates stay the same", async () => {
      for (let i = 0; i < 12; i++) { const id = await person("Coorte " + i); await past(id, i < 5 ? [80, 80 - 10] : i < 7 ? [80, 80 - 45] : [80], { items: [plain[1].id], source: "Phone" }) }
      const from = addDays(day, -85), to = addDays(day, -75), r = await get<SecondReport>(`second?from=${from}&to=${to}`)
      assert.deepEqual([r.customers, r.again, r.windows.map(w => [w.days, w.customers, w.returned, w.open])], [12, 7, [[7, 12, 0, 0], [14, 12, 5, 0], [30, 12, 5, 0], [60, 12, 7, 0]]])
      assert.equal(r.unsure, 0)
      assert.deepEqual([r.products[0].key, r.products[0].rate, r.sources[0].key], [plain[1].id, 5 / 12, "Phone"])
      const now = await get<SecondReport>(`second?from=${addDays(day, -29)}&to=${day}`)
      const yesterday = now.windows.find(w => w.days === 30)!
      assert.deepEqual([yesterday.customers, yesterday.rate, yesterday.open], [0, null, now.customers])
      await db.customer.updateMany({ where: { name: "Coorte 0" }, data: { registeredAt: null } })
      assert.equal((await get<SecondReport>(`second?from=${from}&to=${to}`)).unsure, 1, "a profile from before the records may have bought before")
    })
    await t.test("profile: habits, changes and what may be seen", async () => {
      const s = await stats(steady)
      assert.deepEqual([s.orders, s.netCents, s.ticketCents, s.recentCents!.last30], [40, 200_000, 5_000, 25_000])
      const f = await stats(falling)
      assert.deepEqual([f.trend!.recentDays, f.trend!.less, f.trend!.spendsLess], [4, true, true])
      const reader = await staff("so_cadastro", "customers.view"), seen = await stats(falling, reader)
      assert.deepEqual([seen.netCents, seen.recentCents, seen.trend!.recentCents, seen.trend!.earlierCents, seen.trend!.spendsLess, seen.contributionCents], [null, null, null, null, false, null])
      assert.equal(seen.rhythm!.status, "falling")
    })
    await t.test("value: bands add up, and an incomplete cost is never zero", async () => {
      const r = await get<ValueReport>(`value?from=${addDays(day, -364)}&to=${day}`)
      assert.equal(r.bands.reduce((sum, b) => sum + b.netCents, 0), r.total.netCents)
      assert.equal(r.bands.reduce((sum, b) => sum + b.customers, 0), r.total.customers)
      assert.deepEqual([r.total.contributionCents, r.total.incomplete], [null, r.total.orders], "no order of this past has a recorded cost")
      const row = r.rows!.find(v => v.id === steady)!
      assert.deepEqual([row.netCents, row.orders, row.last30, row.daysBetween, row.band, row.contributionCents], [200_000, 40, 25_000, 6, "often-high", null])
      const only = await get<ValueReport>(`value?from=${addDays(day, -364)}&to=${day}&band=once-low`)
      assert.ok(only.rows!.length > 0 && only.rows!.every(v => v.orders === 1))
      const [id] = await past(steady, [0]), ingredient = await db.ingredient.findFirstOrThrow()
      await db.stockMovement.create({ data: { ingredientId: ingredient.id, orderId: id, kind: "consume", delta: -2, reservedDelta: 0, before: 10, unitCost: 5, reason: "", deviceId: "t" } })
      const after = await get<ValueReport>(`value?from=${day}&to=${day}`)
      assert.deepEqual([after.total.contributionCents, after.total.incomplete], [4_000, 0])
      await db.payment.updateMany({ where: { orderId: id }, data: { fee: null, net: null } })
      assert.deepEqual((await get<ValueReport>(`value?from=${day}&to=${day}`)).total.contributionCents, null, "an unknown fee is not a free one")
    })

    const [a, b] = [plain[0], plain.find(i => i.category !== plain[0].category)!]
    await t.test("baskets: paid, current and without anyone's name", async () => {
      await past(null, every(1, 1, 60), { items: [a.id, b.id], cents: 9_000 }); await past(null, every(1, 1, 40), { items: [a.id] })
      const third = x.menu.items.find(i => i.availability === "active" && ![a.category, b.category].includes(i.category) && !i.components?.length)!
      await past(null, every(1, 1, 170), { items: [third.id] })
      await past(null, every(1, 1, 50), { items: [a.id, b.id], canceled: true })
      forgetBaskets()
      const [r] = await Promise.all([get<Opportunities>("opportunities"), get<Opportunities>("opportunities")]), pair = r.pairs.find(p => p.from === a.id && p.to === b.id)!
      const [{ whole, both }] = await db.$queryRaw<{ whole: number; both: number }[]>`SELECT count(DISTINCT o.id)::int AS whole, count(DISTINCT o.id) FILTER (WHERE EXISTS (SELECT FROM "OrderLine" l WHERE l."orderId" = o.id AND l."productId" = ${b.id}))::int AS both FROM "Order" o JOIN "OrderLine" k ON k."orderId" = o.id AND k."productId" = ${a.id}
        WHERE o.status = 'completed' AND o."canceledAt" IS NULL AND o."createdAt" >= ${addDays(day, -179)}::date::timestamp AT TIME ZONE 'America/Sao_Paulo' AND (SELECT sum(p.amount - coalesce((SELECT sum(c.refund) FROM "OrderCorrection" c WHERE c."paymentId" = p.id), 0)) FROM "Payment" p WHERE p."orderId" = o.id AND p."reversedAt" IS NULL) > 0`
      assert.deepEqual([pair.withFrom, pair.both, pair.without], [whole, both, whole - both])
      assert.ok(!JSON.stringify(r).includes("Semanal"))
      const seller = await staff("sem_custo", "customers.view", "customers.insights"), plainView = await get<Opportunities>("opportunities", seller)
      assert.ok(plainView.opportunities.every(o => o.cost === null) && plainView.combos.every(c => c.cost === null) && plainView.extras.every(e => e.contribution === null) && !plainView.costs)
      assert.equal((await db.menuRevision.count()), 1, "nothing is published")
    })
    await t.test("cashier suggestions: off, then on, without numbers, and silent for an allergy", async () => {
      const cashier = await staff("atende", "orders.view", "orders.create"), ask = (path: string, headers = cashier) => call<SuggestionRules>("GET", path, headers), avoid = async (customerId: number) => { const r = await call<Avoid>("POST", "crm/suggestions/avoid", cashier, { customerId }); assert.equal(r.status, 200, r.error); return r.data }
      assert.deepEqual((await ask("crm/suggestions")).data, { on: false, products: {}, categories: {} })
      const version = async () => (await get<{ config: { version: number } }>("lists")).config.version
      assert.equal((await x.send("suggestions", { version: await version(), on: true }, cashier)).status, 403)
      await run("suggestions", { version: await version(), on: true })
      const { data } = await ask("crm/suggestions")
      assert.ok(data.on && data.products[a.id].includes(b.id))
      assert.ok(!/cost|share|orders|cents|confidence/i.test(JSON.stringify(data)))
      // The other form of settings keeps it.
      const { config } = await get<{ config: Record<string, unknown> & { version: number } }>("lists"), { cashbackPolicy: _p, suggest: _s, ...rest } = config
      await run("settings", rest)
      assert.equal((await ask("crm/suggestions")).data.on, true)
      const allergic = await person("Ana Alergia", { preferences: [{ kind: "allergy", text: "amendoim" }] }), picky = await person("Sem Isso", { preferences: [{ kind: "remove", text: "Sem " + b.parts[0].name }] })
      assert.deepEqual(await avoid(allergic), { all: true, products: [] })
      assert.ok((await avoid(picky)).products.includes(b.id))
      assert.deepEqual(await avoid(steady), { all: false, products: [] })
      await run("suggestions", { version: await version(), on: false })
      assert.equal((await ask("crm/suggestions")).data.on, false)
    })

    await t.test("audiences: who fits and who permits are two counts, and nothing is created", async () => {
      const before = [await db.campaign.count(), await db.segment.count(), await db.offer.count(), await db.consent.count()]
      const far = async () => (await get<Audience[]>("audiences")).find(g => g.key === "far")!
      assert.deepEqual([(await far()).customers > 0, (await far()).allowed], [true, 0], "no record means no")
      await run("policyText", { version: (await get<{ config: { version: number } }>("lists")).config.version, policy: "Podemos avisar das ofertas?" })
      const say = (granted: boolean) => run("consent", { customerId: weekly, source: "counter", channels: [{ channel: "marketing", granted }] })
      await say(true); assert.equal((await far()).allowed, 1)
      await say(false); assert.equal((await far()).allowed, 0, "a withdrawal holds")
      assert.deepEqual([await db.campaign.count(), await db.segment.count(), await db.offer.count()], before.slice(0, 3))
      const { rules, segmentId } = await far()
      assert.equal(segmentId, null)
      const id = await run("saveSegment", { name: "Muito além", rules })
      assert.equal((await far()).segmentId, id, "a segment with the same rules is used again")
      const campaign = await run("saveCampaign", { fields: { name: "Volte", description: "", objective: "recover", segmentId: id, startsOn: day, endsOn: addDays(day, 10), budget: 5_000, maxUses: null, perCustomer: 1, owner: "", notes: "" } })
      assert.equal((await db.campaign.findUniqueOrThrow({ where: { id: campaign } })).status, "draft")
      const manager = await staff("campanhas", "campaigns.manage"), seen = await get<Audience[]>("audiences", manager)
      assert.ok(seen.every(g => g.ticketCents === null))
      const preview = await call<{ count: number; sample: string[] }>("POST", "crm/segments/preview", manager, rules)
      assert.deepEqual([preview.data.count > 0, preview.data.sample], [true, []], "counts without names")
    })
    await t.test("joined profiles count as one, and separating gives each its own rhythm back", async () => {
      const x1 = await person("Lia Metade"), x2 = await person("Lia Outra", { shared: true, phone: (await profile(x1)).phone })
      await past(x1, [40, 26, 12]); await past(x2, [33, 19, 5])
      assert.deepEqual([(await stats(x1)).rhythm!.status, (await stats(x2)).rhythm!.status], ["unknown", "unknown"], "a shared number is still two people")
      const p = await get<MergePreview>(`merge?target=${x1}&source=${x2}`)
      const mergeId = await run("merge", { targetId: x1, sourceId: x2, targetVersion: p.target.version, sourceVersion: p.source.version, fields: p.target.fields, expected: { points: p.result.points, cashback: p.result.cashback, debt: p.result.debt } })
      const s = await stats(x1)
      assert.deepEqual([s.orders, s.rhythm!.usual], [6, 7])
      assert.ok(!(await list({ search: "lia outra" })).rows.some(r => r.id === x2))
      await run("undoMerge", { id: (await profile(x1)).merged[0]?.mergeId ?? mergeId })
      assert.deepEqual([(await stats(x1)).orders, (await stats(x2)).orders], [3, 3])
    })
    await t.test("archived and anonymized customers leave every list", async () => {
      const gone = await person("Some Daqui"), away = await person("Guardado Longe")
      await past(gone, every(7, 24, 6)); await past(away, every(7, 24, 6))
      assert.ok((await inGroup("far")).includes(gone) && (await inGroup("far")).includes(away))
      await run("anonymize", { customerId: gone, version: (await profile(gone)).version, reason: "Pedido" })
      await db.customer.update({ where: { id: away }, data: { status: "archived" } })
      const far = await inGroup("far")
      assert.ok(!far.includes(gone) && !far.includes(away))
      assert.ok(!JSON.stringify(await get<ValueReport>(`value?from=${addDays(day, -100)}&to=${day}`)).includes("Some Daqui"))
    })
    await t.test("results: later purchases, with and without a discount, once their deadline is over", async () => {
      const id = await offer("promotion", "Volta", promotion({ kind: "amount", cents: 100, of: everyItem })), used = async (customer: number, ago: number) => { const [order] = await past(customer, [ago]); await db.order.update({ where: { id: order }, data: { discount: 1 } }); await db.benefitUse.create({ data: { orderId: order, customerId: customer, kind: "promotion", name: "Volta", offerId: id, offerVersion: 1, itemCents: 100, actor: "x", state: "used", usedAt: new Date(Date.parse(addDays(day, -ago) + "T15:00:00Z")) } }) }
      for (let i = 0; i < 6; i++) { const c = await person("Oferta " + i); await used(c, 60); if (i < 3) await past(c, [50]); if (i === 3) { await used(c, 55); await used(c, 52) } }
      const late = await person("Oferta Ontem"); await used(late, 1)
      const r = (await get<Results>(`results?from=${addDays(day, -61)}&to=${addDays(day, -51)}`)).rows.find(o => o.key === "promotion:" + id)!
      assert.deepEqual(r.after, { windows: [{ days: 7, customers: 6, returned: 1 }, { days: 14, customers: 6, returned: 4 }, { days: 30, customers: 6, returned: 4 }], nextDays: null, plain: 3, onlyWithDiscount: 1, audience: null })
      const now = (await get<Results>(`results?from=${day}&to=${day}`)).rows
      assert.ok(!now.some(o => o.after.windows.some(w => w.customers)))
      assert.equal((await get<Results>(`results?from=${addDays(day, -1)}&to=${day}`)).rows.find(o => o.key === "promotion:" + id)!.after.windows[0].customers, 0, "one day is not seven")
      await offer("promotion", "Fim", promotion({ kind: "amount", cents: 100, of: everyItem }, { trigger: "code" }))
      await x.status(id, "paused")
    })
    await t.test("loyalty: given, used, expired and still open, without touching the ledger", async () => {
      await offer("points", "Pontos", points()); const prize = await offer("reward", "Mimo", reward({ kind: "amount", cents: 500, of: everyItem }, { points: 10 })); await offer("card", "Cartão", card(prize))
      const id = await person("Fiel Pontos"); await finish({ customerId: id }); await finish({ customerId: id, ask: { rewards: [{ offerId: prize }] } })
      const ledger = await db.walletEntry.count(), r = await get<LoyaltyResults>(`loyalty?from=${day}&to=${day}`), flow = r.flows.find(f => f.currency === "points")!
      const [sum] = await db.$queryRaw<{ earned: number; redeemed: number }[]>`SELECT sum(amount) FILTER (WHERE amount > 0)::int AS earned, -sum(amount) FILTER (WHERE kind = 'redeem')::int AS redeemed FROM "WalletEntry" WHERE currency = 'points'`
      assert.deepEqual([flow.earned, flow.redeemed, flow.open], [sum.earned, sum.redeemed, sum.earned - sum.redeemed])
      assert.deepEqual([r.rewards.used, r.rewards.cents, r.using, r.after.rate, r.inside.ticketCents], [1, 500, 1, null, null])
      assert.equal(await db.walletEntry.count(), ledger)
      const noCosts = await staff("fidelidade", "customers.view", "customers.insights")
      assert.equal((await get<LoyaltyResults>(`loyalty?from=${day}&to=${day}`, noCosts)).rewards.costCents, null)
    })
    await t.test("permissions: figures, names, campaigns and money are separate", async () => {
      const reader = await staff("so_nomes", "customers.view"), figures = await staff("so_numeros", "customers.insights"), span = `from=${addDays(day, -29)}&to=${day}`, status = async (path: string, headers: typeof boss) => (await call("GET", "crm/" + path, headers)).status
      for (const path of ["groups", "second?" + span, "value?" + span, "loyalty?" + span, "opportunities"]) assert.deepEqual([await status(path, reader), await status(path, figures)], [403, 200], path)
      assert.equal(await status("audiences", reader), 403)
      assert.equal((await get<ValueReport>("value?" + span, figures)).rows, null, "totals without names")
      assert.equal((await call("POST", "crm/customers", figures, { group: "late" })).status, 403)
      const money = await call("POST", "crm/customers", reader, { group: "big" })
      assert.deepEqual([money.status, /gastos/.test(money.error!)], [409, true])
      assert.equal((await call("POST", "crm/customers", reader, { group: "late" })).status, 200)
      assert.equal((await get<Overview>("overview", reader)).moments, null)
      for (const path of ["second?from=2026-01-01&to=2020-01-01", "value?" + span + "&band=all"]) assert.equal(await status(path, boss), 400, path)
      assert.equal((await call("POST", "crm/customers", boss, { group: "constructor" })).status, 400)
    })
    await x.reconcile()
  } finally { await x.close() }
})
