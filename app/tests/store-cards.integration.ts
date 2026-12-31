// Cards are paid on the provider's own page before the restaurant hears of the order, against a stand-in of Mercado Pago:
// staff only see what is paid, accepting records it, and money for what was not accepted goes back by itself.
import assert from "node:assert/strict"
import test from "node:test"
import { fakeMercadoPago, fakeSettings } from "./fake-mercado-pago.ts"
import { audit, isolated } from "./operations.ts"
import { store } from "./store-tools.ts"
import { createBackup } from "../server/backups.ts"
import { db } from "../server/db.ts"
import { stationQueue } from "../server/orders.ts"
import { restoreBackup } from "../server/restore.ts"
import { saveSettings } from "../server/settings.ts"
import { pixReturns, pixStep } from "../server/store/charges.ts"
import { expireDue } from "../server/store/orders.ts"
import { indicators } from "../server/store/reports.ts"
import { dayOf } from "../src/store/hours.ts"
import type { StoreConfig } from "../src/store/config.ts"
import type { SubmitInput, Track } from "../src/store/model.ts"

const minute = 60_000
test("cards paid before the restaurant sees the order", { skip: !isolated, timeout: 110_000 }, async t => {
  const card: StoreConfig["card"] = { on: true, method: "credit", installments: 3, minutes: 30 }
  const bank = await fakeMercadoPago(); process.env.PRIMOS_MERCADO_PAGO_URL = bank.url
  const s = await store(), { call, boss } = s
  t.after(() => { bank.close(); return s.close() })
  const { draftVersion } = await s.ok<{ draftVersion: number }>("POST", "online/store/draft", { section: "card", values: { card }, draftVersion: (await s.admin()).draftVersion }); await s.ok("POST", "online/store/publish", { draftVersion, note: "" })
  const now = { method: "credit", prepay: true }, soon = (wait = 2 * minute) => pixStep(Date.now() + wait), returns = async () => (await s.inbox()).returns
  const online = (id: string) => db.onlineOrder.findUniqueOrThrow({ where: { id }, include: { charges: { orderBy: { createdAt: "asc" }, include: { refunds: true } }, order: { include: { payments: true, stationTasks: true } } } })
  const cooking = async (id: string) => { const { order } = await online(id); return !!order && (await Promise.all(order.stationTasks.map(x => stationQueue(x.station)))).flat().some(o => o.id === order.id) }
  const seen = async (id: string) => (await s.inbox()).rows.find(r => r.id === id), token = (input: SubmitInput) => ({ "x-order-token": input.token })
  /** Sent, with the card page open. */
  const sent = async (more = {}) => { const { input, track } = await s.sent({ ...now, ...more }); return { input, track, charge: (await online(input.id)).charges[0] } }
  const paid = async (more = {}) => { const made = await sent(more); bank.pay(made.charge.id); await soon(); return made }
  const again = (input: SubmitInput) => s.guest.send<Track>("POST", "track/again", {}, token(input)), refunds = (id: string) => bank.of(id).refunds.map(r => Math.round(r.amount * 100))

  await t.test("a card is offered only while the provider is set up", async () => {
    const offered = async () => (await s.check()).methods.some(m => m.card); await pixStep(); assert.equal(await offered(), false)
    assert.ok((await s.guest.send<{ problems: { code: string }[] }>("POST", "check", s.cart(now))).data.problems.some(p => p.code === "method"))
    // The switch in Integrações is only for the Pix, whose reserve is the restaurant's own key.
    await saveSettings({ ...fakeSettings, MERCADO_PAGO_PIX: "off" }, audit); await pixStep(); assert.ok(await offered()); assert.ok((await s.menu()).methods.pickup?.some(m => m.card))
    const seller = await s.employee("vendas", ["store.sales", "store.publish"]); assert.equal((await call("POST", "online/store/draft", seller, { section: "card", values: { card }, draftVersion: (await s.admin()).draftVersion })).status, 403)
  })

  await t.test("sending the order answers with the card page, and staff see nothing yet", async () => {
    const { input, track, charge } = await sent({ kind: "delivery" }), { body, amount } = bank.of(charge.id), text = JSON.stringify(body)
    assert.equal(track.state, "paying"); assert.equal(track.pix?.card?.state, "open"); assert.equal(track.pix?.card?.url, charge.url); assert.equal(track.paid, false)
    assert.equal(Number(amount) * 100, input.expectedCents); assert.match(text, /"max_installments":3/); assert.match(text, /"not_allowed_types":\["ticket","atm","bank_transfer","account_money","digital_currency"\]/)
    for (const secret of [input.name, input.phone, input.place!.street, input.token]) assert.ok(!text.includes(secret))
    assert.equal(await seen(input.id), undefined); assert.equal((await s.accept(input.id)).status, 409, "nobody accepts what is not paid")
    const back = () => s.guest.send<Track>("POST", "track/back", {}, token(input)); assert.equal((await back()).data.state, "paying", "coming back is not paying")

    bank.pay(charge.id); const arrived = (await back()).data; assert.equal(arrived.state, "submitted"); assert.ok(arrived.paid); assert.match(arrived.detail, /volta para o seu cartão/)
    const row = await seen(input.id); assert.equal(row?.ahead, "paid"); assert.ok(Date.parse(row!.deadline) > Date.now() + 9 * minute); assert.equal((await online(input.id)).order, null)
    const { data } = await s.accept(input.id); assert.ok(await cooking(input.id), "the kitchen starts on acceptance")
    const { order, charges } = await online(input.id); assert.equal(order!.id, data.orderId); assert.equal(order!.awaitingPix, false); assert.equal(order!.payments.length, 1); assert.equal(order!.payments[0].method, "credit"); assert.equal(order!.payments[0].shiftId, null); assert.equal(charges[0].paymentId, order!.payments[0].id)
    assert.equal((await db.delivery.findUniqueOrThrow({ where: { orderId: order!.id } })).collection, "prepaid"); await soon(); assert.deepEqual(refunds(charge.id), []); assert.ok((await s.track(input.token)).paid)
  })

  await t.test("refused by the restaurant, the money goes back by itself, once", async () => {
    // Whoever answers requests needs no permission to refund: not accepting is the decision.
    const clerk = await s.employee("atende", ["online.view", "online.accept", "online.reject"]), { input, charge } = await paid(), body = { id: input.id, reason: "other", message: "Sem entregador", note: "" }
    const both = await Promise.all([call("POST", "online/reject", clerk, body), call("POST", "online/reject", clerk, body)]); assert.deepEqual(both.map(r => r.status).sort(), [200, 409])
    await Promise.all([soon(), soon()]); assert.deepEqual(refunds(charge.id), [input.expectedCents]); assert.equal((await seen(input.id))?.ahead, "returned"); assert.deepEqual(await returns(), [])
    const track = await s.track(input.token); assert.equal(track.state, "rejected"); assert.match(track.detail, /Sem entregador.*devolvido/); assert.equal(track.paid, false)
    // Accepting and refusing at once: one of them wins, and the money follows it.
    const race = await paid(), [yes] = await Promise.all([s.accept(race.input.id), call("POST", "online/reject", boss, { ...body, id: race.input.id })]); await soon()
    assert.deepEqual(refunds(race.charge.id), yes.status === 200 ? [] : [race.input.expectedCents]); assert.equal(!!(await online(race.input.id)).order, yes.status === 200)
  })

  await t.test("without an answer in time, or given up by the customer, it goes back too", async () => {
    const late = await paid(); await expireDue(new Date(Date.now() + 60 * minute)); await soon(); assert.equal((await s.track(late.input.token)).state, "expired"); assert.deepEqual(refunds(late.charge.id), [late.input.expectedCents])
    const gone = await paid(); assert.equal((await s.guest.send<Track>("POST", "track/cancel", {}, token(gone.input))).data.state, "canceled"); await soon(); assert.deepEqual(refunds(gone.charge.id), [gone.input.expectedCents]); assert.match((await s.track(gone.input.token)).detail, /devolvido/)
  })

  await t.test("a refused card can be tried again, and a second payment waits for a person", async () => {
    const { input, charge } = await sent(); assert.equal((await again(input)).status, 409, "the page is still open")
    bank.refuse(charge.id); await soon(); const refused = await s.track(input.token); assert.equal(refused.pix?.card?.state, "refused"); assert.match(refused.title, /recusado/)
    const tries = await Promise.all([again(input), again(input)]); assert.deepEqual(tries.map(r => r.status).sort(), [200, 409]); const next = (await online(input.id)).charges.at(-1)!; assert.equal(tries.find(r => r.status === 200)!.data.pix?.card?.url, next.url)
    // Both pages end up paid.
    bank.pay(next.id); await soon(); bank.pay(charge.id); await soon(5 * minute); assert.equal((await s.accept(input.id)).status, 200); assert.equal((await online(input.id)).order!.payments.length, 1)
    const [row] = await returns(); assert.equal(row.id, charge.id); assert.equal((await call("POST", "online/pix-return", boss, { kind: "charge", id: row.id, send: true })).status, 200); await soon(); assert.deepEqual(refunds(charge.id), [input.expectedCents]); assert.deepEqual(refunds(next.id), [])
    const same = await sent(); bank.refuse(same.charge.id); await soon(); bank.pay(same.charge.id); await soon(4 * minute); assert.equal((await s.track(same.input.token)).state, "submitted", "another card on the same page")
  })

  await t.test("what nobody paid ends without reaching the restaurant, and a late approval goes back", async () => {
    const before = (await indicators(dayOf(Date.now()), dayOf(Date.now()))).sent
    const left = await sent(), slow = await sent({ kind: "delivery" }); bank.review(slow.charge.id); await soon(); assert.equal((await s.track(slow.input.token)).pix?.card?.state, "review")
    for (const { input } of [left, slow]) await db.onlineOrder.update({ where: { id: input.id }, data: { payBy: new Date(Date.now() - 5 * minute) } })
    await expireDue(); await pixStep(); assert.equal((await s.track(left.input.token)).state, "expired"); assert.equal(bank.of(left.charge.id).status, "canceled"); assert.equal(await seen(left.input.id), undefined); assert.equal((await s.track(slow.input.token)).state, "paying", "still being examined")
    await expireDue(new Date(Date.now() + 90 * minute)); assert.equal((await s.track(slow.input.token)).state, "expired"); bank.pay(slow.charge.id); await soon(120 * minute); await soon(120 * minute); assert.deepEqual(refunds(slow.charge.id), [slow.input.expectedCents]); assert.equal((await s.accept(slow.input.id)).status, 409)
    assert.equal((await indicators(dayOf(Date.now()), dayOf(Date.now()))).sent, before + 1, "only the one that was paid")
    const page = await sent(); assert.equal((await s.guest.send<Track>("POST", "track/cancel", {}, token(page.input))).data.state, "canceled"); await pixStep(); assert.equal(bank.of(page.charge.id).status, "canceled")
  })

  await t.test("a page that could not be made is tried again by the customer", async () => {
    bank.will("refuse"); const { input, track } = await s.sent(now); assert.equal(track.pix?.card?.state, "refused"); bank.will("ok"); assert.equal((await again(input)).data.pix?.card?.state, "open"); assert.equal((await online(input.id)).charges.length, 2)
    await s.guest.send("POST", "track/cancel", {}, token(input))
  })

  await t.test("automatic acceptance waits for the card", async () => {
    await s.set({ acceptance: { automatic: true, fromWhatsApp: false, minutes: 10 } }); const { input, charge } = await sent(); assert.equal((await online(input.id)).order, null); bank.pay(charge.id); await soon(); assert.ok(await cooking(input.id)); await s.set({ acceptance: { automatic: false, fromWhatsApp: false, minutes: 10 } })
  })

  await t.test("paid ahead, an order started in WhatsApp follows its own rule", async () => {
    for (const fromWhatsApp of [true, false]) {
      await s.set({ acceptance: { automatic: !fromWhatsApp, fromWhatsApp, minutes: 10 } }); const { input, charge } = await sent()
      await db.onlineOrder.update({ where: { id: input.id }, data: { startedInWhatsApp: true } }); bank.pay(charge.id); await soon()
      const row = await online(input.id); assert.equal(row.state, fromWhatsApp ? "accepted" : "submitted"); assert.equal(row.order?.payments.length ?? 0, fromWhatsApp ? 1 : 0)
      if (!fromWhatsApp) assert.equal((await s.accept(input.id)).status, 200, "by hand, as any other")
    }
    await s.set({ acceptance: { automatic: false, fromWhatsApp: false, minutes: 10 } })
  })

  await t.test("after acceptance, a refund still needs someone who may give it, and a dispute is shown", async () => {
    const { input, charge } = await paid(); await s.accept(input.id); const { order } = await online(input.id), body = { orderId: order!.id, action: "cancel", reason: "Teste", revision: order!.revision, status: order!.status, paymentId: order!.payments[0].id, deliveryVersion: null, confirmed: true }
    const clerk = await s.employee("cancela", ["orders.view", "orders.cancel"]); assert.equal((await call("POST", "corrections", clerk, body)).status, 403); assert.equal((await call("POST", "corrections", boss, body)).status, 200)
    await soon(); assert.deepEqual(refunds(charge.id), [input.expectedCents]); assert.match((await s.track(input.token)).detail, /cartão/)
    const other = await paid(); await s.accept(other.input.id); bank.dispute(other.charge.id); await db.pixCharge.update({ where: { id: other.charge.id }, data: { checkAt: new Date() } }); await soon(); const [row] = await returns(); assert.match(row.reason, /Contestado/); assert.equal(row.send, false)
    assert.equal((await call("POST", "online/pix-return", boss, { kind: "charge", id: other.charge.id, send: false })).status, 200)
  })

  await t.test("an old copy never gives back by itself what was served since", async () => {
    const waiting = await paid(), open = await sent(), copy = await createBackup("cartao"); await s.accept(waiting.input.id); await restoreBackup(copy.name, audit, true, { start() {}, stop() {} })
    await saveSettings({ ...fakeSettings, MERCADO_PAGO_PIX: "off" }, audit); bank.pay(open.charge.id); await soon(); await soon(); assert.deepEqual(refunds(waiting.charge.id), []); assert.deepEqual(refunds(open.charge.id), [])
    // The restore ended every login, so the list is read here.
    assert.deepEqual((await pixReturns()).map(r => r.id).sort(), [waiting.charge.id, open.charge.id].sort())
  })
})
