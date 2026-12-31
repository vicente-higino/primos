// A busy evening of direct orders: many customers at once, lost answers, restarts, shortages and changes of price. Every
// amount is worked out again here from the raw menu, without the product's own price, offer or fee code.
import assert from "node:assert/strict"
import { randomBytes, randomUUID } from "node:crypto"
import test from "node:test"
import { audit, isolated, plain as simple } from "./operations.ts"
import { points, promotion, when } from "./crm-tools.ts"
import { far, near, place, store } from "./store-tools.ts"
import { db } from "../server/db.ts"
import { dispatch, manageCourier } from "../server/delivery.ts"
import { currentMenu, publish } from "../server/menu.ts"
import * as accounts from "../server/store/accounts.ts"
import { closeStoreDoor, openStoreDoor } from "../server/store/door.ts"
import { expireDue } from "../server/store/orders.ts"
import { releaseBooked } from "../server/store/worker.ts"
import type { MenuItem } from "../src/catalog.ts"
import { everyItem } from "../src/crm/offers.ts"
import type { Check, SubmitInput, Track } from "../src/store/model.ts"

let seed = 20261223
const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32 }, pick = <T>(list: T[]) => list[Math.floor(random() * list.length)], chance = (p: number) => random() < p
const cents = (price: number) => Math.round(price * 100)
type Made = { input: SubmitInput; expected: number; items: number; discount: number; fee: number; linked: number | null; state: "submitted" | "accepted" | "rejected" | "canceled" | "expired"; orderId?: string; patties: number; coupon: boolean }

test("five hundred online orders agree with independent accounts", { skip: !isolated, timeout: 170_000 }, async t => {
  const started = performance.now(), s = await store({ schedule: { on: true, leadMinutes: 60, days: 2, slotMinutes: 30, perSlot: 5 }, acceptance: { automatic: false, fromWhatsApp: false, minutes: 30 } })
  t.after(s.close)
  const { ok, call, boss } = s, sandwich = (i: MenuItem) => simple(i) && i.removable.length > 1 && i.parts.length > 2
  // ---- The menu: a combo, a limited ingredient, a coupon, an automatic offer and points
  let menu = await currentMenu()
  const burger = menu.items.find(i => sandwich(i) && i.extras.length)!, side = menu.items.find(i => /batata/i.test(i.name) && !i.groups.length && i.id !== burger.id)!, pizza = menu.items.find(i => i.groups.length === 1 && i.groups[0].halves) ?? menu.items.find(i => i.groups.some(g => g.halves))!
  await publish({ version: menu.version, product: { name: "Combo simulado", category: "Combos", station: "Packing", availability: "active", minutes: null, base: 37, prices: {}, parts: [], components: [{ productId: burger.id, quantity: 1 }, { productId: side.id, quantity: 1 }] } }, "test")
  menu = await currentMenu(); const combo = menu.items.find(i => i.name === "Combo simulado")!
  const core = burger.parts.find(p => !burger.removable.includes(p.name))!, others = menu.items.filter(i => i.id !== burger.id && [...i.parts, ...i.groups.flatMap(g => g.options.flatMap(o => o.parts)), ...i.extras.flatMap(e => e.parts)].some(p => p.ingredientId === core.ingredientId)).map(i => i.id)
  // Enough for part of the evening, then it runs out.
  let stocked = 260; await db.ingredient.update({ where: { id: core.ingredientId! }, data: { tracked: true, onHand: stocked, unitCost: 2 } })
  const plain = menu.items.filter(i => i.availability === "active" && !i.groups.length && !i.components?.length && !others.includes(i.id) && i.id !== burger.id).slice(0, 12)
  const coupon = await s.offer("promotion", "Cupom", promotion({ kind: "percent", percent: 1_000, of: everyItem }, { trigger: "code" })); await s.run("createCoupons", { offerId: coupon, code: "NOITE10", count: 1, prefix: "", batch: "", maxUses: 60 })
  await s.offer("promotion", "Entrega grátis", promotion({ kind: "delivery", mode: "free", value: 0 }, { rules: when({ kind: "subtotal", min: 12_000 }, { kind: "type", in: ["Delivery"] }) }))
  await s.offer("points", "Pontos", points())
  await manageCourier({ action: "add", name: "Entregador Fictício" }, audit); const courier = await db.courier.findFirstOrThrow(); await manageCourier({ action: "pay", courierId: courier.id, amount: "6,00" }, audit)
  // ---- Customers
  const linked = [] as { who: ReturnType<typeof s.browser>; customerId: number }[]
  for (let i = 0; i < 6; i++) { const customerId = await s.person("Cliente Fiel " + i), { id } = await db.storeAccount.create({ data: { name: "Fiel " + i, customerId } }), who = s.browser(); who.cookie = "primos_loja=" + await accounts.openSession(id, "Test"); linked.push({ who, customerId }) }

  const prices = new Map(menu.items.map(i => [i.id, i.base])), orders: Made[] = [], took = { check: [] as number[], submit: [] as number[], accept: [] as number[], track: [] as number[] }, timed = async <T>(name: keyof typeof took, work: () => Promise<T>) => { const at = performance.now(), result = await work(); took[name].push(performance.now() - at); return result }
  let refused = 0, retries = 0, stale = 0, shortages = 0, restarts = 0, phone = 21_900_000_000
  const half = pizza.groups.find(g => g.halves)!, rest = pizza.groups.filter(g => g !== half)
  /** A line, its price by hand and how many units of the limited ingredient it takes. */
  function item(kind = random()) {
    const quantity = chance(.75) ? 1 : 2, line = (i: MenuItem, unit: number, changes: Record<string, string>, patties = 0) => ({ line: s.line(i, quantity, changes), cents: unit * quantity, patties: patties * quantity })
    if (kind < .35) { const changes: Record<string, string> = {}; let unit = cents(prices.get(burger.id)!); if (chance(.5)) changes["-" + burger.removable[0]] = "remove"; if (chance(.4)) { const extra = pick(burger.extras); if (extra.parts.every(p => p.ingredientId !== core.ingredientId)) { changes["+" + extra.label] = "1"; unit += cents(extra.price) } } return line(burger, unit, changes, core.amount) }
    if (kind < .55) { const [a, b] = [pick(half.options), pick(half.options)], changes: Record<string, string> = { "1ª metade": a.label, "2ª metade": b.label }; let unit = cents(prices.get(pizza.id)!) + cents(a.price) + cents(b.price)
      for (const g of rest) { const many = (g.max ?? 1) > 1, min = g.min ?? 1; if (many) { for (const o of g.options.slice(0, min)) { changes["#" + o.id] = "1"; unit += cents(o.price) } } else if (min) { const o = pick(g.options); changes[g.label] = o.label; unit += cents(o.price) } else if (g.defaultLabel) unit += cents(g.options.find(o => o.label === g.defaultLabel)?.price ?? 0) }
      return line(pizza, unit, changes) }
    if (kind < .7) return line(combo, cents(prices.get(combo.id)!), chance(.5) ? { [`@${burger.id}:-${burger.removable[0]}`]: "remove" } : {}, core.amount)
    const other = pick(plain); return line(other, cents(prices.get(other.id)!), {})
  }
  async function customer() {
    const member = chance(.15) ? pick(linked) : null, who = member?.who ?? s.guest, kind = chance(.55) ? "delivery" as const : "pickup" as const, chosen = Array.from({ length: 1 + Math.floor(random() * 3) }, () => item()), point = kind === "delivery" ? chance(.7) ? near : far : null, codes = chance(.12) ? ["NOITE10"] : [], method = pick(["cash", "pix", "credit"]), book = chance(.12)
    const cart = s.cart({ kind, lines: chosen.map(c => c.line), point, codes, method }), first = await timed("check", () => who.send<Check>("POST", "check", cart)); assert.equal(first.status, 200, first.data.error)
    const free = first.data.slots.filter(x => !x.full), slot = book && free.length ? pick(free.slice(0, 20)).at : null
    const items = chosen.reduce((sum, c) => sum + c.cents, 0), fee = kind === "delivery" ? point === near ? 500 : 1200 : 0
    if (first.data.problems.length) { assert.ok(first.data.problems.every(p => ["item", "store", "benefit"].includes(p.code)), JSON.stringify(first.data.problems)); refused++; return }
    assert.equal(first.data.itemsCents, items, JSON.stringify(cart.lines))
    // Judged here: ten per cent, half a centavo up, while the coupon lasts; and no fee from R$ 120,00.
    const lasted = codes.length > 0 && first.data.offers.some(o => o.code === "NOITE10"), discount = lasted ? Math.floor((items * 1_000 + 5_000) / 10_000) : 0, paidFee = kind === "delivery" && items >= 12_000 ? 0 : fee, expected = items - discount + paidFee
    if (first.data.totalCents !== expected) { const alone = items + (kind === "delivery" ? fee : 0) - discount; assert.ok(first.data.totalCents === alone || first.data.totalCents === items + paidFee, `total ${first.data.totalCents} against ${expected}: ${JSON.stringify(first.data.offers)}`) }
    const agreed = first.data.totalCents
    const input: SubmitInput = { ...cart, slot, id: randomUUID(), token: randomBytes(32).toString("base64url"), name: "Cliente Fictício", phone: String(++phone), place: point && { ...place, point }, notes: "", tenderedCents: method === "cash" && chance(.5) ? Math.ceil(agreed / 5_000) * 5_000 : null, expectedCents: agreed, menuVersion: first.data.menuVersion, link: "" }
    const made: Made = { input, expected: agreed, items, discount, fee: agreed - items + discount, linked: member?.customerId ?? null, state: "submitted", patties: chosen.reduce((n, c) => n + c.patties, 0), coupon: lasted }
    // One in ten never hears the first answer and sends again, sometimes twice at once.
    const tries = chance(.1) ? 3 : 1; if (tries > 1) retries++
    const replies = await Promise.all(Array.from({ length: tries }, () => timed("submit", () => s.post(input, who)))), good = replies.filter(r => r.status < 300)
    if (!good.length) { const [{ data }] = replies; assert.ok(["changed", "refused", "busy"].includes(data.code!), JSON.stringify(data)); if (data.code === "changed") stale++; refused++; return }
    assert.equal(good.length, tries); assert.equal(new Set(good.map(r => r.data.code)).size, 1); assert.ok(good.filter(r => r.status === 201).length === 1)
    orders.push(made)
  }
  async function answer(made: Made) {
    const roll = random(), id = made.input.id
    if (roll < .05) { await ok("POST", "online/reject", { id, reason: pick(["unavailable", "capacity", "closing"]), message: "", note: "" }); made.state = "rejected"; return }
    if (roll < .09) { const reply = await s.guest.send<Track>("POST", "track/cancel", {}, { "x-order-token": made.input.token }); assert.equal(reply.data.state, "canceled"); made.state = "canceled"; return }
    if (roll < .1) { await db.onlineOrder.update({ where: { id }, data: { deadline: new Date(Date.now() - 1) } }); await expireDue(); made.state = "expired"; return }
    // Two people tap Aceitar on the same order.
    const replies = await timed("accept", () => Promise.all(chance(.2) ? [s.accept(id), s.accept(id)] : [s.accept(id)])), good = replies.filter(r => r.status === 200)
    assert.ok(good.length <= 1)
    if (good.length) { made.state = "accepted"; made.orderId = good[0].data.orderId; return }
    assert.match(replies[0].error!, /falta|insuficiente|cupom|Cupom|total|limite/i); shortages++
    await ok("POST", "online/reject", { id, reason: "unavailable", message: "", note: "" }); made.state = "rejected"
  }

  await t.test("the evening", async () => {
    for (let round = 0; orders.length < 500; round++) {
      assert.ok(round < 90, "the evening ends")
      if (round === 12) { // The price of the burger changes while carts are open.
        const m = await currentMenu(), item = m.items.find(i => i.id === burger.id)!, cart = await s.prepare({ lines: [s.line(burger)] })
        await publish({ version: m.version, product: { ...item, base: item.base + 2 } }, "test"); prices.set(burger.id, item.base + 2); assert.equal((await s.post(cart)).data.code, "changed"); stale++
      }
      if (round === 25) { // The last portion, wanted by two people at once.
        const { reserved } = await db.ingredient.findUniqueOrThrow({ where: { id: core.ingredientId! } }); stocked = +reserved + core.amount; await db.ingredient.update({ where: { id: core.ingredientId! }, data: { onHand: stocked } })
        const unit = cents(prices.get(burger.id)!), two = await Promise.all([0, 1].map(() => s.sent({ lines: [s.line(burger)] }))), made = two.map(({ input }): Made => ({ input, expected: unit, items: unit, discount: 0, fee: 0, linked: null, state: "submitted", patties: core.amount, coupon: false })), replies = await Promise.all(two.map(x => s.accept(x.input.id)))
        assert.deepEqual(replies.map(x => x.status).sort(), [200, 409]); orders.push(...made); shortages++
        for (const [i, reply] of replies.entries()) if (reply.status === 200) { made[i].state = "accepted"; made[i].orderId = reply.data.orderId } else { assert.match(reply.error!, /falta|insuficiente/i); await ok("POST", "online/reject", { id: two[i].input.id, reason: "unavailable", message: "", note: "" }); made[i].state = "rejected" }
      }
      // The purchase arrives.
      if (round === 26) { await db.ingredient.update({ where: { id: core.ingredientId! }, data: { onHand: { increment: 900 } } }); await db.serviceState.update({ where: { id: 1 }, data: { stockVersion: { increment: 1 } } }); stocked += 900 }
      if (round === 20) { await ok("POST", "online/pause", { pause: "all", until: null }); assert.ok((await s.check()).problems.length); await ok("POST", "online/pause", { pause: null, until: null }) }
      if (round === 8 || round === 25) { // The listener goes away and comes back; what was sent is still there.
        const port = Number(new URL(s.origin).port), waiting = orders.filter(o => o.state === "submitted").length; closeStoreDoor(); await assert.rejects(s.check()); await openStoreDoor(port); restarts++
        assert.equal(await db.onlineOrder.count({ where: { state: "submitted" } }), waiting)
      }
      await Promise.all(Array.from({ length: 12 }, customer))
      const waiting = orders.filter(o => o.state === "submitted")
      for (let i = 0; i < waiting.length; i += 4) await Promise.all(waiting.slice(i, i + 4).map(answer))
      await Promise.all(orders.slice(-3).map(o => timed("track", () => s.track(o.input.token))))
    }
  })
  const accepted = orders.filter(o => o.state === "accepted")

  await t.test("each request became one order, or none", async () => {
    const rows = await db.onlineOrder.findMany({ include: { order: { include: { lines: true, stationTasks: true, delivery: true } } } })
    assert.equal(rows.length, orders.length); assert.equal(await db.order.count({ where: { source: "Online" } }), accepted.length)
    for (const o of orders) { const row = rows.find(r => r.id === o.input.id)!; assert.equal(row.state, o.state); assert.equal(!!row.orderId, o.state === "accepted")
      if (!row.order) continue
      assert.equal(cents(+row.order.total), o.expected); assert.equal(cents(+(row.order.delivery?.fee ?? 0)), o.fee); assert.equal(row.order.lines.length, o.input.lines.length); assert.equal(new Set(row.order.stationTasks.map(x => x.station)).size, row.order.stationTasks.length); assert.equal(row.order.customerId, o.linked) }
    assert.equal(new Set(rows.flatMap(r => r.order?.number ?? [])).size, accepted.length)
    // Booked places were never sold twice.
    const slots = new Map<string, number>(); for (const o of orders) if (o.input.slot && ["accepted", "submitted"].includes(o.state)) slots.set(o.input.slot, (slots.get(o.input.slot) ?? 0) + 1)
    assert.ok([...slots.values()].every(n => n <= 5)); assert.ok(slots.size > 3)
    const used = await db.benefitUse.count({ where: { offerId: coupon, state: { not: "released" } } }); assert.equal(used, accepted.filter(o => o.coupon).length); assert.ok(used <= 60)
  })
  await t.test("the stock was promised once", async () => {
    const { onHand, reserved } = await db.ingredient.findUniqueOrThrow({ where: { id: core.ingredientId! } })
    assert.equal(+onHand, stocked); assert.equal(Math.round(+reserved * 1000), Math.round(accepted.reduce((n, o) => n + o.patties, 0) * 1000)); assert.ok(+reserved <= stocked); assert.ok(shortages > 0, "it ran out for someone")
  })
  const money = { received: 0, refunded: 0, fees: 0, deliveries: 0, points: new Map<number, number>() }
  await t.test("paid, cooked, delivered and corrected", async () => {
    assert.ok(await releaseBooked(new Date(Date.now() + 4 * 86_400_000)))
    const done = accepted.filter((_, i) => i % 4 === 0)
    for (const [i, o] of done.entries()) {
      const id = o.orderId!, delivery = o.input.kind === "delivery", method = o.input.method!
      if (i % 25 === 24) { assert.equal((await s.correct(id, { action: "cancel" })).status, 200); assert.equal((await s.track(o.input.token)).state, "canceled"); o.state = "canceled"; continue }
      await s.cook(id)
      if (delivery) {
        for (const [n, action] of ["assign", "depart", "deliver"].entries()) await dispatch({ action, orderId: id, version: n, courierId: courier.id, ...(action === "deliver" && method === "cash" ? { tendered: ((o.input.tenderedCents ?? o.expected) / 100).toFixed(2) } : {}) }, audit)
        assert.equal((await s.track(o.input.token)).title, "Pedido entregue"); money.deliveries++
        const { revision } = await db.order.findUniqueOrThrow({ where: { id } }), reply = await s.cash({ action: "settle", courierId: courier.id, orders: [{ orderId: id, revision }] }); assert.equal(reply.status, 200, reply.error)
      } else { await s.settle({ id, total: o.expected / 100 }, method); if (i % 20 === 0) { const last = await db.payment.findFirstOrThrow({ where: { orderId: id, reversedAt: null } }), swap = await s.cash({ action: "replace", paymentId: last.id, method: "debit", completed: false, correctionCount: (await s.shift()).correctionCount, reason: "Forma errada" }); assert.equal(swap.status, 200, swap.error) }
        const { revision } = await db.order.findUniqueOrThrow({ where: { id } }); assert.equal((await call("PATCH", `orders/${id}/status`, boss, { status: "completed", revision })).status, 200) }
      money.received += o.expected
      if (o.linked) money.points.set(o.linked, (money.points.get(o.linked) ?? 0) + Math.floor((o.expected - o.fee) / 100))
      if (i % 15 === 7 && !o.linked && o.expected >= 500) { const reply = await s.correct(id, { action: "refund", amount: "5.00" }); assert.equal(reply.status, 200, reply.error); money.refunded += 500 }
    }
    assert.ok(money.deliveries > 20 && money.refunded > 1_000)
  })
  await t.test("the reports say the same", async () => {
    const online = await db.payment.findMany({ where: { reversedAt: null, order: { source: "Online" } }, include: { refunds: true } })
    assert.equal(online.reduce((n, p) => n + cents(+p.amount), 0), money.received); assert.equal(online.flatMap(p => p.refunds).reduce((n, r) => n + cents(+r.refund), 0), money.refunded)
    assert.equal(new Set(online.map(p => p.orderId)).size, online.length, "one payment each")
    const day = new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10), seen = await ok<{ sales: { orders: number; cents: number }; sent: number; accepted: number; rejected: number; expired: number }>("GET", `online/indicators?from=${day}&to=${day}`)
    assert.equal(seen.sales.cents, money.received - money.refunded); assert.equal(seen.sent, orders.length); assert.equal(seen.accepted, accepted.length); assert.equal(seen.rejected, orders.filter(o => o.state === "rejected").length)
    const { rows } = await ok<{ rows: { key: string; name: string; orders: number; gross: number; refunds: number; delivery: number; couriers: number; commission: number }[] }>("GET", `financial/margins?from=${day}&to=${day}&by=source`), row = rows.find(r => r.key === "Online")!
    assert.ok(row, JSON.stringify(rows.map(r => r.key))); assert.equal(row.orders, seen.sales.orders); assert.equal(row.commission, 0); assert.equal(row.couriers, money.deliveries * 600); assert.equal(row.refunds, money.refunded)
    const { current } = await ok<{ current: { totals: { gross: number; net: number } } }>("GET", `financial/result?from=${day}&to=${day}`); assert.equal(current.totals.net, money.received - money.refunded)
    for (const [id, expected] of money.points) assert.equal((await s.profile(id)).loyalty.points.available, expected, "points of " + id)
    await s.reconcile()
  })
  await t.test("the drawer closes right", async () => {
    const shift = await s.shift(), cash = (await db.payment.findMany({ where: { shiftId: shift.id, method: "cash", reversedAt: null } })).reduce((n, p) => n + cents(+p.amount), 0), back = (await db.orderCorrection.findMany({ where: { shiftId: shift.id, method: "cash" } })).reduce((n, r) => n + cents(+r.refund), 0)
    assert.equal(cents(shift.expected!), 10_000 + cash - back)
  })
  const spread = (list: number[]) => { const sorted = list.toSorted((a, b) => a - b), at = (p: number) => Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]); return `mediana ${at(.5)} ms, 95% ${at(.95)} ms (${list.length})` }
  t.diagnostic(`${orders.length} enviados, ${accepted.length} aceitos, ${orders.filter(o => o.state === "rejected").length} recusados, ${refused} barrados antes, ${retries} reenvios, ${stale} com preço antigo, ${shortages} faltas, ${restarts} quedas`)
  for (const [name, list] of Object.entries(took)) t.diagnostic(name + ": " + spread(list))
  t.diagnostic(`${Math.round((performance.now() - started) / 1000)} s ao todo; recebido R$ ${(money.received / 100).toFixed(2)}`)
})
