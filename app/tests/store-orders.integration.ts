// The online store's order: what a customer sends, what the restaurant accepts and what each side then sees.
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { isolated, plain as simple } from "./operations.ts"
import { far, near, nowhere, place, store } from "./store-tools.ts"
import { db } from "../server/db.ts"
import { forgetRankings } from "../server/store/catalog.ts"
import { acceptAutomatically, expireDue } from "../server/store/orders.ts"
import { clearToday } from "../server/store/state.ts"
import { acceptInterrupted, releaseBooked, storeStep } from "../server/store/worker.ts"
import { currentMenu, publish } from "../server/menu.ts"

test("online orders", { skip: !isolated, timeout: 110_000 }, async t => {
  const s = await store(), { plain, line, ok, call, boss } = s, count = () => db.order.count()
  t.after(s.close)

  await t.test("the menu carries nothing internal", async () => {
    const view = await s.menu(), raw = JSON.stringify(view)
    assert.ok(view.items.length > 10)
    assert.doesNotMatch(raw, /ingredientId|"station":"[^"]|onHand|unitCost|minutes":[1-9]\d*,"p|Grill|Fryer|linkId|routes/)
    // A drawing tells shapes, colours and what may be left out. Never a fixed ingredient's name, an amount or a code.
    for (const i of view.items) for (const p of i.drawing?.pieces ?? []) { assert.deepEqual(Object.keys(p).filter(k => !["as", "color", "name", "short"].includes(k)), []); if (p.name) assert.ok(i.removable.includes(p.name), p.name) }
    assert.ok(view.items.some(i => i.drawing?.figure === "stack" && i.drawing.pieces.some(p => !p.name)), "the bread and the meat are drawn, unnamed")
    assert.ok(view.items.flatMap(i => [...i.groups.flatMap(g => g.options), ...i.extras]).every(o => ((o as { look?: object[] }).look ?? []).every(l => Object.keys(l).every(k => ["as", "color", "short", "top", "name"].includes(k)) && (!("name" in l) || o.parts.some(p => p.name === l.name)))), "a name only for what may be left out")
    assert.ok(view.items.every(i => i.minutes === null && i.parts.every(p => p.amount === 0) && !Object.keys(i.prices).length))
    assert.ok(view.kinds.pickup?.now && view.kinds.delivery?.now && !view.kinds.table)
    assert.deepEqual(view.popular, [], "nothing is popular without enough finished orders")
  })

  await t.test("a pickup order exists only after acceptance, once", async () => {
    const before = await count(), numbers = (await db.serviceState.findUniqueOrThrow({ where: { id: 1 } })).lastNumber
    const { input, track } = await s.sent({ name: "Ana Fictícia", notes: "Sem talher" })
    assert.equal(track.state, "submitted"); assert.equal(track.number, null)
    assert.equal(await count(), before); assert.equal((await db.serviceState.findUniqueOrThrow({ where: { id: 1 } })).lastNumber, numbers)
    assert.equal(await db.printJob.count({ where: { order: { source: "Online" } } }).catch(() => 0), 0)
    // The answer was lost: the same thing arrives again, twice at once.
    const again = await Promise.all([s.post(input), s.post(input)])
    assert.deepEqual(again.map(r => r.status), [200, 200]); assert.equal(again[0].data.code, track.code)
    assert.equal(await db.onlineOrder.count(), 1)
    // Same id, other content or other secret.
    assert.equal((await s.post({ ...input, notes: "Outra" })).data.code, "used")
    assert.equal((await s.post({ ...input, token: "x".repeat(43) })).data.code, "used")
    const replies = await Promise.all([s.accept(input.id), s.accept(input.id), s.accept(input.id)])
    assert.deepEqual(replies.map(r => r.status).sort(), [200, 409, 409])
    assert.equal(await count(), before + 1)
    const order = await db.order.findFirstOrThrow({ where: { source: "Online" }, include: { lines: true, stationTasks: true, delivery: true } })
    assert.equal(order.customer, "Ana Fictícia"); assert.equal(order.contactPhone, input.phone); assert.equal(order.notes, "Sem talher"); assert.equal(order.preferredMethod, "pix"); assert.ok(order.stationTasks.length); assert.equal(order.customerId, null)
    const now = await s.track(input.token)
    assert.equal(now.state, "accepted"); assert.equal(now.number, order.number); assert.equal(now.paid, false, "a chosen method is not a payment")
    assert.equal(now.totalCents, input.expectedCents)
    // Tickets were made once.
    assert.equal(await db.stationTask.count({ where: { orderId: order.id } }), order.stationTasks.length)
  })

  await t.test("delivery uses the area, fee and change of the restaurant", async () => {
    const seen = await s.check({ kind: "delivery", point: near }), away = await s.check({ kind: "delivery", point: far })
    assert.equal(seen.feeCents, 500); assert.equal(away.feeCents, 1200); assert.equal(seen.area?.name, "Perto")
    assert.match((await s.check({ kind: "delivery", point: nowhere })).problems[0].text, /não entregamos/)
    assert.match((await s.check({ kind: "delivery", point: null })).problems[0].text, /Informe o endereço/)
    // A lower total, or a position outside, never passes.
    const cheap = await s.prepare({ kind: "delivery", expectedCents: seen.totalCents - 500 })
    assert.equal((await s.post(cheap)).data.code, "changed")
    assert.equal((await s.post({ ...cheap, expectedCents: seen.totalCents, point: nowhere })).data.code, "changed")
    assert.match((await s.post(await s.prepare({ kind: "delivery", method: "cash", tenderedCents: seen.totalCents - 1 }))).data.error!, /troco/i)
    const { orderId } = await s.accepted({ kind: "delivery", method: "cash", tenderedCents: 10_000, place: { ...place, complement: "Casa 2", instructions: "Tocar a campainha" } })
    const job = await db.delivery.findUniqueOrThrow({ where: { orderId } })
    assert.equal(+job.fee, 5); assert.equal(job.areaId, "perto"); assert.equal(job.collection, "cash"); assert.equal(+job.tendered!, 100); assert.match(job.address, /Rua Fictícia, 10, Casa 2/); assert.match(job.reference, /Portão azul · Tocar/)
    assert.equal(await db.deliveryEntrance.count(), 0, "a customer's address teaches the local index nothing")
  })

  await t.test("free delivery says what is missing, and keeps it", async () => {
    const items = (await s.check()).itemsCents
    const offer = (name: string, min: number, areas: string[]) => s.offer("promotion", name, { text: name, internal: "", trigger: "auto", priority: 0, combine: "together", group: "", limits: {}, benefits: [{ kind: "delivery", mode: "free", value: 0 }], rules: { all: true, groups: [{ all: true, items: [{ kind: "subtotal", min }, ...(areas.length ? [{ kind: "area" as const, in: areas }] : [])] }] } })
    assert.equal((await s.check({ kind: "delivery" })).freeDeliveryCents, null)
    const close = await offer("Frete grátis perto", items + 1, ["perto"])
    assert.equal((await s.check({ kind: "delivery", point: near })).freeDeliveryCents, 1)
    for (const point of [far, nowhere, null]) assert.equal((await s.check({ kind: "delivery", point })).freeDeliveryCents, null, "nothing is promised outside the area or before the address")
    await s.status(close, "paused")
    const everywhere = await offer("Frete grátis", items * 2, [])
    for (const point of [near, far, null]) assert.equal((await s.check({ kind: "delivery", point })).freeDeliveryCents, items)
    assert.equal((await s.check({ kind: "pickup" })).freeDeliveryCents, null)
    // Adding exactly what was missing does it, and the accepted order keeps it.
    const lines = [line(plain[0], 2)], reached = await s.check({ kind: "delivery", lines })
    assert.equal(reached.freeDeliveryCents, 0); assert.equal(reached.feeDiscountCents, 500); assert.equal(reached.totalCents, items * 2)
    assert.equal((await s.check({ kind: "delivery", point: null, lines })).freeDeliveryCents, 0)
    const { orderId } = await s.accepted({ kind: "delivery", lines })
    assert.equal(+(await db.order.findUniqueOrThrow({ where: { id: orderId } })).total * 100, items * 2)
    await s.status(everywhere, "paused")
    assert.equal((await s.check({ kind: "delivery" })).freeDeliveryCents, null)
  })

  await t.test("a menu change never passes unseen", async () => {
    const stale = await s.prepare(), { items, version } = await currentMenu(), item = items.find(i => i.id === plain[0].id)!
    const waiting = await s.sent({ lines: [line(plain[0], 2)] })
    await publish({ version, product: { ...item, base: item.base + 3 } }, "test")
    assert.equal((await s.post(stale)).data.code, "changed")
    const now = await s.check()
    assert.equal(now.lines[0].unitCents, Math.round((item.base + 3) * 100))
    // Agreed before the change: the price stays.
    const reply = await s.accept(waiting.input.id)
    assert.equal(reply.status, 200, reply.error)
    assert.equal(Math.round(+(await db.order.findUniqueOrThrow({ where: { id: reply.data.orderId } })).total * 100), waiting.input.expectedCents)
    // Sold out after it was sent: staff read why, and nothing is created.
    const late = await s.sent(), current = await currentMenu(), before = await count()
    await publish({ version: current.version, product: { ...current.items.find(i => i.id === item.id)!, availability: "soldOut" } }, "test")
    const refused = await s.accept(late.input.id)
    assert.equal(refused.status, 409); assert.match(refused.error!, /saiu do cardápio/); assert.equal(await count(), before)
    assert.match((await s.inbox()).rows.find(r => r.id === late.input.id)!.short[0], /saiu do cardápio/)
    assert.match((await s.check()).problems[0].text, /em falta|não está mais/)
    await ok("POST", "online/reject", { id: late.input.id, reason: "unavailable", message: "", note: "Acabou o pão" })
    const told = await s.track(late.input.token)
    assert.equal(told.state, "rejected"); assert.equal(told.detail, "Um dos produtos acabou."); assert.doesNotMatch(JSON.stringify(told), /pão/)
    assert.equal((await s.accept(late.input.id)).status, 409)
    const last = await currentMenu(); await publish({ version: last.version, product: { ...last.items.find(i => i.id === item.id)!, availability: "active" } }, "test")
  })

  await t.test("an ingredient that ran out is shown before sending", async () => {
    const { items } = await currentMenu(), item = items.find(i => i.availability === "active" && simple(i) && i.removable.length && i.parts.some(p => i.removable.includes(p.name)))!
    const name = item.removable.find(r => item.parts.some(p => p.name === r))!, ingredientId = item.parts.find(p => p.name === name)!.ingredientId!
    const waiting = await s.sent({ lines: [line(item)] })
    await db.ingredient.update({ where: { id: ingredientId }, data: { available: false } })
    const seen = await s.check({ lines: [line(item)] })
    assert.deepEqual(seen.lines[0].without, [name])
    assert.equal((await s.post(await s.prepare({ lines: [line(item)] }))).data.code, "changed", "not agreed yet")
    const { input } = await s.sent({ lines: [line(item, 1, { ["-" + name]: "remove" })] })
    assert.equal((await s.accept(input.id)).status, 200)
    const reply = await s.accept(waiting.input.id)
    assert.equal(reply.status, 409); assert.match(reply.error!, new RegExp(name))
    assert.equal((await s.accept(waiting.input.id, { agreed: true })).status, 200)
    await db.ingredient.update({ where: { id: ingredientId }, data: { available: true } })
  })

  await t.test("customers cancel before the answer and ask afterwards", async () => {
    const first = await s.sent(), head = (token: string) => ({ "x-order-token": token })
    assert.equal((await s.guest.send<{ state: string }>("POST", "track/cancel", {}, head(first.input.token))).data.state, "canceled")
    assert.equal((await s.accept(first.input.id)).status, 409)
    const second = await s.accepted(), asked = await s.guest.send<{ cancelAsked: boolean; state: string }>("POST", "track/cancel", {}, head(second.input.token))
    assert.equal(asked.data.state, "accepted"); assert.ok(asked.data.cancelAsked)
    assert.equal((await db.order.findUniqueOrThrow({ where: { id: second.orderId } })).canceledAt, null)
    assert.equal((await s.correct(second.orderId, { action: "cancel" })).status, 200)
    assert.equal((await s.track(second.input.token)).state, "canceled")
  })

  await t.test("unanswered requests end by themselves", async () => {
    const { input } = await s.sent()
    assert.equal(await expireDue(), false)
    await db.onlineOrder.update({ where: { id: input.id }, data: { deadline: new Date(Date.now() - 1000) } })
    assert.match((await s.accept(input.id)).error!, /prazo/)
    assert.ok(await storeStep())
    assert.equal((await s.track(input.token)).state, "expired")
  })

  await t.test("two customers never take the last place", async () => {
    await s.set({ schedule: { on: true, leadMinutes: 60, days: 2, slotMinutes: 30, perSlot: 1 } })
    const { slots } = await s.check(), slot = slots[4].at
    const inputs = await Promise.all(Array.from({ length: 6 }, () => s.prepare({ slot })))
    const replies = await Promise.all(inputs.map(i => s.post(i)))
    assert.deepEqual(replies.map(r => r.status).sort(), [201, 409, 409, 409, 409, 409])
    assert.ok((await s.check()).slots.find(x => x.at === slot)!.full)
    const won = inputs[replies.findIndex(r => r.status === 201)], reply = await s.accept(won.id)
    assert.equal(reply.status, 200, reply.error)
    const order = await db.order.findUniqueOrThrow({ where: { id: reply.data.orderId } })
    assert.ok(order.heldUntil && +order.heldUntil < Date.parse(slot)); assert.equal(+order.promisedAt, Date.parse(slot))
    assert.equal(await db.printJob.count({ where: { orderId: order.id } }), 0)
    assert.equal((await s.track(won.token)).title, "Pedido agendado")
    assert.equal(await releaseBooked(), false)
    // The computer was off at the time: the next step sends it.
    assert.ok(await releaseBooked(new Date(+order.heldUntil + 3_600_000)))
    assert.equal((await db.order.findUniqueOrThrow({ where: { id: order.id } })).heldUntil, null)
    assert.equal(await releaseBooked(new Date(+order.heldUntil + 3_600_000)), false)
    await s.set({ schedule: { on: false, leadMinutes: 60, days: 2, slotMinutes: 30, perSlot: 1 } })
  })

  await t.test("limits, pauses, hours and duplicates", async () => {
    await s.set({ minimumCents: 100_000 }); assert.ok((await s.check()).problems.some(p => p.code === "minimum")); await s.set({ minimumCents: 0 })
    await s.set({ limits: { ...s.defaults.limits, units: 2 } }); assert.ok((await s.check({ lines: [line(plain[0], 3)] })).problems.some(p => p.code === "limit")); await s.set({ limits: s.defaults.limits })
    await ok("POST", "online/pause", { pause: "delivery", until: null })
    assert.ok((await s.check({ kind: "delivery" })).problems.length); assert.equal((await s.check()).problems.length, 0)
    await ok("POST", "online/pause", { pause: null, until: null })
    // Today's own hours reach the store, the checkout and the staff, and end by themselves.
    await ok("POST", "online/today", { action: "close", kinds: ["delivery"], to: null })
    assert.equal((await s.menu()).kinds.delivery!.reason, "closed"); assert.ok((await s.check({ kind: "delivery" })).problems.some(p => p.code === "store")); assert.equal((await s.check()).problems.length, 0)
    assert.equal((await call("POST", "online/today", boss, { action: "close", kinds: ["delivery"], to: null })).status, 409, "already closed")
    assert.equal((await call("POST", "online/today", boss, { action: "open", kinds: ["delivery"], to: new Date(Date.now() - 60_000).toISOString() })).status, 409)
    await ok("POST", "online/today", { action: "open", kinds: ["delivery"], to: new Date(Date.now() + 2 * 3_600_000).toISOString() }); assert.equal((await s.menu()).kinds.delivery!.now, true)
    const { today } = (await s.inbox()).switches; assert.ok(today?.delivery && !today.pickup)
    assert.equal(await clearToday(), false); assert.equal(await clearToday(new Date(today.delivery.until)), true); assert.equal((await s.inbox()).switches.today, null)
    assert.equal((await call("POST", "online/today", boss, { action: "normal", kinds: [], to: null })).status, 409)
    const before = (await s.check()).minutes; await ok("POST", "online/extra", { prep: 20, travel: 0 }); assert.equal((await s.check()).minutes, before + 20); await ok("POST", "online/extra", { prep: 0, travel: 0 })
    const { input } = await s.sent({ phone: "21955550000" }), twin = await s.prepare({ phone: "21955550000" })
    assert.equal((await s.post(twin)).data.code, "duplicate"); assert.equal((await s.post({ ...twin, again: true })).status, 201)
    await s.accept(input.id)
    // Capacity counts orders in progress.
    await s.set({ limits: { ...s.defaults.limits, active: 1 } }); assert.ok((await s.check()).problems.some(p => /limite/.test(p.text))); await s.set({ limits: s.defaults.limits })
    const closed = await call("POST", "online/store/open", boss, { accepting: false }); assert.equal(closed.status, 200)
    assert.equal((await s.guest.send("POST", "check", s.cart())).data.code, "closed"); assert.ok((await s.menu()).items.length)
    await ok("POST", "online/store/open", { accepting: true })
  })

  await t.test("automatic acceptance leaves doubts for a person", async () => {
    await s.set({ acceptance: { automatic: true, fromWhatsApp: false, minutes: 10 } })
    const { track } = await s.sent(); assert.equal(track.state, "accepted")
    await ok("POST", "online/manual", { until: new Date(Date.now() + 60_000).toISOString() })
    const { input, track: waiting } = await s.sent(); assert.equal(waiting.state, "submitted")
    await ok("POST", "online/manual", { until: null })
    // As after a crash between saving the request and answering it. One from long before is with a person.
    const age = (minutes: number, where: object = { id: input.id }) => db.onlineOrder.updateMany({ where, data: { createdAt: new Date(Date.now() - minutes * 60_000) } })
    await age(20, { state: "submitted" }); assert.equal(await acceptInterrupted(), false); await age(1); assert.equal(await acceptInterrupted(), true); assert.equal(await acceptInterrupted(), false)
    assert.equal((await db.onlineOrder.findUniqueOrThrow({ where: { id: input.id } })).state, "accepted")
    await s.set({ acceptance: { automatic: false, fromWhatsApp: false, minutes: 10 } })
  })

  await t.test("orders started in WhatsApp have their own automatic rule", async () => {
    const manual = (until: string | null) => ok("POST", "online/manual", { until }), later = () => new Date(Date.now() + 60_000).toISOString()
    /** One of each kind, left waiting as if the server had stopped right after saving them. */
    const pair = async () => {
      await manual(later()); const [store, chat] = [(await s.sent()).input.id, (await s.sent()).input.id]
      await db.onlineOrder.update({ where: { id: chat }, data: { startedInWhatsApp: true } })
      return { store, chat, state: async () => Promise.all([store, chat].map(async id => (await db.onlineOrder.findUniqueOrThrow({ where: { id } })).state)) }
    }
    for (const [automatic, fromWhatsApp] of [[false, false], [true, false], [false, true], [true, true]]) {
      await s.set({ acceptance: { automatic, fromWhatsApp, minutes: 10 } })
      const { state } = await pair()
      assert.deepEqual((await s.inbox()).automatic, { store: automatic, whatsapp: fromWhatsApp })
      await acceptInterrupted(); assert.deepEqual(await state(), ["submitted", "submitted"], "by hand for now")
      await manual(null); await acceptInterrupted()
      assert.deepEqual(await state(), [automatic, fromWhatsApp].map(on => on ? "accepted" : "submitted"))
      await db.onlineOrder.updateMany({ where: { state: "submitted" }, data: { state: "rejected" } })
    }
    // What cannot be made waits for a person, with the reason, and is one of the store's orders all along.
    const { chat } = await pair(); await manual(null)
    const row = await db.onlineOrder.findUniqueOrThrow({ where: { id: chat } }), details = row.details as { lines: { productId: string }[] }
    await db.onlineOrder.update({ where: { id: chat }, data: { details: { ...details, lines: details.lines.map(l => ({ ...l, productId: "nenhum" })) } } })
    assert.equal(await acceptAutomatically(chat), false)
    const seen = (await s.inbox()).rows.find(r => r.id === chat)!
    assert.deepEqual([seen.state, seen.startedInWhatsApp], ["submitted", true]); assert.match(seen.issue!, /saiu do cardápio/)
    await db.onlineOrder.updateMany({ where: { state: "submitted" }, data: { state: "rejected" } })
    // A version published before the choice existed, and a page opened before it.
    const { published } = await db.storeState.findUniqueOrThrow({ where: { id: 1 } }), { config } = await db.storeVersion.findUniqueOrThrow({ where: { version: published! } })
    const older = structuredClone(config) as { acceptance: { fromWhatsApp?: boolean } }; delete older.acceptance.fromWhatsApp
    await db.storeVersion.update({ where: { version: published! }, data: { config: older } })
    assert.deepEqual((await s.inbox()).automatic, { store: true, whatsapp: false })
    await s.set({ acceptance: { automatic: false, minutes: 10 } as never }); assert.deepEqual((await s.inbox()).automatic, { store: false, whatsapp: false })
  })

  await t.test("on paper the customer sees the preparation without anyone tapping it", async () => {
    await ok("POST", "stations", { action: "paper", paper: true })
    const { input, orderId } = await s.accepted()
    const cooking = await s.track(input.token)
    assert.equal(cooking.title, "Em preparo"); assert.equal(cooking.steps.find(step => step.key === "ready")!.done, false)
    const { revision } = await db.order.findUniqueOrThrow({ where: { id: orderId } })
    await ok("PATCH", "orders/" + orderId + "/status", { status: "ready", revision })
    assert.equal((await s.track(input.token)).title, "Pronto para retirada")
    await ok("POST", "stations", { action: "paper", paper: false })
  })

  await t.test("the kitchen, the Caixa and the customer agree to the end", async () => {
    const { input, orderId } = await s.accepted(), order = await db.order.findUniqueOrThrow({ where: { id: orderId } }), head = { "x-order-token": input.token }
    await s.settle({ id: orderId, total: +order.total })
    assert.equal((await s.track(input.token)).paid, true)
    await s.cook(orderId); assert.equal((await s.track(input.token)).title, "Pronto para retirada")
    const { revision } = await db.order.findUniqueOrThrow({ where: { id: orderId } })
    assert.equal((await call("PATCH", "orders/" + orderId + "/status", boss, { status: "completed", revision })).status, 200)
    const done = await s.track(input.token); assert.equal(done.title, "Pedido retirado"); assert.ok(done.canRate && done.canRepeat)
    const rating = { overall: 5, food: 4, delivery: null, packaging: null, service: 5, comment: "Muito bom" }
    assert.equal((await s.guest.send("POST", "track/rate", rating, head)).status, 200); assert.equal((await s.guest.send("POST", "track/rate", rating, head)).status, 409)
    const day = new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10), figures = await ok<{ sales: { orders: number; cents: number }; sent: number; accepted: number }>("GET", `online/indicators?from=${day}&to=${day}`)
    assert.deepEqual(figures.sales, { orders: 1, cents: input.expectedCents }, "requests and unpaid orders are not sales"); assert.ok(figures.sent > figures.accepted && figures.accepted > 1)
    const report = await ok<{ overall: { average: number } }>("GET", `online/feedback?from=${day}&to=${day}`); assert.equal(report.overall.average, 5)
    forgetRankings()
  })
  await t.test("counter orders cannot pretend to be online", async () => assert.equal((await s.place({ part: { source: "Online" } })).status, 403))
  assert.equal(await db.onlineOrder.count({ where: { state: "accepted", orderId: null } }), 0)
  void randomUUID
})
