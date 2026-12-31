// Gestão → Pagamentos online against a stand-in of Mercado Pago: what it lists, who may see it, and that looking changes nothing.
import assert from "node:assert/strict"
import test from "node:test"
import { fakeMercadoPago, fakeSettings } from "./fake-mercado-pago.ts"
import { audit, isolated } from "./operations.ts"
import { store } from "./store-tools.ts"
import { db } from "../server/db.ts"
import { saveSettings } from "../server/settings.ts"
import { pixStep } from "../server/store/charges.ts"
import { financialDate } from "../src/finance.ts"
import type { OnlinePaymentCheck, OnlinePaymentDetail, OnlinePaymentPage } from "../src/onlinePayments.ts"
import type { StoreConfig } from "../src/store/config.ts"

const minute = 60_000
test("the history of online payments", { skip: !isolated, timeout: 110_000 }, async t => {
  const pix: StoreConfig["pix"] = { on: true, key: "529.982.247-25", name: "Primos Teste", city: "Nova Iguaçu", method: "pix", minutes: 15 }
  const bank = await fakeMercadoPago(); process.env.PRIMOS_MERCADO_PAGO_URL = bank.url
  const s = await store({ pix }), { call, boss } = s
  t.after(() => { bank.close(); return s.close() })
  await saveSettings(fakeSettings, audit); await pixStep()
  const today = financialDate(Date.now()), all = { from: today, to: today, group: "all", origin: "all", kind: "all", search: "", offset: 0 }
  const page = async (part = {}, who = boss) => { const reply = await call<OnlinePaymentPage>("POST", "payments/online", who, { ...all, ...part }); assert.equal(reply.status, 200, reply.error); return reply.data }
  const detail = async (id: string, who = boss) => (await call<OnlinePaymentDetail>("GET", "payments/online/" + id, who)).data
  const compare = (id: string, who = boss) => call<OnlinePaymentCheck>("POST", `payments/online/${id}/check`, who, {})
  const soon = () => pixStep(Date.now() + 2 * minute), chargeOf = (onlineId: string) => db.pixCharge.findFirstOrThrow({ where: { onlineId }, include: { order: { include: { payments: true } } } })
  const sent = async () => { const { input } = await s.sent({ method: "pix", prepay: true }); return { input, id: (await chargeOf(input.id)).id } }
  const paid = async () => { const made = await sent(); bank.pay(made.id); await soon(); return made }

  const open = await sent(), good = await paid(); assert.equal((await s.accept(good.input.id)).status, 200)
  const cents = good.input.expectedCents

  await t.test("lists what was paid and what was not, with totals", async () => {
    const found = await page(); assert.equal(found.rows.length, 2); assert.equal(found.received, cents); assert.equal(found.returned, 0); assert.equal(found.attention, 0)
    assert.deepEqual([found.counts.all, found.counts.paid, found.counts.waiting], [2, 1, 1])
    const { order } = await chargeOf(good.input.id), row = found.rows.find(r => r.id === good.id)!
    assert.equal(row.order, order!.number); assert.equal(row.origin, "store"); assert.equal(row.kind, "pix"); assert.ok(row.reference)
    for (const search of ["#" + order!.number, row.reference!, row.code]) assert.deepEqual((await page({ search })).rows.map(r => r.id), [good.id], search)
    assert.equal((await page({ origin: "totem" })).rows.length, 0); assert.deepEqual((await page({ group: "waiting" })).rows.map(r => r.id), [open.id])
    assert.doesNotMatch(JSON.stringify(found), new RegExp(good.input.phone.replace(/\D/g, "")))
  })

  await t.test("uses the day in São Paulo", async () => {
    const at = (time: string) => db.pixCharge.update({ where: { id: open.id }, data: { createdAt: new Date(time) } }), before = (await db.pixCharge.findUniqueOrThrow({ where: { id: open.id } })).createdAt
    const day = async (d: string) => (await page({ from: d, to: d })).rows.length
    await at("2026-03-11T02:59:59Z"); assert.deepEqual([await day("2026-03-10"), await day("2026-03-11")], [1, 0])
    await at("2026-03-11T03:00:00Z"); assert.deepEqual([await day("2026-03-10"), await day("2026-03-11")], [0, 1])
    await at(before.toISOString())
  })

  await t.test("looking asks Mercado Pago and writes nothing", async () => {
    const before = JSON.stringify([await db.pixCharge.findMany({ orderBy: { id: "asc" } }), await db.pixRefund.count(), await db.payment.count()]), calls = bank.calls.length
    assert.deepEqual((await compare(good.id)).data.differences, [])
    bank.pay(open.id); assert.match((await compare(open.id)).data.differences[0], /não confirmado no Primos/); bank.of(open.id).status = "action_required"
    // Returned in Mercado Pago's own site, which Primos never hears of.
    bank.of(good.id).refunds.push({ key: "fora", amount: 1 }); assert.match((await compare(good.id)).data.differences[0], /^Devolvido: R\$ 0,00 no Primos e R\$ 1,00/); bank.of(good.id).refunds.pop()
    assert.ok(bank.calls.slice(calls).every(c => c.startsWith("GET ")))
    bank.will("down"); assert.equal((await compare(good.id)).status, 409); bank.will("ok")
    const row = bank.of(good.id); bank.rows.delete(row.id); assert.equal((await compare(good.id)).data.lookup, null); bank.rows.set(row.id, row)
    assert.equal(JSON.stringify([await db.pixCharge.findMany({ orderBy: { id: "asc" } }), await db.pixRefund.count(), await db.payment.count()]), before)
  })

  await t.test("a refund shows who approved it and leaves the net", async () => {
    const { order } = await chargeOf(good.input.id)
    assert.equal((await call("POST", "corrections", boss, { orderId: order!.id, action: "cancel", reason: "Teste", revision: order!.revision, status: order!.status, paymentId: order!.payments[0].id, deliveryVersion: null, confirmed: true })).status, 200)
    await soon(); const p = await detail(good.id); assert.equal(p.status.label, "Devolvido"); assert.equal(p.returned, cents); assert.equal(p.refunds.length, 1); assert.equal(p.refunds[0].state, "confirmed"); assert.ok(p.refunds[0].by); assert.ok(p.events.some(e => e.action === "Pix devolvido")); assert.ok(p.money)
    const found = await page(); assert.deepEqual([found.received, found.returned, found.counts.returned], [cents, cents, 1]); assert.deepEqual((await compare(good.id)).data.differences, [])
  })

  await t.test("what needs a person is the same list as in Pedidos online", async () => {
    const other = await paid(); assert.equal((await s.accept(other.input.id)).status, 200); await db.pixCharge.update({ where: { id: other.id }, data: { problem: "Contestado no banco do cliente" } })
    const found = await page(), { returns } = await s.inbox(); assert.equal(found.attention, 1); assert.deepEqual(found.returns, returns); assert.deepEqual((await page({ group: "attention" })).rows.map(r => r.id), returns.map(r => r.id))
  })

  await t.test("opens only with the permission, and refunds only with theirs", async () => {
    const clerk = await s.employee("caixa-online", ["online.view", "orders.view", "cash.operate"]), office = await s.employee("escritorio", ["payments.manage"])
    assert.equal((await call("POST", "payments/online", clerk, all)).status, 403); assert.equal((await call("GET", "payments/online/" + good.id, clerk)).status, 403); assert.equal((await compare(good.id, clerk)).status, 403)
    const seen = await page({}, office); assert.equal(seen.attention, 1); assert.deepEqual(seen.returns, []); assert.equal((await detail(good.id, office)).money, null)
    assert.equal((await call("GET", "payments/online/" + open.input.id, boss)).status, 404)
    for (const wrong of [{ from: "2026-12-31", to: "2020-01-01" }, { to: "2099-01-01" }, { group: "x" }, { extra: 1 }]) assert.equal((await call("POST", "payments/online", boss, { ...all, ...wrong })).status, 400)
  })
})
