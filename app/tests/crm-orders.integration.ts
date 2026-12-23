import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { card, cashback, crm, points, promotion, reward, today, when } from "./crm-tools.ts"
import { isolated } from "./operations.ts"
import { drawer } from "../server/cash.ts"
import { manager } from "./operations.ts"
import { db } from "../server/db.ts"
import { productReport } from "../server/profit.ts"
import { everyItem } from "../src/crm/offers.ts"
import type { ResultReport } from "../src/financial/reports.ts"

test("offers, coupons, points, cashback and cards through the counter, corrections and refunds", { skip: !isolated }, async t => {
  const x = await crm(), { run, refused, offer, person, profile, sold, place, finish, settle, cook, correct, subtotal, plain, call, boss, cash } = x
  const wallet = async (id: number) => { const { loyalty: l } = await profile(id); return { points: l.points.available, debt: l.points.debt, cashback: l.cashback.available, reserved: l.points.reserved, held: l.cashback.reserved } }
  const one = subtotal(), two = subtotal([[0, 2]])
  try {
    await t.test("nothing applies before a manager publishes, nor on a screen that did not ask", async () => {
      const id = await x.draft("promotion", "Dez por cento", promotion({ kind: "percent", percent: 1_000, of: everyItem }))
      assert.equal(Math.round((await sold()).total * 100), one)
      await refused("setOffer", { id, revision: 0, status: "active" }, /Publique antes/)
      await x.publish(id)
      const with10 = await sold({ items: [[0, 2]] })
      assert.equal(Math.round(with10.total * 100), two - Math.floor((two * 1_000 + 5_000) / 10_000))
      assert.equal(Math.round((await sold({ ask: null })).total * 100), one, "no request, no discount")
      const wrong = await place({ ask: { expectedCents: one } })
      assert.equal(wrong.status, 400)
      assert.match(wrong.error!, /agora é/)
      const saved = await db.order.findUniqueOrThrow({ where: { id: with10.id }, include: { benefits: true, pricing: true } })
      assert.deepEqual([saved.benefits[0].state, saved.benefits[0].kind, saved.benefits[0].offerVersion], ["reserved", "promotion", 1])
      await settle(with10)
      assert.equal((await db.benefitUse.findFirstOrThrow({ where: { orderId: with10.id } })).state, "used")
      // A new version never touches what was sold.
      const row = await x.row(id)
      await run("saveOffer", { kind: "promotion", id, revision: row.revision, name: "Dez por cento", campaignId: null, definition: promotion({ kind: "percent", percent: 5_000, of: everyItem }) })
      assert.equal(Math.round((await sold()).total * 100), one - Math.floor((one * 1_000 + 5_000) / 10_000), "a draft changes nothing")
      await x.publish(id)
      const open = await sold({ items: [[0, 1]] })
      assert.equal((await db.benefitUse.findFirstOrThrow({ where: { orderId: open.id } })).offerVersion, 2)
      await x.status(id, "paused")
    })

    await t.test("an edit keeps the offer the customer accepted, on its own terms", async () => {
      const id = await offer("promotion", "Acima de dois", promotion({ kind: "amount", cents: 500, of: everyItem }, { rules: when({ kind: "subtotal", min: two }) }))
      const o = await sold({ items: [[0, 2]] })
      assert.equal(Math.round(o.total * 100), two - 500)
      await x.status(id, "archived")
      const edit = async (quantity: number) => {
        const lines = x.lines([[0, quantity]]), now = new Date().toISOString(), preview = (await call<{ priced: { totalCents: number } }>("POST", "crm/preview-edit", boss, { orderId: o.id, lines: lines.map(({ stations: _, ...l }) => l) })).data
        const reply = await correct(o.id, { action: "edit", shiftId: undefined, order: { id: o.id, menuVersion: x.menu.version, customer: "Teste", orderType: "Pickup", createdAt: now, promisedAt: now, status: "new", source: "Counter", total: preview.priced.totalCents / 100, lines } })
        assert.equal(reply.status, 200, reply.error)
        return preview.priced.totalCents
      }
      assert.equal(await edit(3), subtotal([[0, 3]]) - 500, "still above the minimum")
      assert.equal(await edit(1), one, "below it, the discount goes")
      const row = await db.order.findUniqueOrThrow({ where: { id: o.id }, include: { benefits: true } })
      assert.deepEqual([row.total.times(100).toNumber(), row.discount.toNumber(), row.benefits[0].state], [one, 0, "released"])
    })

    await t.test("a code used by two screens at once, repeated requests and cancellation", async () => {
      const promo = await offer("promotion", "Volte sempre", promotion({ kind: "amount", cents: 700, of: everyItem }, { trigger: "code" }))
      await run("createCoupons", { offerId: promo, code: " volte-10 ", count: 1, prefix: "", batch: "", maxUses: 1 })
      const other = await x.employee("caixa2", ["orders.create", "orders.view"])
      const race = await Promise.all([place({ ask: { codes: ["VOLTE10"] } }), place({ ask: { codes: ["volte 10"] }, headers: other })])
      assert.deepEqual(race.map(r => r.status).sort(), [201, 400])
      const winner = race.find(r => r.status === 201)!.data
      assert.equal(Math.round(winner.total * 100), one - 700)
      const again = await x.quote({ ask: { codes: ["VOLTE10"] } })
      assert.match(again.data.priced.excluded[0].reason, /já usado/)
      assert.equal((await correct(winner.id, { action: "cancel", shiftId: undefined, confirmed: undefined })).status, 200)
      assert.equal((await x.quote({ ask: { codes: ["VOLTE10"] } })).data.priced.discountCents, 700, "the canceled order gives the use back")
      assert.equal((await x.quote({ ask: { codes: ["NAOEXISTE"] } })).status, 409)
      const batch = await run("createCoupons", { offerId: promo, count: 200, prefix: "ZAP", batch: "Panfleto" })
      assert.equal(batch as unknown, "Panfleto")
      const codes = await db.coupon.findMany({ where: { batch: "Panfleto" } })
      assert.equal(new Set(codes.map(c => c.code)).size, 200)
      // Personal codes stay personal.
      const [ana, bia] = [await person("Ana Cupom"), await person("Bia Cupom")]
      await run("createCoupons", { offerId: promo, code: "SODAANA", count: 1, prefix: "", batch: "", customerId: ana, maxUses: 1 })
      assert.match((await x.quote({ customerId: bia, ask: { codes: ["SODAANA"] } })).data.priced.excluded[0].reason, /outro cliente/)
      assert.equal((await x.quote({ customerId: ana, ask: { codes: ["SODAANA"] } })).data.priced.discountCents, 700)
      await x.status(promo, "paused")
      assert.match((await x.quote({ customerId: ana, ask: { codes: ["SODAANA"] } })).data.priced.excluded[0].reason, /não está ativo/)
    })

    const program = await offer("points", "Pontos Primos", points())
    const free = await offer("reward", "Lanche grátis", reward({ kind: "percent", percent: 10_000, of: { ...everyItem, products: [plain[0].id] } }, { points: 20, maxCents: one }))
    await t.test("points only after payment and handoff, once, and taken back with refunds", async () => {
      const ana = await person("Ana Pontos"), earned = Math.floor(two / 100)
      const o = await sold({ customerId: ana, items: [[0, 2]] })
      await settle(o)
      assert.equal((await wallet(ana)).points, 0, "paid but not handed over")
      await cook(o.id)
      const { revision } = await db.order.findUniqueOrThrow({ where: { id: o.id } })
      const done = await Promise.all([1, 2, 3].map(() => call("PATCH", `orders/${o.id}/status`, boss, { status: "completed", revision })))
      assert.equal(done.filter(r => r.status === 200).length, 1)
      assert.equal((await wallet(ana)).points, earned)
      assert.equal((await correct(o.id, { action: "refund", amount: (o.total / 2).toFixed(2) })).status, 200)
      assert.equal((await wallet(ana)).points, Math.floor((two - Math.round(two / 2)) / 100))
      assert.equal((await correct(o.id, { action: "refund", amount: (o.total / 2).toFixed(2) })).status, 200)
      assert.equal((await wallet(ana)).points, 0)
      await x.reconcile()
      assert.equal((await finish({ ask: null })).total > 0 && (await db.walletEntry.count({ where: { order: { customerId: null } } })), 0, "anonymous sales earn nothing")
    })
    await t.test("two screens cannot spend the same points, and spent points become a visible debt", async () => {
      const bia = await person("Bia Pontos")
      const first = await finish({ customerId: bia, items: [[0, 2]] }), got = (await wallet(bia)).points
      assert.ok(got >= 20 && got < 40 + 20)
      // Leave exactly one reward's worth.
      await run("adjust", { customerId: bia, currency: "points", amount: 20 - got, reason: "Teste" }).catch(async () => {})
      if (got !== 20) assert.equal((await wallet(bia)).points, 20)
      const race = await Promise.all([1, 2].map(() => place({ customerId: bia, ask: { rewards: [{ offerId: free }], expectedCents: 0 } })))
      assert.deepEqual(race.map(r => r.status).sort(), [201, 400])
      assert.deepEqual((({ points, reserved }) => [points, reserved])(await wallet(bia)), [0, 20])
      const gift = race.find(r => r.status === 201)!.data
      // The kitchen and the stock see a normal item.
      assert.equal((await db.stationTask.count({ where: { orderId: gift.id } })) > 0, true)
      // The order that earned them is refunded while they are spent.
      assert.equal((await correct(first.id, { action: "refund", amount: first.total.toFixed(2) })).status, 200)
      const owing = await wallet(bia)
      assert.deepEqual([owing.points, owing.debt > 0], [0, true])
      // Canceling the free order returns the points, which first pay the debt.
      assert.equal((await correct(gift.id, { action: "cancel", shiftId: undefined, confirmed: undefined })).status, 200)
      const after = await wallet(bia)
      assert.equal(after.points - after.debt, 20 - owing.debt)
      await x.reconcile()
    })
    await t.test("an order paid entirely with a reward still needs a receipt and closes the drawer right", async () => {
      const caio = await person("Caio Grátis")
      await run("adjust", { customerId: caio, currency: "points", amount: 20, reason: "Teste" })
      const before = (await drawer(manager))!.expected
      const o = await sold({ customerId: caio, ask: { rewards: [{ offerId: free }] } })
      assert.equal(o.total, 0)
      await settle(o, "cash")
      assert.equal((await drawer(manager))!.expected, before)
      assert.equal((await db.benefitUse.findFirstOrThrow({ where: { orderId: o.id } })).state, "used")
    })

    const back = await offer("cashback", "Cashback Primos", cashback({ percent: 1_000, use: { minCents: 0, percent: 5_000, withOffers: false, methods: [] } }))
    await t.test("cashback pays part of the next order, earns nothing on itself, and expires", async () => {
      await x.status(program, "paused")
      const davi = await person("Davi Cashback")
      await finish({ customerId: davi, items: [[0, 2]] })
      const got = Math.floor(two / 10)
      assert.equal((await wallet(davi)).cashback, got)
      const next = await sold({ customerId: davi, ask: { cashback: got } })
      const used = Math.min(got, Math.floor((one * 5_000 + 5_000) / 10_000))
      assert.deepEqual([Math.round(next.total * 100), next.benefits?.cashback], [one - used, used / 100])
      assert.deepEqual((({ cashback, held }) => [cashback, held])(await wallet(davi)), [got - used, used])
      await settle(next); await cook(next.id)
      await call("PATCH", `orders/${next.id}/status`, boss, { status: "completed", revision: 0 })
      assert.equal((await wallet(davi)).cashback, got - used + Math.floor((one - used) / 10))
      // Ending the lots, twice.
      const { expire } = await import("../server/crm/wallet.ts"), { lockCrm } = await import("../server/crm/common.ts")
      await db.walletEntry.updateMany({ where: { customerId: davi, amount: { gt: 0 } }, data: { expiresOn: new Date("2026-01-01") } })
      assert.equal((await wallet(davi)).cashback, 0)
      const ended = await Promise.all([1, 2].map(() => db.$transaction(async tx => { await lockCrm(tx); return expire(tx, { customerId: davi }) })))
      assert.equal(ended.filter(Boolean).length, 1)
      assert.equal((await db.walletEntry.aggregate({ where: { customerId: davi }, _sum: { amount: true } }))._sum.amount, 0)
      await x.reconcile()
      await x.status(back, "paused")
    })
    await t.test("a full card gives one reward, and a refund takes it back while unused", async () => {
      const gift = await offer("reward", "Brinde do cartão", reward({ kind: "amount", cents: 300, of: everyItem }))
      const stamps = await offer("card", "Cartão do lanche", card(gift, { needed: 3 }))
      const eva = await person("Eva Selos"), view = async () => { const { loyalty } = await profile(eva); return [loyalty.cards[0].stamps, loyalty.grants.length] }
      await finish({ customerId: eva, items: [[0, 2]] })
      assert.deepEqual(await view(), [2, 0])
      const second = await finish({ customerId: eva, items: [[0, 2]] })
      assert.deepEqual(await view(), [1, 1])
      assert.equal((await correct(second.id, { action: "refund", amount: second.total.toFixed(2) })).status, 200)
      assert.deepEqual(await view(), [2, 0])
      await finish({ customerId: eva })
      const [grant] = (await profile(eva)).loyalty.grants
      const o = await finish({ customerId: eva, ask: { rewards: [{ offerId: gift, grantId: grant.id }] } })
      assert.equal(Math.round(o.total * 100), one - 300)
      assert.match((await x.quote({ customerId: eva, ask: { rewards: [{ offerId: gift, grantId: grant.id }] } })).data.priced.excluded[0].reason, /já usada/)
      await x.reconcile()
      await x.status(stamps, "paused")
    })

    await t.test("a price for one method, benefits changed in the Caixa, and staff discounts", async () => {
      const pix = await offer("promotion", "Pix", promotion({ kind: "percent", percent: 1_000, of: everyItem }, { rules: when({ kind: "method", in: ["pix"] }) }))
      const o = await sold(), change = (body: object, headers = boss) => call("POST", "crm/orders", headers, { requestId: randomUUID(), orderId: o.id, method: "pix", asked: { codes: [], rewards: [], choices: [], cashback: 0 }, ...body })
      assert.equal(Math.round(o.total * 100), one)
      const less = one - Math.floor((one * 1_000 + 5_000) / 10_000)
      assert.equal((await change({ revision: 0, expectedCents: less })).status, 200)
      const now = { id: o.id, total: less / 100 }
      assert.match((await x.pay(now, "credit", { revision: 1 })).error!, /não vale para Crédito/)
      assert.equal((await x.pay(now, "pix", { revision: 1 })).status, 200)
      assert.match((await change({ revision: 1, expectedCents: one })).error!, /pagamento registrado/)
      // Corrected afterwards to another method, the customer keeps the price and a manager sees it.
      const receipt = await db.payment.findFirstOrThrow({ where: { orderId: o.id, reversedAt: null } }), { correctionCount } = await x.shift()
      assert.equal((await cash({ action: "replace", paymentId: receipt.id, method: "credit", reason: "Era crédito", correctionCount })).status, 200)
      assert.equal(await db.reviewItem.count({ where: { orderId: o.id, kind: "Forma de pagamento" } }), 1)
      await x.status(pix, "paused")
      const seller = await x.employee("atendente", ["orders.create", "orders.view"]), manual = { percent: 1_000, reason: "Atraso" }
      assert.equal((await place({ ask: { manual }, headers: seller })).status, 403)
      const lead = await x.employee("lider", ["orders.create", "orders.view", "orders.discount"])
      const given = await sold({ ask: { manual }, headers: lead })
      assert.equal(Math.round(given.total * 100), one - Math.floor((one * 1_000 + 5_000) / 10_000))
      assert.equal((await place({ ask: { manual: { percent: 3_000, reason: "Atraso" } }, headers: lead })).status, 403, "above the store's limit")
    })

    await t.test("free delivery keeps the fee apart, and limits hold across screens", async () => {
      const trip = await offer("promotion", "Entrega grátis", promotion({ kind: "delivery", mode: "free", value: 0 }, { limits: { total: 1 } }))
      const part = { orderType: "Delivery", source: "Phone", delivery: { phone: "21970001111", address: "Rua das Flores, 10", reference: "", fee: "0", minutes: 30, collection: "cash", tendered: "" } }
      const plan = await db.deliveryPlan.findFirst({ orderBy: { version: "desc" } })
      const fee = { ...part, delivery: { ...part.delivery, fee: "8.00", manualFee: true, areaId: "default", areaVersion: plan?.version ?? 0 } }
      const race = await Promise.all([1, 2].map(() => place({ part: fee, ask: { expectedCents: one } })))
      assert.deepEqual(race.map(r => r.status).sort(), [201, 400], JSON.stringify(race.map(r => r.error)))
      const saved = await db.order.findUniqueOrThrow({ where: { id: race.find(r => r.status === 201)!.data.id }, include: { delivery: true } })
      assert.deepEqual([saved.total.times(100).toNumber(), saved.feeDiscount.toNumber(), saved.delivery!.fee.toNumber(), saved.delivery!.tendered!.times(100).toNumber()], [one, 8, 0, one])
      await x.status(trip, "paused")
    })

    await t.test("whoever counts the drawer blind reads no sales here either", async () => {
      const counter = await x.employee("caixacego", ["cash.operate", "customers.view", "customers.insights", "promotions.view", "promotions.results"]), day = today(), { openedBy } = await db.cashShift.findFirstOrThrow({ where: { closedAt: null } })
      const read = (path: string) => call<{ salesMonthCents: number | null }>("GET", "crm/" + path, counter), figures = [`results?from=${day}&to=${day}`, `insights?from=${day}&to=${day}`, "rfm", `export/results?from=${day}&to=${day}&format=csv`]
      for (const path of figures) assert.equal((await read(path)).status, 200, path)
      await db.cashShift.updateMany({ where: { closedAt: null }, data: { openedBy: "caixacego" } })
      for (const path of figures) assert.match((await read(path)).error!, /Feche seu caixa/, path)
      assert.equal((await read("overview")).data.salesMonthCents, null)
      await db.cashShift.updateMany({ where: { closedAt: null }, data: { openedBy } })
    })

    await t.test("the reports count each discount once and still add up", async () => {
      const day = today(), report = await productReport(day, day), paid = await db.payment.aggregate({ where: { reversedAt: null, orderId: { not: null } }, _sum: { amount: true } })
      assert.equal(report.received, paid._sum.amount!.times(100).toNumber())
      const net = report.products.reduce((sum, p) => sum + p.gross - p.discounts - p.reversals, 0) + report.fees + report.unpriced.total
      assert.equal(net, report.received - report.refunded)
      const { current } = (await call<ResultReport>("GET", `financial/result?from=${day}&to=${day}`, boss)).data, line = (key: string) => current.rows.find(r => r.key === key)!
      const given = await db.benefitUse.aggregate({ where: { usedAt: { not: null } }, _sum: { itemCents: true, feeCents: true } }), off = given._sum.itemCents! + given._sum.feeCents!
      assert.equal(line("gross").children!.find(c => c.key === "valor-descontos")!.cents, off)
      assert.equal(current.totals.net, report.received - report.refunded)
      const kept = await db.benefitUse.aggregate({ where: { state: "used" }, _sum: { itemCents: true, feeCents: true } })
      const r = (await call<{ rows: { orders: number; discountCents: number }[]; total: { discountCents: number; deliveryCents: number; cashbackUsed: number } }>("GET", `crm/results?from=${day}&to=${day}`, boss)).data
      assert.equal(r.total.discountCents + r.total.deliveryCents + r.total.cashbackUsed, (kept._sum.itemCents ?? 0) + (kept._sum.feeCents ?? 0))
    })
  } finally { await x.close() }
})
