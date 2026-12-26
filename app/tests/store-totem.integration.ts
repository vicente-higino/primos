// The Totem shows the store's menu and takes Pix and cards by a QR code, against a stand-in of Mercado Pago. The order
// exists only once it is paid, cooks at once, and money for what cannot be made goes back by itself.
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { promotion, when } from "./crm-tools.ts"
import { fakeMercadoPago, fakeSettings } from "./fake-mercado-pago.ts"
import { audit, enroll, isolated } from "./operations.ts"
import { store } from "./store-tools.ts"
import { drawer } from "../server/cash.ts"
import { db } from "../server/db.ts"
import { stationQueue } from "../server/orders.ts"
import { saveSettings } from "../server/settings.ts"
import { pixReturns, pixStep } from "../server/store/charges.ts"
import { setSite } from "../server/store/origin.ts"
import { expireDue } from "../server/store/orders.ts"
import { indicators } from "../server/store/reports.ts"
import { everyItem } from "../src/crm/offers.ts"
import type { TotemQuote } from "../src/crm/model.ts"
import type { StoreConfig } from "../src/store/config.ts"
import { dayOf } from "../src/store/hours.ts"
import type { StoreView } from "../src/store/model.ts"
import type { TotemPayInput, TotemPayment, TotemRecent } from "../src/totem/model.ts"

const minute = 60_000
test("the Totem is paid by QR code with the online store's payments", { skip: !isolated, timeout: 110_000 }, async t => {
  const pix: StoreConfig["pix"] = { on: true, key: "529.982.247-25", name: "Primos Teste", city: "Nova Iguaçu", method: "pix", minutes: 15 }
  const card: StoreConfig["card"] = { on: true, method: "credit", installments: 1, minutes: 30 }
  const bank = await fakeMercadoPago(); process.env.PRIMOS_MERCADO_PAGO_URL = bank.url
  // The store itself takes no orders: the Totem does not depend on it.
  const s = await store({ pix }, false), { call, boss } = s, totem = await enroll({ terminal: "Kiosk" }), other = await enroll({ terminal: "Kiosk" })
  t.after(() => { bank.close(); return s.close() })
  { const { draftVersion } = await s.ok<{ draftVersion: number }>("POST", "online/store/draft", { section: "card", values: { card }, draftVersion: (await s.admin()).draftVersion }); await s.ok("POST", "online/store/publish", { draftVersion, note: "" }) }
  const soon = (wait = 2 * minute) => pixStep(Date.now() + wait), view = async () => { const reply = await call<StoreView>("GET", "totem", totem); assert.equal(reply.status, 200, reply.error); return reply.data }
  const row = (id: string) => db.onlineOrder.findUniqueOrThrow({ where: { id }, include: { charges: { include: { refunds: true } }, order: { include: { payments: true, stationTasks: true } } } })
  const cooking = async (id: string) => { const { order } = await row(id); return !!order && (await Promise.all(order.stationTasks.map(x => stationQueue(x.station)))).flat().some(o => o.id === order.id) }
  const refunds = (key: string) => bank.of(key).refunds.map(r => Math.round(r.amount * 100)), state = async (id: string, who = totem) => (await call<TotemPayment>("GET", "totem/payments/" + id, who)).data
  const input = async (more: Partial<TotemPayInput> = {}): Promise<TotemPayInput> => {
    const lines = more.lines ?? s.lines([[0, 2]]).map(({ id, productId, quantity, changes }) => ({ id, productId, quantity, changes, notes: "" })), orderType = more.orderType ?? "Pickup"
    const { data } = await call<TotemQuote>("POST", "crm/totem", totem, { orderType, lines: lines.map(({ notes: _, ...l }) => ({ ...l, name: "x" })) })
    return { id: randomUUID(), orderType, card: false, name: "", lines, menuVersion: s.menu ? (await view()).menuVersion : 0, expectedCents: data.totalCents, ...more }
  }
  const send = (body: TotemPayInput, who = totem) => call<TotemPayment>("POST", "totem/payments", who, body)
  const open = async (more: Partial<TotemPayInput> = {}) => { const body = await input(more), reply = await send(body); assert.equal(reply.status, 201, reply.error); return { body, pay: reply.data, charge: (await row(body.id)).charges[0] } }

  await t.test("payments are offered only with a provider that confirms them, and where Pagamentos accepts them", async () => {
    await pixStep(); assert.deepEqual((await view()).methods, { pickup: [], table: [] }); assert.equal((await send(await input())).status, 409)
    await saveSettings(fakeSettings, audit); await pixStep(); assert.deepEqual((await view()).methods.pickup!.map(m => m.name), ["Pix", "Cartão"])
    await db.paymentMethod.update({ where: { id: "credit" }, data: { kiosk: false } }); assert.deepEqual((await view()).methods.table!.map(m => m.name), ["Pix"]); assert.equal((await send(await input({ card: true }))).status, 409); await db.paymentMethod.update({ where: { id: "credit" }, data: { kiosk: true } })
  })

  await t.test("the menu is the store's, with the Totem's prices and nothing internal", async () => {
    const item = s.plain[0]; await s.set({ products: { [item.id]: { hidden: true, hours: [{ days: [1], from: "03:00", to: "03:01" }], description: "Da casa" } } })
    const { version, items } = await db.menuRevision.findFirstOrThrow({ orderBy: { version: "desc" } }), changed = (items as unknown as { id: string; prices: object }[]).map(i => i.id === item.id ? { ...i, prices: { ...i.prices, Kiosk: 77.7, Online: 11.1 } } : i)
    await db.menuRevision.update({ where: { version }, data: { items: changed as never } })
    const seen = await view(), mine = seen.items.find(i => i.id === item.id)!, text = JSON.stringify(seen)
    assert.equal(mine.base, 77.7); assert.equal(mine.description, "Da casa"); assert.equal(mine.hours, undefined); assert.ok(seen.items.some(i => i.drawing)); assert.doesNotMatch(text, /ingredientId|onHand|"cost"|52998224725|11\.1/)
    await db.menuRevision.update({ where: { version }, data: { items: items as never } }); await s.set({ products: {} })
    assert.equal((await call("GET", "totem/images/" + randomUUID(), totem)).status, 404)
  })

  await t.test("only a Totem gets in, and each sees only its own payments", async () => {
    const till = await enroll({ terminal: "Cashier" }), { body } = await open()
    for (const who of [boss, till]) assert.ok([403, 428].includes((await call("GET", "totem", who)).status)); assert.ok([403, 428].includes((await send(body, boss)).status))
    assert.equal((await call("GET", "totem/payments/" + body.id, other)).status, 409); assert.equal((await call("POST", `totem/payments/${body.id}/cancel`, other, {})).status, 409); assert.equal((await send(body, other)).status, 409)
    assert.equal((await call("GET", "online", totem)).status, 403); assert.equal((await state(body.id)).state, "open")
  })

  await t.test("a Pix is paid first; then it cooks, paid, as an order of the Totem", async () => {
    const who = { login: audit.actor, role: { id: 1, name: "Gerente" }, permissions: ["cash.operate", "cash.allShifts"] } as never, before = await drawer(who), stats = await indicators(dayOf(Date.now()), dayOf(Date.now()))
    const { body, pay, charge } = await open({ orderType: "Dine in" }); assert.equal(pay.state, "open"); assert.equal(pay.code, charge.payload); assert.equal(pay.cents, body.expectedCents); assert.ok(pay.left > 4 * minute && pay.left <= 5 * minute)
    // The same request again is the same payment. Other content with its id is refused.
    assert.equal((await send(body)).data.code, pay.code); assert.equal((await row(body.id)).charges.length, 1); assert.equal((await send({ ...body, card: true })).status, 409); assert.equal(await cooking(body.id), false)
    bank.pay(charge.id); await Promise.all([soon(), soon()]); const done = await state(body.id), { order } = await row(body.id)
    assert.equal(done.state, "paid"); assert.equal(done.number, order!.number); assert.equal(order!.source, "Kiosk"); assert.equal(order!.orderType, "Dine in"); assert.equal(order!.customer, "Totem"); assert.ok(await cooking(body.id))
    assert.equal(order!.payments.length, 1); assert.equal(order!.payments[0].method, "pix"); assert.equal(order!.payments[0].shiftId, null); assert.equal(Math.round(+order!.payments[0].amount * 100), body.expectedCents)
    // Neither the drawer nor the store's inbox and figures know it.
    assert.deepEqual((await drawer(who))!.totals, before!.totals); assert.ok(!(await s.inbox()).rows.some(r => r.id === body.id)); assert.deepEqual(await indicators(dayOf(Date.now()), dayOf(Date.now())), stats)
  })

  await t.test("a card is paid on the provider's page, which never sends the phone to the store", async () => {
    const { body, pay, charge } = await open({ card: true }); assert.equal(pay.state, "open"); assert.match(pay.code!, /^http/); assert.doesNotMatch(JSON.stringify(bank.of(charge.id).body), /success_url/)
    bank.refuse(charge.id); await soon(); assert.equal((await state(body.id)).state, "refused")
    // Another card on the same page still pays for it.
    bank.pay(charge.id); await soon(4 * minute); assert.equal((await state(body.id)).state, "paid"); assert.equal((await row(body.id)).order!.payments[0].method, "credit")
  })

  await t.test("going back ends the payment; money already sent still becomes the order, and later money goes back", async () => {
    const back = async (id: string) => (await call<TotemPayment>("POST", `totem/payments/${id}/cancel`, totem, {})).data, left = await open(); assert.equal((await back(left.body.id)).state, "canceled"); await soon(); assert.equal(bank.of(left.charge.id).status, "canceled"); assert.deepEqual((await row(left.body.id)).charges[0].refunds, [])
    const just = await open(); bank.pay(just.charge.id); assert.equal((await back(just.body.id)).state, "paid"); assert.ok(await cooking(just.body.id)); assert.equal((await back(just.body.id)).state, "paid"); assert.equal((await row(just.body.id)).cancelAskedAt, null)
    const late = await open(); bank.will("down"); assert.equal((await back(late.body.id)).state, "canceled"); bank.pay(late.charge.id); bank.will("ok"); await soon(); await soon(); assert.deepEqual(refunds(late.charge.id), [late.body.expectedCents]); assert.equal((await row(late.body.id)).orderId, null); assert.equal((await state(late.body.id)).state, "returned")
    // The Totem was switched off meanwhile.
    const off = await open(); await db.onlineOrder.update({ where: { id: off.body.id }, data: { payBy: new Date(Date.now() - 3 * minute) } }); await expireDue(); await soon(); assert.equal((await state(off.body.id)).state, "canceled"); assert.equal(bank.of(off.charge.id).status, "canceled"); assert.deepEqual(await pixReturns(), [])
  })

  await t.test("what ran out while it was being paid goes back whole", async () => {
    const { body, charge } = await open(), parts = s.plain[0].parts.flatMap(p => p.ingredientId ?? []), were = await db.ingredient.findMany({ where: { id: { in: parts } } })
    await db.ingredient.updateMany({ where: { id: { in: parts } }, data: { tracked: true, onHand: 0, reserved: 0 } }); bank.pay(charge.id); await soon(); await soon()
    const after = await state(body.id); assert.equal(after.state, "returned"); assert.match(after.message, /falta/); assert.deepEqual(refunds(charge.id), [body.expectedCents]); assert.equal((await row(body.id)).orderId, null)
    assert.equal((await send(await input({ id: randomUUID(), expectedCents: body.expectedCents }))).status, 409, "nor can it be paid for again")
    for (const { id, tracked, onHand, reserved } of were) await db.ingredient.update({ where: { id }, data: { tracked, onHand, reserved } })
  })

  await t.test("a Pix that cannot be made never goes on to the restaurant's own key", async () => {
    bank.will("refuse"); const body = await input(), reply = await send(body); assert.equal(reply.status, 201); await soon(minute); await soon(3 * minute); const seen = await state(body.id); assert.equal(seen.state, "failed"); assert.equal(seen.code, null); assert.equal((await row(body.id)).state, "paying"); bank.will("ok")
  })

  await t.test("it charges the promotion that was shown, and refuses another total or an old menu", async () => {
    const full = (await input()).expectedCents; await s.offer("promotion", "Dez no Totem", promotion({ kind: "percent", percent: 1_000, of: everyItem }, { text: "10% no Totem", rules: when({ kind: "source", in: ["Kiosk"] }) }))
    assert.deepEqual((await view()).offers, [{ name: "Dez no Totem", text: "10% no Totem" }]); assert.equal((await send(await input({ expectedCents: full }))).status, 409)
    const { body, charge } = await open(); assert.ok(body.expectedCents < full); bank.pay(charge.id); await soon(); const { order } = await row(body.id); assert.equal(Math.round(+order!.total * 100), body.expectedCents); assert.ok(+order!.discount > 0)
    assert.equal((await send(await input({ menuVersion: 9_999 }))).status, 409); assert.equal((await send({ ...await input(), lines: [] })).status, 400)
  })

  await t.test("the customer is called by name and finds the order again, on the Totem and on the phone", async () => {
    const recent = async () => (await call<TotemRecent[]>("GET", "totem/orders", totem)).data, atCounter = async (customer: string) => { const now = new Date().toISOString(), body = { id: randomUUID(), source: "Kiosk", customer, status: "new", orderType: "Pickup", createdAt: now, promisedAt: now, total: 0, menuVersion: (await view()).menuVersion, lines: s.lines([[0, 2], [1, 1]]) }; return { body, send: () => call<{ number: string; total: number; follow: string | null }>("POST", "orders", totem, body) } }
    // Without the store on the internet there is no page to send the phone to.
    const plain = (await (await atCounter("  ")).send()).data; assert.equal(plain.follow, null); assert.equal((await recent())[0].name, ""); assert.equal(await db.onlineOrder.count({ where: { order: { number: plain.number } } }), 0)
    setSite({ domain: "loja.exemplo.test", open: true })
    const token = (follow: string | null) => { const [, found] = /^https:\/\/loja\.exemplo\.test\/pedido#([\w-]{43})$/.exec(follow ?? "") ?? []; assert.ok(found); return found }
    const inboxed = (await s.inbox()).rows.length, { send, body } = await atCounter(" Ana <Maria>  Souza "), first = (await send()).data, secret = token(first.follow); assert.deepEqual((await send()).data, first, "the same request again is the same order and page")
    const order = await db.order.findFirstOrThrow({ where: { id: body.id } }); assert.equal(order.customer, "Ana Maria Souza"); const seen = await s.track(secret)
    assert.equal(seen.code, first.number); assert.equal(seen.number, first.number); assert.equal(seen.totem, true); assert.equal(seen.state, "accepted"); assert.equal(seen.paid, false); assert.equal(seen.totalCents, Math.round(first.total * 100)); assert.equal(seen.lines.length, 2); assert.ok(!seen.canCancel && !seen.canRate && !seen.canRepeat); assert.doesNotMatch(JSON.stringify(seen), /Ana|Souza/)
    // It cannot be canceled from the phone, since nobody would see the request.
    assert.equal((await s.guest.send("POST", "track/cancel", {}, { "x-order-token": secret })).status, 409); assert.equal((await db.onlineOrder.findUniqueOrThrow({ where: { id: body.id } })).cancelAskedAt, null); assert.equal((await s.inbox()).rows.length, inboxed)
    const { body: bought, charge } = await open({ name: "Bruno Lima" }); bank.pay(charge.id); await soon(); const done = await state(bought.id), paid = await s.track(token(done.follow)); assert.equal(paid.code, done.number); assert.equal(paid.paid, true); assert.equal((await row(bought.id)).order!.customer, "Bruno Lima")
    const list = await recent(); assert.deepEqual(list.filter(o => o.name).slice(0, 2).map(o => [o.number, o.name]), [[done.number, "Bruno"], [first.number, "Ana"]]); assert.match(list.find(o => o.number === first.number)!.items, /^2× .+ e mais 1$/); assert.doesNotMatch(JSON.stringify(list), /Lima|Souza|total|R\$/)
    await db.order.update({ where: { id: body.id }, data: { createdAt: new Date(Date.now() - 16 * minute) } }); assert.ok(!(await recent()).some(o => o.number === first.number)); assert.ok([403, 428].includes((await call("GET", "totem/orders", boss)).status))
    setSite({ domain: "", open: false })
  })

  await t.test("canceling the paid order sends the money back through the provider", async () => {
    const { body, charge } = await open(); bank.pay(charge.id); await soon(); const { order } = await row(body.id)
    const reply = await call("POST", "corrections", boss, { orderId: order!.id, action: "cancel", reason: "Teste", revision: order!.revision, status: order!.status, paymentId: order!.payments[0].id, deliveryVersion: null, confirmed: true }); assert.equal(reply.status, 200, reply.error)
    await soon(); assert.deepEqual(refunds(charge.id), [body.expectedCents])
  })
})
