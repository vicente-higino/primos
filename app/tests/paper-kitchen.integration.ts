import assert from "node:assert/strict"
import test from "node:test"
import { db } from "../server/db.ts"
import { dispatchMany, manageCourier } from "../server/delivery.ts"
import { createApp } from "../server/http/app.ts"
import { kitchenLoad } from "../server/load.ts"
import { currentMenu } from "../server/menu.ts"
import { roleByName } from "../server/manager.ts"
import { changeOrder, correctOrder, saveOrder } from "../server/orders.ts"
import { recordCash } from "../server/cash.ts"
import { stationTimes, timesReport } from "../server/times.ts"
import type { StationsView } from "../src/stations.ts"
import type { FailedSlip } from "../src/printing.ts"
import type { TimesFilter } from "../src/times.ts"
import { audit, enroll, filled, isolated, manager, plain as simple, sale, setup } from "./operations.ts"

test("a kitchen on paper finishes orders with one Pronto or none", { skip: !isolated }, async () => {
  const app = createApp({ demo: true, tls: true, checkDatabase: async () => {} })
  type Headers = Record<string, string>
  const call = async (method: string, path: string, headers: Headers, body?: unknown) => {
    const response = await app.request("/api/" + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
    return { status: response.status, data: await response.json() }
  }
  try {
    const secret = await setup()
    const login = async (name: string, password: string, device: Headers) => {
      const reply = await call("POST", "session", device, { login: name, secret: password })
      assert.equal(reply.status, 200)
      return { ...device, "x-staff-session": reply.data.token as string }
    }
    const boss = await login(manager.login, secret, await enroll())
    const pay = (orderId: string) => recordCash({ action: "pay", shiftId: 1, method: "pix", orderId }, manager, audit.deviceId)
    const read = (id: string) => db.order.findUniqueOrThrow({ where: { id }, include: { stationTasks: { where: { active: true }, include: { events: true } }, events: { orderBy: { id: "asc" } } } })
    const slips = async (orderId: string, kind: string) => db.printJob.findMany({ where: { orderId, kind }, orderBy: { id: "asc" } })
    // Two stations, so Embalagem has work too.
    const menu = await currentMenu(), plain = menu.items.filter(i => simple(i) && !i.components?.length && i.availability === "active")
    const grill = plain.find(i => i.station === "Grill")!, drink = plain.find(i => i.station === "Drinks")!
    const order = async (fields: object = {}) => ({ ...await sale(), total: grill.base + drink.base,
      lines: [grill, drink].map(i => ({ id: crypto.randomUUID(), productId: i.id, name: i.name, quantity: 1, stations: [i.station], changes: filled(i) })), ...fields })
    const delivery = (fee = "5.00") => order({ orderType: "Delivery", source: "Phone", customer: "Cliente Fictício",
      delivery: { phone: "(21) 97777-0002", address: "Rua Fictícia, 20", reference: "", fee, minutes: 30, collection: "pix", tendered: "" } })

    // With screens nothing changes: no shortcut, and the packing slip waits for the last station.
    const before = await saveOrder(await order(), audit, false)
    assert.ok(before.stationTasks.length >= 2)
    await pay(before.id)
    for (const status of ["ready", "completed"] as const) assert.ok("error" in await changeOrder(before.id, { status }, audit))
    assert.equal((await slips(before.id, "packing")).length, 0)

    // Only who manages stations may change it, and it is recorded once.
    const cashier = await call("POST", "manager", boss, { action: "add", login: "caixa", roleId: await roleByName("Caixa") })
    const desk = await login("caixa", cashier.data.secret, await enroll())
    assert.equal((await call("POST", "stations", desk, { action: "paper", paper: true })).status, 403)
    for (let i = 0; i < 2; i++) assert.equal((await call("POST", "stations", boss, { action: "paper", paper: true })).status, 200)
    const view = (await call("GET", "stations", boss)).data as StationsView
    assert.equal(view.paper, true)
    assert.ok(view.unprinted.includes("Chapa"), "a virtual printer puts nothing on paper")
    assert.equal(await db.managementEvent.count({ where: { action: "Acompanhamento da cozinha" } }), 1)
    assert.equal((await call("GET", "queue", desk)).data.paper, true)

    // An order from before the change gets its packing slip with Pronto.
    assert.ok("order" in await changeOrder(before.id, { status: "ready" }, audit))
    assert.equal((await slips(before.id, "packing")).length, 1)

    // Pronto: every station, the stock and the packing slip, which came out with the others.
    const item = await db.ingredient.create({ data: { name: "Gelo fictício", key: "un:gelo ficticio", unit: "un", tracked: true, onHand: 10, reserved: 2, minimum: 0, unitCost: 0 } })
    const one = await saveOrder(await order(), audit, false)
    assert.equal((await slips(one.id, "packing")).length, 1)
    await db.stockReservation.create({ data: { orderId: one.id, ingredientId: item.id, quantity: 2 } })
    const marked = await call("PATCH", `orders/${one.id}/status`, desk, { status: "ready", revision: 0 })
    assert.equal(marked.status, 200, JSON.stringify(marked.data))
    let saved = await read(one.id)
    assert.equal(saved.status, "ready")
    assert.ok(saved.stationTasks.every(t => t.status === "ready"))
    assert.equal((await db.ingredient.findUniqueOrThrow({ where: { id: item.id } })).onHand.toNumber(), 8)
    assert.equal((await slips(one.id, "packing")).length, 1)
    assert.ok("error" in await changeOrder(one.id, { status: "ready" }, audit), "a second tap changes nothing")
    assert.ok("error" in await changeOrder(one.id, { status: "completed" }, audit), "payment is still required")
    await pay(one.id)
    assert.ok("order" in await changeOrder(one.id, { status: "completed" }, audit))

    // Straight to the end, with the ingredients used once.
    const two = await saveOrder(await order({ orderType: "Dine in" }), audit, false)
    await db.ingredient.update({ where: { id: item.id }, data: { reserved: 2 } })
    await db.stockReservation.create({ data: { orderId: two.id, ingredientId: item.id, quantity: 2 } })
    assert.ok("error" in await changeOrder(two.id, { status: "completed" }, audit))
    assert.equal((await read(two.id)).status, "new", "a refusal leaves nothing half done")
    await pay(two.id)
    const both = await Promise.all([1, 2].map(() => changeOrder(two.id, { status: "completed" }, audit)))
    assert.equal(both.filter(r => "order" in r).length, 1)
    saved = await read(two.id)
    assert.deepEqual(saved.events.map(e => [e.fromStatus, e.toStatus]), [[null, "new"], [null, "ready"], ["ready", "completed"]])
    assert.equal((await db.ingredient.findUniqueOrThrow({ where: { id: item.id } })).onHand.toNumber(), 6)

    // Held orders wait, on either path.
    const held = await saveOrder(await order(), audit, false)
    await pay(held.id)
    await db.order.update({ where: { id: held.id }, data: { heldUntil: new Date(Date.now() + 3_600_000) } })
    for (const status of ["ready", "completed"] as const) assert.match(JSON.stringify(await changeOrder(held.id, { status }, audit)), /agendado/)

    // Deliveries leave without Pronto; one held order stops the whole departure.
    await manageCourier({ action: "add", name: "Rui" }, audit)
    const { id: courierId } = await db.courier.findFirstOrThrow({ where: { name: "Rui" } })
    const trips = [await saveOrder(await delivery() as never, audit, false), await saveOrder(await delivery() as never, audit, false)]
    const jobs = async () => Promise.all(trips.map(async ({ id }) => ({ orderId: id, version: (await db.delivery.findUniqueOrThrow({ where: { orderId: id } })).version })))
    await dispatchMany({ step: "assign", courierId, orders: await jobs() }, audit)
    await db.order.update({ where: { id: trips[1].id }, data: { heldUntil: new Date(Date.now() + 3_600_000) } })
    await assert.rejects(dispatchMany({ step: "depart", orders: await jobs() }, audit), /agendado/)
    assert.equal((await read(trips[0].id)).status, "new")
    await db.order.update({ where: { id: trips[1].id }, data: { heldUntil: null } })
    await dispatchMany({ step: "depart", orders: await jobs() }, audit)
    for (const { id } of trips) assert.equal((await read(id)).status, "ready")
    assert.equal(await db.delivery.count({ where: { state: "dispatched" } }), 2)

    // The Delivery screen marks deliveries only, and nothing but Pronto.
    const screen = await login("caixa", cashier.data.secret, await enroll({ terminal: "Delivery" }))
    const door = await saveOrder(await delivery() as never, audit, false), counter = await saveOrder(await order(), audit, false)
    const patch = (id: string, status: string) => call("PATCH", `orders/${id}/status`, screen, { status, revision: 0 })
    assert.equal((await patch(counter.id, "ready")).status, 403)
    assert.equal((await patch(door.id, "completed")).status, 403)
    assert.equal((await patch(door.id, "ready")).status, 200)

    // A revised or canceled order tells whoever packs.
    const line = counter.lines[0]
    const corrected = { requestId: crypto.randomUUID(), orderId: counter.id, revision: 0, status: "new", deliveryVersion: null, paymentId: null, reason: "Teste" }
    await correctOrder({ ...corrected, action: "edit", total: grill.base * 2 + drink.base } as never, { ...audit }, true,
      { ...await order({ total: grill.base * 2 + drink.base }), menuVersion: menu.version, lines: [{ ...line, quantity: 2 }, counter.lines[1]] } as never)
    const [old, revised] = await slips(counter.id, "packing")
    assert.equal(old.status, "obsolete")
    assert.match(revised.content, /SUBSTITUI A CONFERÊNCIA ANTERIOR/)
    await correctOrder({ ...corrected, requestId: crypto.randomUUID(), action: "cancel", revision: 1 } as never, { ...audit }, true)
    assert.ok((await slips(counter.id, "cancel")).some(j => j.station === "Packing"))

    // Only whoever packs reads the table, or a pickup's name, and a new table brings a new slip.
    const table = await saveOrder(await order({ orderType: "Dine in", customer: "Mesa 4" }), audit, false)
    assert.match((await slips(table.id, "packing"))[0].content, /^\u0002CONFERÊNCIA · EMBALAGEM\n\u0001#\d+\n\u0002Agora\n\u0001Mesa 4\n/)
    assert.ok((await slips(table.id, "kitchen")).every(j => j.station === "Packing" || !j.content.includes("Mesa 4")))
    await correctOrder({ requestId: crypto.randomUUID(), orderId: table.id, revision: 0, status: "new", deliveryVersion: null, paymentId: null, reason: "Mudou de mesa",
      action: "edit", total: table.total, details: { customer: "Mesa 7", phone: "", method: null } } as never, { ...audit }, true)
    const [oldTable, newTable] = await slips(table.id, "packing")
    assert.equal(oldTable.status, "obsolete")
    assert.match(newTable.content, /\u0001Mesa 7\n[^]*SUBSTITUI A CONFERÊNCIA ANTERIOR/)
    assert.ok((await slips(counter.id, "packing")).every(j => /\u0002Levar\n\u0001Teste\n/.test(j.content)))
    for (const { id } of [counter, trips[0]]) assert.ok((await slips(id, "kitchen")).every(j => j.station === "Packing" || !/Teste|Cliente Fictício/.test(j.content)))
    assert.ok((await slips(trips[0].id, "packing")).every(j => !j.content.includes("Cliente Fictício")), "the courier's slip has it")

    // Slips that did not come out: seen by who takes orders, printed again once, and copies marked.
    const lost = await saveOrder(await order(), audit, false)
    const [first, second] = await slips(lost.id, "kitchen")
    await db.printJob.update({ where: { id: first.id }, data: { status: "failed", attempts: 3 } })
    await db.printJob.update({ where: { id: second.id }, data: { status: "uncertain" } })
    const alerts = async () => (await call("GET", "queue", desk)).data.slips as FailedSlip[]
    assert.deepEqual((await alerts()).map(s => [s.id, s.uncertain]), [[first.id, false], [second.id, true]])
    assert.equal((await call("POST", "slips", desk, { id: first.id, action: "again" })).status, 200)
    assert.deepEqual(await db.printJob.findUnique({ where: { id: first.id }, select: { status: true, attempts: true } }), { status: "pending", attempts: 0 })
    assert.equal((await call("POST", "slips", desk, { id: second.id, action: "again" })).status, 200)
    assert.equal((await call("POST", "slips", desk, { id: second.id, action: "again" })).status, 409)
    assert.equal((await db.printJob.findMany({ where: { orderId: lost.id, content: { startsWith: "2ª VIA" } } })).length, 1)
    assert.deepEqual(await alerts(), [])
    const receipt = await db.printJob.create({ data: { event: "teste", kind: "closing", label: "Fechamento", content: "", printerId: 1, target: "virtual", status: "failed" } })
    assert.equal((await call("POST", "slips", desk, { id: receipt.id, action: "again" })).status, 409)

    // Tempos measures only what somebody marked, and open orders do not lengthen new deadlines.
    const filter: TimesFilter = { days: 7, part: "all", week: "all" }
    assert.deepEqual(await stationTimes(filter), [])
    // before, one and door were marked by hand.
    assert.equal((await timesReport(filter)).orders?.count, 3)
    assert.deepEqual(await kitchenLoad(), {})

    // Back to screens: the stations are needed again.
    assert.equal((await call("POST", "stations", boss, { action: "paper", paper: false })).status, 200)
    assert.ok("error" in await changeOrder(lost.id, { status: "ready" }, audit))
    // With screens whoever takes orders is told just the same.
    const shown = await saveOrder(await order(), audit, false), [gone, doubt] = await slips(shown.id, "kitchen")
    await db.printJob.update({ where: { id: gone.id }, data: { status: "failed", attempts: 3 } })
    await db.printJob.update({ where: { id: doubt.id }, data: { status: "uncertain" } })
    assert.deepEqual((await alerts()).map(s => [s.id, s.uncertain]), [[gone.id, false], [doubt.id, true]])
    assert.equal((await call("GET", "queue", await enroll({ station: "Grill" }))).data.slips, undefined, "kitchen screens keep their own work only")
    assert.equal((await call("POST", "slips", desk, { id: gone.id, action: "again" })).status, 200)
    assert.equal((await call("POST", "slips", desk, { id: doubt.id, action: "printed" })).status, 200)
    assert.deepEqual(await alerts(), [])
  } finally { await db.$disconnect() }
})
