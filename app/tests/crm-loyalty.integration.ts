import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { cashback, crm, points, promotion, reward, today, when } from "./crm-tools.ts"
import { audit, filled, isolated } from "./operations.ts"
import { db } from "../server/db.ts"
import { prepare } from "../src/recipes.ts"
import { dispatch, manageCourier } from "../server/delivery.ts"
import { listOrders } from "../server/orders.ts"
import { lockCrm } from "../server/crm/common.ts"
import { syncOrder } from "../server/crm/settle.ts"
import { dailyCrm } from "../server/crm/worker.ts"
import { everyItem, type TierProgram } from "../src/crm/offers.ts"
import { addDays } from "../src/payments.ts"

const amount = (cents: number) => ({ kind: "amount" as const, cents, of: everyItem })
const settings = { guard: {}, marginPercent: null, marginHard: false, dailyBudget: null as number | null, manualPercent: 1_000, policy: "", printOffers: true, printPoints: true, activeDays: 30, recoveredDays: 60, maxMessagesPerMonth: 4, rfm: { days: 180, recent: 30, stale: 90, often: 4, spentCents: 30_000, minimum: 20 } }

test("tiers, referrals, dates, campaigns, limits and every way an order can end", { skip: !isolated }, async t => {
  const x = await crm(), { run, refused, offer, person, profile, sold, place, finish, settle, cook, correct, quote, subtotal, call, boss, status } = x, one = subtotal(), day = today()
  const set = async (part: Partial<typeof settings> & { guard?: object }) => run("settings", { version: (await db.crmSettings.findUniqueOrThrow({ where: { id: 1 } })).version, ...settings, ...part })
  const loyalty = async (id: number) => (await profile(id)).loyalty
  const why = async (input: Parameters<typeof quote>[0]) => { const q = await quote(input); assert.equal(q.status, 200, q.error); return q.data.priced.excluded[0]?.reason ?? "applied " + q.data.priced.discountCents }
  const move = (id: number, days: number) => db.$executeRaw`UPDATE "Order" SET "createdAt" = "createdAt" - make_interval(days => ${days}::int) WHERE "customerId" = ${id}`
  const review = async () => { await dailyCrm() }
  try {
    const program = await offer("points", "Pontos", points())
    await t.test("tiers go up at once, wait before going down, and respect a manager's choice", async () => {
      const levels: TierProgram["levels"] = [{ id: "prata", name: "Prata", tone: "neutral", spentCents: 0, orders: 1, points: 100, cashback: 0, benefits: "" }, { id: "ouro", name: "Ouro", tone: "warning", spentCents: 0, orders: 2, points: 200, cashback: 0, benefits: "Pontos em dobro" }]
      const wrong = await x.draft("tiers", "Errado", { period: "days", days: 30, graceDays: 10, levels: [...levels].reverse() })
      await refused("publishOffer", { id: wrong, revision: 0 }, /pelo menos o que o anterior/)
      const tiers = await offer("tiers", "Níveis", { period: "days", days: 30, graceDays: 10, levels })
      const other = await x.draft("tiers", "Outro", { period: "always", days: 30, graceDays: 0, levels })
      await refused("publishOffer", { id: other, revision: 0 }, /Já existe um programa ativo/)
      const ana = await person("Ana Nível"), tier = async () => (await loyalty(ana)).tier!
      assert.deepEqual([(await tier()).name, (await tier()).next], ["", { name: "Prata", spentCents: 0, orders: 1 }])
      await finish({ customerId: ana })
      assert.deepEqual([(await tier()).name, (await tier()).next!.orders], ["Prata", 1])
      await finish({ customerId: ana })
      assert.equal((await tier()).name, "Ouro")
      const before = (await loyalty(ana)).points.available
      await finish({ customerId: ana })
      assert.equal((await loyalty(ana)).points.available - before, 2 * Math.floor(one / 100), "double points in Ouro")
      const vip = await offer("promotion", "Só Ouro", promotion(amount(100), { trigger: "choice", rules: when({ kind: "tier", in: ["ouro"] }) }))
      assert.equal(await why({ customerId: ana, ask: { choices: [vip] } }), "applied 100")
      // Purchases leave the window: the first review only starts the grace period.
      await move(ana, 40)
      await review(); await review()
      assert.deepEqual([(await tier()).name, (await tier()).lapsesOn], ["Ouro", addDays(day, 10)])
      await db.tierEntry.updateMany({ where: { customerId: ana, lapsedOn: { not: null } }, data: { lapsedOn: new Date(addDays(day, -11)) } })
      await review(); await review()
      assert.equal((await tier()).name, "")
      assert.equal(await why({ customerId: ana, ask: { choices: [vip] } }), "Cliente de outro nível")
      await refused("setTier", { customerId: ana, tier: "diamante", until: null, reason: "x" }, /não está em uso/)
      await run("setTier", { customerId: ana, tier: "ouro", until: addDays(day, 5), reason: "Cliente da casa" })
      await review()
      assert.deepEqual([(await tier()).name, (await tier()).heldUntil], ["Ouro", addDays(day, 5)])
      assert.equal(await db.tierEntry.count({ where: { customerId: ana } }), 4, "every change is kept")
      await status(vip, "paused"); await status(tiers, "paused")
    })

    await t.test("referrals pay after the first purchase, wait for a person when in doubt, and go back with a refund", async () => {
      const ref = await offer("referral", "Indique", { minCents: 0, referrer: { kind: "points", amount: 50 }, referred: { kind: "points", amount: 20 }, holdDays: 0, perMonth: 2 })
      const lia = await person("Lia Indica"), code = await run("referralCode", { customerId: lia }) as unknown as string
      const bring = async (name: string, part = {}) => { const id = await person(name, part); await run("setReferrer", { customerId: id, code: code.toLowerCase() }); return id }
      await refused("setReferrer", { customerId: lia, code }, /a si mesmo/)
      await refused("setReferrer", { customerId: await person("Sem Código"), code: "INADA" }, /inválido/)
      const a = await bring("Amigo Um")
      const back = await run("referralCode", { customerId: a }) as unknown as string
      await refused("setReferrer", { customerId: lia, code: back }, /um ao outro/)
      const open = await sold({ customerId: a })
      assert.equal((await loyalty(lia)).points.available, 0, "nothing before the purchase is finished")
      await settle(open); await cook(open.id)
      await call("PATCH", `orders/${open.id}/status`, boss, { status: "completed", revision: 0 })
      assert.deepEqual([(await loyalty(lia)).points.available, (await loyalty(a)).points.available], [50, 20 + Math.floor(one / 100)])
      await finish({ customerId: a })
      assert.equal((await loyalty(lia)).points.available, 50, "only once")
      assert.equal((await correct(open.id, { action: "refund", amount: open.total.toFixed(2) })).status, 200)
      assert.equal((await loyalty(lia)).points.available, 0)
      await refused("setReferrer", { customerId: a, code }, /ainda não comprou/)
      // Same phone: a person decides.
      const lphone = (await profile(lia)).phone, h = await bring("Mora Junto", { shared: true, phone: lphone })
      await finish({ customerId: h })
      const row = await db.referral.findUniqueOrThrow({ where: { referredId: h } })
      assert.deepEqual([row.state, row.detail, (await loyalty(lia)).points.available], ["review", "mesmo telefone", 0])
      await run("decideReferral", { id: row.id, approve: true, reason: "É o irmão" })
      await refused("decideReferral", { id: row.id, approve: false, reason: "x" }, /já foi decidida/)
      assert.equal((await loyalty(lia)).points.available, 50)
      await finish({ customerId: await bring("Amigo Dois") })
      assert.equal((await loyalty(lia)).points.available, 100)
      const c = await bring("Amigo Três")
      await finish({ customerId: c })
      assert.match((await db.referral.findUniqueOrThrow({ where: { referredId: c } })).detail, /limite do mês/)
      const late = await person("Já Compra"); await finish({ customerId: late })
      await refused("setReferrer", { customerId: late, code }, /ainda não comprou/)
      await status(ref, "paused")
      await x.reconcile()
    })

    await t.test("birthdays, yearly limits and people coming back", async () => {
      const [, m, d] = day.split("-").map(Number)
      const party = await offer("promotion", "Aniversário", promotion(amount(300), { trigger: "choice", rules: when({ kind: "birthday", before: 3, after: 3 }), limits: { perYear: 1 } })), ask = { choices: [party] }
      const yes = await person("Bia Aniversário", { birthday: { day: d, month: m, year: null } }), far = addDays(day, 60).split("-").map(Number), no = await person("Caio Longe", { birthday: { day: far[2], month: far[1], year: 1990 } })
      assert.deepEqual([await why({ customerId: yes, ask }), await why({ customerId: no, ask }), await why({ ask })], ["applied 300", "Fora do período de aniversário", "Identifique o cliente"])
      await finish({ customerId: yes, ask })
      assert.equal(await why({ customerId: yes, ask }), "Cliente já usou neste ano")
      await db.benefitUse.updateMany({ where: { customerId: yes }, data: { createdAt: new Date(`${Number(day.slice(0, 4)) - 1}-12-30T15:00:00Z`) } })
      assert.equal(await why({ customerId: yes, ask }), "applied 300", "last year's does not count")
      const miss = await offer("promotion", "Saudade", promotion(amount(200), { trigger: "choice", rules: when({ kind: "away", days: 30 }) }))
      assert.equal(await why({ customerId: yes, ask: { choices: [miss] } }), "Cliente comprou há pouco tempo")
      await move(yes, 31)
      assert.equal(await why({ customerId: yes, ask: { choices: [miss] } }), "applied 200")
      const first = await offer("promotion", "Primeira", promotion(amount(400), { trigger: "choice", rules: when({ kind: "first" }) })), novo = await person("Novato")
      assert.deepEqual([await why({ customerId: novo, ask: { choices: [first] } }), await why({ customerId: yes, ask: { choices: [first] } })], ["applied 400", "Só na primeira compra"])
      for (const id of [party, miss, first]) await status(id, "paused")
    })

    await t.test("a coupon for another day appears when the order ends and leaves with a refund", async () => {
      const promo = await offer("promotion", "Próxima compra", promotion(amount(250), { trigger: "code" }))
      const giver = await offer("promotion", "Ganhe cupom", promotion({ kind: "coupon", offerId: promo, days: 15 }))
      const eva = await person("Eva Cupom"), mine = async () => (await profile(eva)).coupons.map(c => c.status)
      const o = await sold({ customerId: eva })
      assert.equal(Math.round(o.total * 100), one)
      assert.deepEqual(await mine(), [])
      await settle(o); await cook(o.id); await call("PATCH", `orders/${o.id}/status`, boss, { status: "completed", revision: 0 })
      assert.deepEqual(await mine(), ["active"])
      const [coupon] = (await profile(eva)).coupons
      assert.equal(coupon.endsOn, addDays(day, 15))
      assert.deepEqual((await quote({ customerId: eva })).data.coupons.map(c => c.code), [coupon.code])
      assert.equal((await correct(o.id, { action: "refund", amount: o.total.toFixed(2) })).status, 200)
      assert.deepEqual(await mine(), ["canceled"])
      await db.$transaction(tx => syncOrder(tx, o.id))
      assert.deepEqual(await mine(), ["canceled"])
      await status(giver, "paused"); await status(promo, "paused")
    })

    await t.test("campaigns hold their dates, audience, uses and budget, also at the last moment", async () => {
      const fields = (part = {}) => ({ name: "Campanha", description: "", objective: "recover", segmentId: null, startsOn: day, endsOn: addDays(day, 10), budget: null, maxUses: null, perCustomer: null, owner: "gerente", notes: "", ...part })
      const campaign = async (part: object, name = "Oferta da campanha") => { const id = await run("saveCampaign", { fields: fields(part) }), promo = await offer("promotion", name, promotion(amount(500), { trigger: "choice" }), { campaignId: id }); return { id, promo, ask: { choices: [promo] } } }
      const activate = async (id: number, to = "active") => run("setCampaign", { id, revision: (await db.campaign.findUniqueOrThrow({ where: { id } })).revision, status: to })
      const last = await campaign({ maxUses: 1 })
      assert.equal(await why({ ask: last.ask }), "Campanha fora do ar", "a draft campaign gives nothing")
      await activate(last.id)
      const race = await Promise.all([1, 2, 3].map(() => place({ ask: { ...last.ask, expectedCents: one - 500 } })))
      assert.deepEqual(race.map(r => r.status).sort(), [201, 400, 400])
      assert.equal(await why({ ask: last.ask }), "Quantidade esgotada")
      const money = await campaign({ budget: 700 }); await activate(money.id)
      await sold({ ask: money.ask })
      assert.equal(await why({ ask: money.ask }), "applied 200", "only what is left of the budget")
      await sold({ ask: money.ask })
      assert.equal(await why({ ask: money.ask }), "Orçamento esgotado")
      const each = await campaign({ perCustomer: 1 }); await activate(each.id)
      const fabi = await person("Fabi Campanha")
      assert.equal(await why({ ask: each.ask }), "Identifique o cliente")
      await sold({ customerId: fabi, ask: each.ask })
      assert.equal(await why({ customerId: fabi, ask: each.ask }), "Cliente já usou o limite")
      const list = await run("saveSegment", { name: "Convidados", rules: null }); await run("setMembers", { id: list, add: [fabi], remove: [] })
      const guests = await campaign({ segmentId: list }); await activate(guests.id)
      assert.deepEqual([await why({ customerId: fabi, ask: guests.ask }), await why({ customerId: await person("De fora"), ask: guests.ask })], ["applied 500", "Cliente fora do público da campanha"])
      const next = await campaign({ startsOn: addDays(day, 2) }); await activate(next.id)
      assert.equal(await why({ ask: next.ask }), "Campanha fora do ar")
      await activate(guests.id, "paused")
      assert.equal(await why({ customerId: fabi, ask: guests.ask }), "Campanha fora do ar")
      const copy = await run("duplicateCampaign", { id: guests.id, name: "Fevereiro", startsOn: addDays(day, 30), endsOn: addDays(day, 40) }), copied = await db.campaign.findUniqueOrThrow({ where: { id: copy }, include: { offers: true } })
      assert.deepEqual([copied.status, copied.offers.map(o => [o.status, o.version])], ["draft", [["draft", 0]]])
      await refused("saveCampaign", { fields: fields({ endsOn: addDays(day, -1) }) }, /antes do início/)
      for (const c of [last, money, each, guests, next]) await status(c.promo, "archived")
    })

    await t.test("the store's own limits on discounts", async () => {
      const big = await offer("promotion", "Metade", promotion({ kind: "percent", percent: 5_000, of: everyItem }, { trigger: "choice" })), ask = { choices: [big] }
      await set({ guard: { maxPercent: 1_000 } })
      assert.equal(await why({ ask }), "applied " + Math.floor((one * 1_000 + 5_000) / 10_000))
      await set({ guard: { minCents: one + 1 } })
      assert.equal(await why({ ask }), "Pedido abaixo do mínimo para promoções")
      const already = (await db.benefitUse.aggregate({ where: { state: { not: "released" }, kind: { in: ["promotion", "coupon"] }, createdAt: { gte: new Date(day + "T00:00:00-03:00") } }, _sum: { itemCents: true, feeCents: true } }))._sum
      await set({ dailyBudget: already.itemCents! + already.feeCents! + 150 })
      assert.equal(await why({ ask }), "applied 150")
      // With costs known, a floor on the margin stops automatic offers and never sells below it.
      await set({ marginPercent: 9_900, marginHard: true })
      const auto = await offer("promotion", "Automática", promotion(amount(100)))
      const ingredients = prepare(x.plain[0], filled(x.plain[0])).parts.flatMap(p => p.ingredientId ?? [])
      assert.equal(await why({}), "applied 100", "unknown costs are not a margin")
      await db.ingredient.updateMany({ where: { id: { in: ingredients } }, data: { unitCost: 1 } })
      assert.equal(await why({}), "Proteção de margem")
      await set({}); await status(big, "paused"); await status(auto, "paused")
    })

    await t.test("points per day, split payments, Fiado, gifts and new terms", async () => {
      const gil = await person("Gil Limite"), per = Math.floor(one / 100), got = async (id: number) => (await loyalty(id)).points.available
      const terms = async (part: Parameters<typeof points>[0]) => { const { revision } = await db.offer.findUniqueOrThrow({ where: { id: program } }); await run("saveOffer", { kind: "points", id: program, revision, name: "Pontos", campaignId: null, definition: points(part) }); await x.publish(program) }
      const old = await sold({ customerId: gil })
      await terms({ maxPerDay: per + 5, methods: ["pix", "cash"], earn: { mode: "amount", cents: 50, points: 1 } })
      await settle(old); await cook(old.id); await call("PATCH", `orders/${old.id}/status`, boss, { status: "completed", revision: 0 })
      assert.equal(await got(gil), per, "sold under the old terms")
      await finish({ customerId: gil })
      assert.equal(await got(gil), per + 5, "the day's maximum")
      const hana = await person("Hana Dividido"), o = await sold({ customerId: hana, items: [[0, 2]] }), total = Math.round(o.total * 100), half = Math.floor(total / 2)
      assert.equal((await x.cash({ action: "pay", orderId: o.id, method: "credit", amountCents: total - half, expectedDueCents: total })).status, 200)
      assert.equal((await x.cash({ action: "pay", orderId: o.id, method: "pix", amountCents: half, expectedDueCents: half })).status, 200)
      await cook(o.id); await call("PATCH", `orders/${o.id}/status`, boss, { status: "completed", revision: 0 })
      assert.equal(await got(hana), Math.min(per + 5, Math.floor(half / 50)), "only the part in Pix")
      await terms({})
      await x.set({ action: "methodState", id: "fiado", version: 0, state: "active" }); await x.set({ action: "courtesies", enabled: true })
      const ivo = await person("Ivo Fiado")
      await call("POST", "credit", boss, { customerId: ivo, action: "terms", limit: "500", dueDays: 30 })
      await finish({ customerId: ivo }, "fiado")
      assert.equal(await got(ivo), 0)
      const jo = await person("Jô Cortesia"), gift = await sold({ customerId: jo })
      const given = Math.floor(one / 2)
      assert.equal((await call("POST", "courtesies", boss, { requestId: randomUUID(), action: "grant", orderId: gift.id, revision: 0, amountCents: given, expectedDueCents: one, reason: "Atraso" })).status, 200)
      assert.equal((await x.cash({ action: "pay", orderId: gift.id, method: "pix", expectedDueCents: one - given })).status, 200)
      await cook(gift.id); await call("PATCH", `orders/${gift.id}/status`, boss, { status: "completed", revision: 0 })
      assert.equal(await got(jo), Math.floor((one - given) / 100), "only what was paid")
      await terms({ enrolled: true, welcome: 30 })
      const kim = await person("Kim Adesão"); await finish({ customerId: kim })
      assert.equal(await got(kim), 0, "not enrolled")
      for (const enrolled of [true, false, true]) await run("enroll", { customerId: kim, enrolled })
      assert.equal(await got(kim), 30, "one welcome, whoever leaves and returns")
      await terms({})
    })

    await t.test("cashback waits for its release, asks for the owner's policy, and never lends", async () => {
      const id = await x.draft("cashback", "Cashback", cashback({ percent: 1_000, holdDays: 2, validDays: 5 }))
      const fresh = await db.crmSettings.findUniqueOrThrow({ where: { id: 1 } })
      await refused("publishOffer", { id, revision: 0 }, /relatórios/)
      await run("publishOffer", { id, revision: 0, accept: true })
      assert.equal(((await db.crmSettings.findUniqueOrThrow({ where: { id: 1 } })).values as { cashbackPolicy: { by: string } }).cashbackPolicy.by, "gerente")
      assert.ok(fresh)
      const leo = await person("Léo Espera"), b = async () => (await loyalty(leo)).cashback
      await finish({ customerId: leo })
      assert.deepEqual([(await b()).available, (await b()).pending], [0, Math.floor(one / 10)])
      assert.match(await why({ customerId: leo, ask: { cashback: 100 } }), /Sem cashback/)
      const lot = await db.walletEntry.findFirstOrThrow({ where: { customerId: leo, currency: "cashback" } })
      assert.equal(lot.expiresOn!.toISOString().slice(0, 10), addDays(day, 7))
      await db.walletEntry.update({ where: { id: lot.id }, data: { availableAt: new Date() } })
      assert.equal((await b()).available, Math.floor(one / 10))
      await refused("adjust", { customerId: leo, currency: "cashback", amount: -99_999, reason: "x" }, /insuficiente/)
      await refused("adjust", { customerId: leo, currency: "cashback", amount: 100, reason: " " }, /motivo/)
      await status(id, "paused")
    })

    await t.test("another customer on an open order never inherits the first one's benefits", async () => {
      const prize = await offer("reward", "Mimo", reward(amount(300), { points: 10 })), mia = await person("Mia Primeira"), noa = await person("Noa Segunda")
      await run("adjust", { customerId: mia, currency: "points", amount: 10, reason: "Teste" })
      const o = await sold({ customerId: mia, ask: { rewards: [{ offerId: prize }] } }), change = (body: object) => call("POST", "crm/orders", boss, { requestId: randomUUID(), orderId: o.id, revision: 0, method: null, asked: { codes: [], rewards: [], choices: [], cashback: 0 }, ...body })
      assert.equal((await change({ customerId: noa, expectedCents: one - 300, asked: { codes: [], rewards: [{ offerId: prize }], choices: [], cashback: 0 } })).status, 409)
      assert.equal((await change({ customerId: noa, expectedCents: one })).status, 200)
      const row = await db.order.findUniqueOrThrow({ where: { id: o.id } })
      assert.deepEqual([row.customerId, row.discount.toNumber(), (await loyalty(mia)).points.available, (await loyalty(noa)).points.available], [noa, 0, 10, 0])
      await settle({ id: o.id, total: one / 100 }); await cook(o.id)
      await call("PATCH", `orders/${o.id}/status`, boss, { status: "completed", revision: 1 })
      assert.deepEqual([(await loyalty(mia)).points.available, (await loyalty(noa)).points.available], [10, Math.floor(one / 100)])
      await status(prize, "paused")
    })

    await t.test("a delivery that fails and returns gives everything back when canceled", async () => {
      await manageCourier({ action: "add", name: "Entregador Fictício" }, audit)
      const courier = await db.courier.findFirstOrThrow(), prize = await offer("reward", "Desconto na entrega", reward(amount(200), { points: 5 })), id = await person("Olga Entrega")
      await run("adjust", { customerId: id, currency: "points", amount: 5, reason: "Teste" })
      const { phone } = await profile(id), plan = await db.deliveryPlan.findFirst({ orderBy: { version: "desc" } })
      const part = { orderType: "Delivery", source: "Phone", delivery: { phone, address: "Rua Fictícia, 9", reference: "", fee: "5.00", manualFee: true, areaId: "default", areaVersion: plan?.version ?? 0, minutes: 30, collection: "cash", tendered: "" } }
      const trip = async () => { const o = await sold({ customerId: id, part, ask: { rewards: [{ offerId: prize }] } }); await cook(o.id); return o }
      const step = async (o: { id: string }, ...steps: Record<string, unknown>[]) => { for (const s of steps) await dispatch({ orderId: o.id, courierId: courier.id, version: (await db.delivery.findUniqueOrThrow({ where: { orderId: o.id } })).version, ...s }, audit) }
      const o = await trip()
      assert.equal(Math.round(o.total * 100), one + 500 - 200)
      await step(o, { action: "assign" }, { action: "depart" }, { action: "fail", reason: "Ninguém em casa" }, { action: "return", reason: "Voltou" })
      assert.equal((await loyalty(id)).points.available, 0)
      assert.equal((await correct(o.id, { action: "cancel", shiftId: undefined, confirmed: undefined })).status, 200)
      assert.equal((await loyalty(id)).points.available, 5)
      const ok = await trip(), list = (await listOrders()).find(r => r.id === ok.id)!
      await step(ok, { action: "assign" }, { action: "depart" }, { action: "deliver", tendered: list.total.toFixed(2) })
      const paid = await x.cash({ action: "settle", courierId: courier.id, orders: [{ orderId: ok.id, revision: 0 }] })
      assert.equal(paid.status, 200, paid.error)
      assert.equal((await loyalty(id)).points.available, Math.floor((one - 200) / 100), "earned once the money is in, without the fee")
      await status(prize, "paused")
    })

    await t.test("lost answers, repeated requests and a second pass of the worker change nothing", async () => {
      const id = await person("Pedro Repetido"), requestId = randomUUID(), body = { customerId: id, currency: "points", amount: 40, reason: "Compensação" }
      const twice = await Promise.all([1, 2, 3].map(() => x.send("adjust", body, boss, requestId)))
      assert.deepEqual(twice.map(r => r.status), [200, 200, 200])
      assert.equal((await loyalty(id)).points.available, 40)
      assert.equal((await x.send("adjust", { ...body, amount: 41 }, boss, requestId)).status, 409)
      const o = await finish({ customerId: id }), count = () => db.walletEntry.count(), n = await count()
      await Promise.all([1, 2, 3].map(() => db.$transaction(tx => syncOrder(tx, o.id))))
      await Promise.all([dailyCrm(), dailyCrm()])
      assert.equal(await count(), n)
      await db.walletEntry.updateMany({ where: { customerId: id, kind: "adjustment" }, data: { expiresOn: new Date(addDays(day, -1)) } })
      await Promise.all([dailyCrm(), dailyCrm()])
      assert.equal(await count(), n + 1)
      assert.equal((await loyalty(id)).points.available, Math.floor(one / 100))
      await db.$transaction(tx => lockCrm(tx))
      await x.reconcile()
    })
  } finally { await x.close() }
})
