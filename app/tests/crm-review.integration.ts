import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { card, crm, points, promotion, reward, when } from "./crm-tools.ts"
import { isolated } from "./operations.ts"
import { dailyCrm } from "../server/crm/worker.ts"
import { db } from "../server/db.ts"
import type { MergePreview } from "../src/crm/model.ts"
import { everyItem } from "../src/crm/offers.ts"
import { listOrders } from "../server/orders.ts"

// One case for each defect found by the independent review of 2026-12-22.
test("defects found in review stay fixed", { skip: !isolated }, async t => {
  const x = await crm(), { run, offer, person, sold, place, finish, settle, correct, subtotal, call, boss, cash } = x
  const one = subtotal(), two = subtotal([[0, 2]]), id2 = () => randomUUID()
  const state = async (id: number) => { const { loyalty: l } = await x.profile(id); return { points: l.points.available, debt: l.points.debt, held: l.points.reserved } }
  const benefits = (o: { id: string }, body: object) => call("POST", "crm/orders", boss, { requestId: id2(), orderId: o.id, method: null, asked: { codes: [], rewards: [], choices: [], cashback: 0 }, ...body })
  const merge = async (targetId: number, sourceId: number) => {
    const p = await x.get<MergePreview>(`merge?target=${targetId}&source=${sourceId}`)
    return run("merge", { targetId, sourceId, targetVersion: p.target.version, sourceVersion: p.source.version, fields: p.target.fields, expected: { points: p.result.points, cashback: p.result.cashback, debt: p.result.debt } })
  }
  const separate = async (targetId: number) => x.send("undoMerge", { id: (await db.customerMerge.findFirstOrThrow({ where: { targetId, undoneAt: null }, orderBy: { id: "desc" } })).id })
  try {
    await t.test("1 · the staff discount limit is judged over the server's prices", async () => {
      const lead = await x.employee("lider", ["orders.create", "orders.view", "orders.discount"]), ask = (cents: number, total?: number) => place({ headers: lead, ask: { manual: { cents, reason: "Teste" } }, part: total ? { total } : {} })
      assert.equal((await ask(Math.round(one * 0.9), 99_999)).status, 403)
      assert.equal((await ask(Math.floor(one / 10))).status, 201, "exactly the limit needs nobody else")
      assert.equal((await ask(Math.floor(one / 10) + 1)).status, 403)
    })
    const program = await offer("points", "Pontos", points())
    await t.test("2 · an offer a correction drops pays nothing later", async () => {
      const coupon = await offer("promotion", "Volta", promotion({ kind: "amount", cents: 100, of: everyItem }, { trigger: "code" }))
      const bonus = await offer("promotion", "Bônus", promotion([{ kind: "points", factor: 100, bonus: 500 }, { kind: "coupon", offerId: coupon, days: 30 }], { rules: when({ kind: "subtotal", min: two }) }))
      const ana = await person("Ana Bônus"), o = await sold({ customerId: ana, items: [[0, 2]] })
      await x.status(bonus, "paused")
      const lines = x.lines([[0, 1]]), now = new Date().toISOString()
      const reply = await correct(o.id, { action: "edit", shiftId: undefined, order: { id: o.id, menuVersion: x.menu.version, customer: "Ana Bônus", orderType: "Pickup", createdAt: now, promisedAt: now, status: "new", source: "Counter", total: one / 100, lines } })
      assert.equal(reply.status, 200, reply.error)
      await settle({ id: o.id, total: one / 100 }); await x.cook(o.id)
      const { revision } = await db.order.findUniqueOrThrow({ where: { id: o.id } })
      assert.equal((await call("PATCH", `orders/${o.id}/status`, boss, { status: "completed", revision })).status, 200)
      assert.equal((await state(ana)).points, Math.floor(one / 100))
      assert.equal(await db.coupon.count({ where: { customerId: ana } }), 0)
    })
    const gift = await offer("reward", "Brinde", reward({ kind: "amount", cents: 200, of: everyItem }, { points: 10 }))
    await t.test("3 · reversing the payment of a finished order gives back what it used", async () => {
      const bia = await person("Bia Estorno")
      await run("adjust", { customerId: bia, currency: "points", amount: 10, reason: "Teste" })
      const o = await finish({ customerId: bia, ask: { rewards: [{ offerId: gift }] } }), receipt = await db.payment.findFirstOrThrow({ where: { orderId: o.id } })
      assert.equal((await cash({ action: "reverse", paymentId: receipt.id, completed: true, reason: "Teste", correctionCount: (await x.shift()).correctionCount })).status, 200)
      assert.deepEqual(await state(bia), { points: 10, debt: 0, held: 0 })
      await x.reconcile()
    })
    await t.test("4 and 5 · a join and its undo move exactly what belongs to each", async () => {
      const [t1, s1] = [await person("Tina União"), await person("Saulo União")]
      await run("adjust", { customerId: s1, currency: "points", amount: 10, reason: "Teste" })
      const used = await finish({ customerId: s1, ask: { rewards: [{ offerId: gift }] } })
      await merge(t1, s1)
      assert.equal((await correct(used.id, { action: "refund", amount: used.total.toFixed(2) })).status, 200)
      const { points: back, debt } = await state(t1)
      assert.equal(back - debt, 10, "the refund reaches the profile in use")
      assert.equal((await db.walletEntry.aggregate({ where: { customerId: s1, currency: "points" }, _sum: { amount: true } }))._sum.amount, 0)

      const cardA = await offer("card", "Cartão A", card(gift, { needed: 50 })), cardB = await offer("card", "Cartão B", card(gift, { needed: 50 }))
      const [t2, s2] = [await person("Tito Selos"), await person("Sara Selos")]
      await run("adjust", { customerId: t2, currency: "stamps", cardId: cardA, amount: 5, reason: "Teste" })
      await run("adjust", { customerId: s2, currency: "stamps", cardId: cardB, amount: 3, reason: "Teste" })
      await run("adjust", { customerId: t2, currency: "points", amount: 100, reason: "Teste" })
      // Saulo's side owes points: earned, spent, then the sale refunded.
      const first = await finish({ customerId: s2 }), got = (await state(s2)).points
      await run("adjust", { customerId: s2, currency: "points", amount: -got, reason: "Gasto" })
      assert.equal((await correct(first.id, { action: "refund", amount: first.total.toFixed(2) })).status, 200)
      assert.deepEqual(await state(s2), { points: 0, debt: got, held: 0 })
      assert.equal((await call("POST", "credit", boss, { action: "terms", customerId: s2, limit: "300.00", dueDays: 30 })).status, 200)
      const cards = async (id: number) => (await x.profile(id)).loyalty.cards.filter(c => [cardA, cardB].includes(c.offerId)).map(c => c.stamps)
      const before = [await cards(t2), await cards(s2)]
      await merge(t2, s2)
      assert.equal((await state(t2)).points, 100 - got)
      const undone = await separate(t2)
      assert.equal(undone.status, 200, undone.error)
      assert.deepEqual([await cards(t2), await cards(s2)], before)
      assert.deepEqual([await state(t2), await state(s2)], [{ points: 100, debt: 0, held: 0 }, { points: 0, debt: got, held: 0 }])
      assert.deepEqual((({ limit, blocked }) => [limit.toNumber(), blocked])(await db.creditAccount.findUniqueOrThrow({ where: { customerId: t2 } })), [0, true])
      await x.reconcile()
      await x.status(cardA, "archived"); await x.status(cardB, "archived")
    })
    await t.test("6 · one coupon of each promotion and one of each reward, with the reason", async () => {
      const promo = await offer("promotion", "Lote", promotion({ kind: "amount", cents: 150, of: everyItem }, { trigger: "code" })), cleo = await person("Cléo Dupla")
      for (const code of ["DUPLAUM", "DUPLADOIS"]) await run("createCoupons", { offerId: promo, code, count: 1, prefix: "", batch: "" })
      const codes = ["DUPLAUM", "DUPLADOIS"], q = await x.quote({ ask: { codes } })
      assert.match(q.data.priced.excluded[0].reason, /Já há um cupom/)
      assert.equal(Math.round((await sold({ ask: { codes } })).total * 100), one - 150)
      for (let i = 0; i < 2; i++) await run("issueReward", { customerId: cleo, offerId: gift, reason: "Teste", expiresOn: null })
      const rewards = (await x.profile(cleo)).loyalty.grants.map(g => ({ offerId: gift, grantId: g.id }))
      assert.equal(Math.round((await sold({ customerId: cleo, ask: { rewards } })).total * 100), one - 200)
      assert.equal((await x.profile(cleo)).loyalty.grants.length, 1)
    })
    await t.test("7 · wrong coupons count wherever they are typed", async () => {
      const seller = await x.employee("curioso", ["orders.create", "orders.view"]), wrong = (n: number) => place({ headers: seller, ask: { codes: ["ERRADO" + n], expectedCents: one } })
      for (let n = 0; n < 20; n++) assert.match((await wrong(n)).error!, /inválido/)
      assert.match((await place({ headers: seller, ask: { codes: ["DUPLAUM"], expectedCents: 1 } })).error!, /Muitos cupons/)
      assert.match((await x.quote({ headers: seller, ask: { codes: ["DUPLAUM"] } })).error!, /Muitos cupons/)
    })
    await t.test("8 and 9 · the door keeps its method and its change", async () => {
      const pix = await offer("promotion", "Só Pix", promotion({ kind: "percent", percent: 5_000, of: everyItem }, { rules: when({ kind: "method", in: ["pix"] }) }))
      const delivery = { phone: "21970002222", address: "Rua das Flores, 20", reference: "", fee: "0", minutes: 30, collection: "cash", tendered: ((one - 100) / 100).toFixed(2) }
      const o = await sold({ part: { orderType: "Delivery", source: "Phone", delivery }, ask: { codes: ["DUPLAUM"] } })
      assert.match((await benefits(o, { revision: 0, expectedCents: one })).error!, /troco/)
      assert.match((await benefits(o, { revision: 0, method: "pix", expectedCents: Math.round(one / 2) })).error!, /agora é/)
      await x.status(pix, "archived")
    })
    await t.test("10 and 11 · expired points are written off once and never charged again", async () => {
      const duda = await person("Duda Vencida"), o = await finish({ customerId: duda }), old = new Date("2026-01-01")
      // Used up lots past their day must not fill the batches.
      const spent = await person("Lotes Gastos")
      await db.$executeRaw`WITH lots AS (INSERT INTO "WalletEntry" ("customerId", currency, "offerId", "offerVersion", kind, amount, "expiresOn", key, reason, actor) SELECT ${spent}, 'points', ${program}, 1, 'adjustment', 1, ${old}::date, 'seed:' || n, 'Teste', 'teste' FROM generate_series(1, 250) n RETURNING id),
        out AS (INSERT INTO "WalletEntry" ("customerId", currency, "offerId", "offerVersion", kind, amount, key, actor) VALUES (${spent}, 'points', ${program}, 1, 'redeem', -250, 'seed:out', 'teste') RETURNING id) SELECT 1`
      await db.$executeRaw`INSERT INTO "WalletSplit" ("outId", "lotId", amount) SELECT (SELECT id FROM "WalletEntry" WHERE key = 'seed:out'), id, 1 FROM "WalletEntry" WHERE key LIKE 'seed:%' AND amount > 0`
      await db.walletEntry.updateMany({ where: { customerId: duda, amount: { gt: 0 } }, data: { expiresOn: old } })
      await dailyCrm(); await dailyCrm()
      assert.equal(await db.walletEntry.count({ where: { customerId: duda, kind: "expire" } }), 1)
      assert.equal((await correct(o.id, { action: "refund", amount: o.total.toFixed(2) })).status, 200)
      assert.deepEqual(await state(duda), { points: 0, debt: 0, held: 0 })
      await x.reconcile()
    })
    await t.test("12 · joining and paying at the same time both finish", async () => {
      for (let i = 0; i < 4; i++) {
        const [a, b] = [await person("Ata " + i), await person("Bea " + i)], o = await sold({ customerId: b })
        await settle(o); await x.cook(o.id)
        const { revision } = await db.order.findUniqueOrThrow({ where: { id: o.id } })
        const p = await x.get<MergePreview>(`merge?target=${a}&source=${b}`)
        const [joined, done] = await Promise.all([x.send("merge", { targetId: a, sourceId: b, targetVersion: p.target.version, sourceVersion: p.source.version, fields: p.target.fields, expected: { points: p.result.points, cashback: p.result.cashback, debt: p.result.debt } }), call("PATCH", `orders/${o.id}/status`, boss, { status: "completed", revision })])
        assert.equal(done.status, 200, done.error)
        assert.ok([200, 409].includes(joined.status), joined.error)
      }
      await x.reconcile()
    })
    await t.test("13 · a card fills again after a join is undone", async () => {
      const full = await offer("card", "Cartão cheio", card(gift, { needed: 2 })), [a, b] = [await person("Zeca Cartão"), await person("Zilda Cartão")]
      await finish({ customerId: b, items: [[0, 2]] })
      await merge(a, b)
      await finish({ customerId: a, items: [[0, 2]] })
      const undone = await separate(a)
      assert.ok([200, 409].includes(undone.status), undone.error)
      await finish({ customerId: a, items: [[0, 2]] })
      assert.ok((await x.profile(a)).loyalty.grants.length >= 2)
      await x.status(full, "archived")
    })
    await t.test("14 · removing someone leaves no name, note or balance", async () => {
      const eli = await person("Eliana Removida"), lines = x.lines().map(l => ({ ...l, notes: "Para Eliana Removida" }))
      const o = await finish({ customerId: eli, part: { lines, notes: "Eliana Removida busca" } })
      assert.ok((await state(eli)).points > 0)
      const { version } = await x.profile(eli)
      assert.equal((await x.send("anonymize", { customerId: eli, version, reason: "Pedido do cliente" })).status, 200)
      const [row] = await db.$queryRaw<{ found: string | null }[]>`SELECT (SELECT string_agg(t, ',') FROM (SELECT 'line' AS t FROM "OrderLine" WHERE notes ILIKE '%Eliana%' UNION SELECT 'order' FROM "Order" WHERE customer || coalesce(notes, '') ILIKE '%Eliana%' UNION SELECT 'correction' FROM "OrderCorrection" WHERE before::text ILIKE '%Eliana%'
        UNION SELECT 'customer' FROM "Customer" WHERE name || "searchName" ILIKE '%Eliana%' UNION SELECT 'print' FROM "PrintJob" WHERE content ILIKE '%Eliana%' UNION SELECT 'event' FROM "CrmEvent" WHERE target || detail ILIKE '%Eliana%' UNION SELECT 'manager' FROM "ManagementEvent" WHERE target || detail ILIKE '%Eliana%' UNION SELECT 'pricing' FROM "OrderPricing" WHERE data::text ILIKE '%Eliana%') x) AS found`
      assert.equal(row.found, null)
      assert.equal((await db.walletEntry.aggregate({ where: { customerId: eli }, _sum: { amount: true } }))._sum.amount, 0)
      assert.equal((await listOrders()).find(r => r.id === o.id)?.total, o.total, "the sale itself stays")
    })
  } finally { await x.close() }
})
