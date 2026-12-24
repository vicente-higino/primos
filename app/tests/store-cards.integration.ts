// Cards typed on the provider's own page, against a stand-in of Mercado Pago: what the store offers, refusals, reviews,
// late approvals, disputes and refunds. Pix, lost answers and restore are in store-charges.
import assert from "node:assert/strict"
import test from "node:test"
import { fakeMercadoPago, fakeSettings } from "./fake-mercado-pago.ts"
import { audit, isolated } from "./operations.ts"
import { store } from "./store-tools.ts"
import { db } from "../server/db.ts"
import { stationQueue } from "../server/orders.ts"
import { saveSettings } from "../server/settings.ts"
import { pixStep } from "../server/store/charges.ts"
import type { StoreConfig } from "../src/store/config.ts"
import type { Track } from "../src/store/model.ts"

const minute = 60_000
test("cards confirmed by a provider", { skip: !isolated, timeout: 110_000 }, async t => {
  const card: StoreConfig["card"] = { on: true, method: "credit", installments: 3, minutes: 30 }
  const bank = await fakeMercadoPago(); process.env.PRIMOS_MERCADO_PAGO_URL = bank.url
  const s = await store(), { call, boss, pay } = s
  t.after(() => { bank.close(); return s.close() })
  const { draftVersion } = await s.ok<{ draftVersion: number }>("POST", "online/store/draft", { section: "card", values: { card }, draftVersion: (await s.admin()).draftVersion }); await s.ok("POST", "online/store/publish", { draftVersion, note: "" })
  const now = { method: "credit", prepay: true }, soon = (wait = 2 * minute) => pixStep(Date.now() + wait), returns = async () => (await s.inbox()).returns
  const order = (id: string) => db.order.findUniqueOrThrow({ where: { id }, include: { payments: true, stationTasks: true, charges: { orderBy: { createdAt: "asc" }, include: { refunds: true } } } })
  const cooking = async (id: string) => (await Promise.all((await order(id)).stationTasks.map(x => stationQueue(x.station)))).flat().some(o => o.id === id)
  const waiting = async (more = {}) => { const made = await s.accepted({ ...now, ...more }); await pixStep(); return { ...made, charge: (await order(made.orderId)).charges.at(-1)! } }
  const again = (token: string) => s.guest.send<Track>("POST", "track/again", {}, { "x-order-token": token })

  await t.test("a card is offered only while the provider is set up", async () => {
    const offered = async () => (await s.check()).methods.some(m => m.card); await pixStep(); assert.equal(await offered(), false)
    assert.ok(!(await s.menu()).methods.pickup?.some(m => m.card)); assert.ok((await s.guest.send<{ problems: { code: string }[] }>("POST", "check", s.cart(now))).data.problems.some(p => p.code === "method"))
    // The switch in Integrações is only for the Pix, whose reserve is the restaurant's own key.
    await saveSettings({ ...fakeSettings, MERCADO_PAGO_PIX: "off" }, audit); await pixStep(); assert.ok(await offered()); assert.ok((await s.menu()).methods.pickup?.some(m => m.card))
    const seller = await s.employee("vendas", ["store.sales", "store.publish"]); assert.equal((await call("POST", "online/store/draft", seller, { section: "card", values: { card }, draftVersion: (await s.admin()).draftVersion })).status, 403)
  })

  await t.test("the customer pays on the provider's page and the kitchen starts", async () => {
    const { input, orderId, charge } = await waiting({ kind: "delivery" }), track = await s.track(input.token), { body, amount } = bank.of(charge.id), sent = JSON.stringify(body)
    assert.equal(track.pix?.card?.state, "open"); assert.equal(track.pix?.card?.url, charge.url); assert.equal(track.pix?.code, null)
    assert.equal(Number(amount) * 100, input.expectedCents); assert.match(sent, /"max_installments":3/); assert.match(sent, /bank_transfer/)
    for (const secret of [input.name, input.phone, input.place!.street, input.token]) assert.ok(!sent.includes(secret))
    const back = () => s.guest.send<Track>("POST", "track/back", {}, { "x-order-token": input.token }); assert.equal((await back()).data.pix?.card?.state, "open", "coming back is not paying"); assert.equal(await cooking(orderId), false)
    bank.pay(charge.id); assert.ok((await back()).data.paid); assert.ok(await cooking(orderId))
    const o = await order(orderId); assert.equal(o.payments.length, 1); assert.equal(o.payments[0].method, "credit"); assert.equal(o.payments[0].shiftId, null); assert.ok((await s.track(input.token)).paid)
  })

  await t.test("a refused card can be tried again, and never pays twice in silence", async () => {
    const { input, orderId, charge } = await waiting(); assert.equal((await again(input.token)).status, 409, "the page is still open")
    bank.refuse(charge.id); await soon(); const refused = await s.track(input.token); assert.equal(refused.pix?.card?.state, "refused"); assert.match(refused.title, /recusado/); assert.equal(await cooking(orderId), false)
    const tries = await Promise.all([again(input.token), again(input.token)]); assert.deepEqual(tries.map(r => r.status).sort(), [200, 409]); const next = (await order(orderId)).charges.at(-1)!; assert.notEqual(next.id, charge.id); assert.equal((await s.track(input.token)).pix?.card?.url, next.url)
    // Both pages end up paid.
    bank.pay(next.id); await soon(); assert.ok(await cooking(orderId)); bank.pay(charge.id); await soon(5 * minute)
    assert.equal((await order(orderId)).payments.length, 1); const [row] = await returns(); assert.equal(row.id, charge.id); assert.equal(row.send, true)
    assert.equal((await call("POST", "online/pix-return", boss, { kind: "charge", id: row.id, send: true })).status, 200); await soon(); assert.equal(bank.of(charge.id).refunds.length, 1); assert.equal(bank.of(next.id).refunds.length, 0)
  })

  await t.test("a card approved on the same page after a refusal still counts", async () => {
    const { orderId, charge } = await waiting(); bank.refuse(charge.id); await soon(); bank.pay(charge.id); await soon(4 * minute); assert.ok(await cooking(orderId)); assert.equal((await order(orderId)).payments.length, 1)
  })

  await t.test("a payment under review waits, and one approved much later needs a person", async () => {
    const quick = await waiting(); bank.review(quick.charge.id); await soon(); assert.equal((await s.track(quick.input.token)).pix?.card?.state, "review"); assert.equal(await cooking(quick.orderId), false); bank.pay(quick.charge.id); await soon(10 * minute); assert.ok(await cooking(quick.orderId))
    const slow = await waiting(); bank.review(slow.charge.id); await soon(); await db.onlineOrder.update({ where: { id: slow.input.id }, data: { payBy: new Date(Date.now() - 90 * minute) } }); bank.pay(slow.charge.id); await soon(60 * minute)
    assert.equal(await cooking(slow.orderId), false); const [row] = await returns(); assert.match(row.reason, /depois do prazo/); assert.equal((await call("POST", "online/pix-return", boss, { kind: "charge", id: row.id, send: false })).status, 200)
  })

  await t.test("a page that could not be made is tried again by the customer", async () => {
    const { input, orderId } = await s.accepted(now); bank.will("refuse"); await pixStep(); assert.equal((await s.track(input.token)).pix?.card?.state, "refused"); bank.will("ok"); assert.equal((await again(input.token)).data.pix?.card?.state, "open"); assert.equal((await order(orderId)).charges.length, 2)
  })

  await t.test("canceled or charged at the door, the page stops working; a refund goes back to the card", async () => {
    const gone = await waiting(); await s.correct(gone.orderId, { action: "cancel" }); await pixStep(); assert.equal(bank.of(gone.charge.id).status, "canceled")
    const door = await waiting(), o = await order(door.orderId); assert.equal((await pay({ id: door.orderId, total: +o.total }, "cash", { revision: o.revision })).status, 200); await pixStep(); assert.equal(bank.of(door.charge.id).status, "canceled")
    const paid = await waiting(); bank.pay(paid.charge.id); await soon(); const p = await order(paid.orderId)
    assert.equal((await call("POST", "corrections", boss, { orderId: p.id, action: "cancel", reason: "Teste", revision: p.revision, status: p.status, paymentId: p.payments[0].id, deliveryVersion: null, confirmed: true })).status, 200); await soon(); assert.equal(bank.of(paid.charge.id).refunds.length, 1); assert.match((await s.track(paid.input.token)).detail, /cartão/)
  })

  await t.test("a dispute is shown to whoever may refund, and sends nothing", async () => {
    const { orderId, charge } = await waiting(); bank.pay(charge.id); await soon(); bank.dispute(charge.id); await db.pixCharge.update({ where: { id: charge.id }, data: { checkAt: new Date() } }); await soon()
    const [row] = await returns(); assert.match(row.reason, /Contestado/); assert.equal(row.send, false); assert.equal((await call("POST", "online/pix-return", boss, { kind: "charge", id: charge.id, send: true })).status, 409); assert.equal((await order(orderId)).payments.length, 1)
  })
})
