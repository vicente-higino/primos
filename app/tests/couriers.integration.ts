import assert from "node:assert/strict"
import test from "node:test"
import { audit, isolated, manager, sale, setup } from "./operations.ts"
import { db } from "../server/db.ts"
import { changeOrder, saveOrder } from "../server/orders.ts"
import { dispatch, manageCourier } from "../server/delivery.ts"
import { accessFrom } from "../src/permissions.ts"
import type { DeliveryInput } from "../src/delivery.ts"

const delivery: DeliveryInput = { phone: "(21) 97777-0002", address: "Rua Fictícia, 20", reference: "",
  fee: "5.00", minutes: 30, collection: "cash", tendered: "" }
const access = accessFrom(manager.permissions)

/** A packed cash delivery, ready for a courier. */
export async function packedDelivery(fields: Partial<DeliveryInput> = {}) {
  const order = await saveOrder({ ...await sale(), orderType: "Delivery" as const, source: "Phone" as const,
    customer: "Cliente Fictício", delivery: { ...delivery, ...fields } }, audit, false, access)
  for (const { station } of order.stationTasks)
    for (const status of ["preparing", "ready"] as const) assert.ok("order" in await changeOrder(order.id, { station, status }, audit))
  return order
}

export async function step(orderId: string, action: string, fields: Record<string, unknown> = {}) {
  const { version } = await db.delivery.findUniqueOrThrow({ where: { orderId } })
  await dispatch({ orderId, version, action, ...fields }, audit)
}

test("couriers can be renamed and archived only without open work", { skip: !isolated }, async () => {
  try {
    await setup()
    await manageCourier({ action: "add", name: "Ana Fictícia" }, audit)
    await manageCourier({ action: "add", name: "Beto Fictício" }, audit)
    const ana = await db.courier.findUniqueOrThrow({ where: { name: "Ana Fictícia" } })
    // The word on the screens changed; the ID that entries point to did not.
    assert.equal((await db.financeCategory.findUniqueOrThrow({ where: { id: "motoboys" } })).name, "Entregadores · diárias e extras")
    await assert.rejects(manageCourier({ action: "add", name: "Beto  Fictício" }, audit), /Já existe/)
    await assert.rejects(manageCourier({ action: "rename", courierId: ana.id, name: "Beto Fictício" }, audit), /Já existe/)
    await manageCourier({ action: "rename", courierId: ana.id, name: "Ana  Renomeada" }, audit)
    assert.equal((await db.courier.findUniqueOrThrow({ where: { id: ana.id } })).name, "Ana Renomeada")
    assert.equal((await db.managementEvent.findFirstOrThrow({ where: { action: "Entregador renomeado" } })).detail, "Ana Fictícia → Ana Renomeada")

    // Delivered but unsettled work keeps the courier on the roster.
    const order = await packedDelivery()
    await step(order.id, "assign", { courierId: ana.id })
    await step(order.id, "depart")
    await step(order.id, "deliver", { tendered: String(order.total + 5) })
    await manageCourier({ action: "availability", courierId: ana.id, active: false }, audit)
    await assert.rejects(manageCourier({ action: "archive", courierId: ana.id, archived: true }, audit), /acerte/)
    await db.order.update({ where: { id: order.id }, data: { status: "completed" } })
    await manageCourier({ action: "archive", courierId: ana.id, archived: true }, audit)
    let row = await db.courier.findUniqueOrThrow({ where: { id: ana.id } })
    assert.ok(row.archivedAt)
    assert.equal(row.active, false)
    await assert.rejects(manageCourier({ action: "availability", courierId: ana.id, active: true }, audit), /Restaure/)
    await manageCourier({ action: "archive", courierId: ana.id, archived: false }, audit)
    row = await db.courier.findUniqueOrThrow({ where: { id: ana.id } })
    assert.equal(row.archivedAt, null)
    assert.equal(row.active, false)
    assert.equal(await db.managementEvent.count({ where: { action: { in: ["Entregador arquivado", "Entregador restaurado"] } } }), 2)
  } finally { await db.$disconnect() }
})

test("settling a courier records every delivered order at once, or none", { skip: !isolated }, async () => {
  try {
    await setup()
    const { recordCash } = await import("../server/cash.ts")
    await manageCourier({ action: "add", name: "Caio Fictício" }, audit)
    const caio = await db.courier.findUniqueOrThrow({ where: { name: "Caio Fictício" } })
    const cash = await packedDelivery({ tendered: "" })
    const pix = await packedDelivery({ collection: "pix" })
    const road = await packedDelivery()
    for (const order of [cash, pix, road]) {
      await step(order.id, "assign", { courierId: caio.id })
      await step(order.id, "depart")
    }
    await step(cash.id, "deliver", { tendered: String(cash.total + 10) })
    await step(pix.id, "deliver")
    const list = (ids: string[]) => ids.map(orderId => ({ orderId, revision: 0 }))

    // One order still on the road: refused, nothing recorded.
    await assert.rejects(recordCash({ action: "settle", shiftId: 1, courierId: caio.id, orders: list([cash.id, road.id]) }, manager, audit.deviceId))
    assert.equal(await db.payment.count({ where: { orderId: { in: [cash.id, pix.id, road.id] } } }), 0)
    // Wrong courier or a repeated order: refused.
    await assert.rejects(recordCash({ action: "settle", shiftId: 1, courierId: caio.id + 1, orders: list([cash.id]) }, manager, audit.deviceId), /mudou/)
    await assert.rejects(recordCash({ action: "settle", shiftId: 1, courierId: caio.id, orders: list([cash.id, cash.id]) }, manager, audit.deviceId), /inválido/)

    await recordCash({ action: "settle", shiftId: 1, courierId: caio.id, orders: list([cash.id, pix.id]) }, manager, audit.deviceId)
    const receipts = await db.payment.findMany({ where: { orderId: { in: [cash.id, pix.id] } }, orderBy: { id: "asc" } })
    assert.deepEqual(receipts.map(r => r.method), ["cash", "pix"])
    assert.equal(receipts[0].tendered.toNumber(), cash.total + 10)
    for (const order of [cash, pix]) assert.equal((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status, "completed")
    await assert.rejects(recordCash({ action: "settle", shiftId: 1, courierId: caio.id, orders: list([cash.id]) }, manager, audit.deviceId), /já pago/)
  } finally { await db.$disconnect() }
})

test("batch assignment and departure change every order or none", { skip: !isolated }, async () => {
  try {
    await setup()
    const { dispatchMany } = await import("../server/delivery.ts")
    await manageCourier({ action: "add", name: "Duda Fictícia" }, audit)
    const duda = await db.courier.findUniqueOrThrow({ where: { name: "Duda Fictícia" } })
    const [a, b] = [await packedDelivery(), await packedDelivery()]
    const versions = async () => Promise.all([a, b].map(async o => ({ orderId: o.id, version: (await db.delivery.findUniqueOrThrow({ where: { orderId: o.id } })).version })))
    const stale = (await versions()).map((o, i) => i ? { ...o, version: o.version + 1 } : o)
    await assert.rejects(dispatchMany({ step: "assign", courierId: duda.id, orders: stale }, audit), /alterada/)
    assert.equal(await db.delivery.count({ where: { courierId: duda.id } }), 0)
    await dispatchMany({ step: "assign", courierId: duda.id, orders: await versions() }, audit)
    // Both orders are paid in cash; the change each one takes is kept for the settlement.
    await assert.rejects(dispatchMany({ step: "depart", orders: (await versions()).map(o => ({ ...o, changeFloat: "1000.01" })) }, audit), /troco/)
    await dispatchMany({ step: "depart", orders: (await versions()).map(o => ({ ...o, changeFloat: o.orderId === a.id ? "7,50" : "" })) }, audit)
    assert.equal((await db.delivery.findUniqueOrThrow({ where: { orderId: a.id } })).changeFloat?.toNumber(), 7.5)
    assert.equal((await db.delivery.findUniqueOrThrow({ where: { orderId: b.id } })).changeFloat, null)
    assert.deepEqual((await db.delivery.findMany({ where: { orderId: { in: [a.id, b.id] } } })).map(d => d.state), ["dispatched", "dispatched"])
    await assert.rejects(dispatchMany({ step: "depart", orders: [] }, audit), /Seleção/)

    // Undone by mistake or not at all: one stale order keeps both on the road.
    const slips = await db.printJob.count({ where: { orderId: { in: [a.id, b.id] }, kind: "delivery" } })
    await assert.rejects(dispatchMany({ step: "undo", orders: (await versions()).map((o, i) => i ? { ...o, version: o.version - 1 } : o) }, audit), /alterada/)
    assert.equal(await db.delivery.count({ where: { courierId: duda.id, state: "dispatched" } }), 2)
    const old = await versions()
    await dispatchMany({ step: "undo", orders: old }, audit)
    for (const { id } of [a, b]) {
      const job = await db.delivery.findUniqueOrThrow({ where: { orderId: id }, include: { events: { orderBy: { id: "asc" } }, order: true } })
      assert.deepEqual([job.state, job.courierId, job.changeFloat, job.order.status], ["assigned", duda.id, null, "ready"])
      assert.deepEqual(job.events.map(e => e.state), ["waiting", "assigned", "dispatched", "assigned"].slice(-job.events.length))
      assert.equal(job.events.at(-1)!.reason, "Saída desfeita")
      assert.equal(job.events.at(-1)!.actor, audit.actor)
    }
    assert.equal(await db.printJob.count({ where: { orderId: { in: [a.id, b.id] }, kind: "delivery" } }), slips)
    // Nothing left to undo, and what the phone recorded for that departure no longer applies.
    await assert.rejects(dispatchMany({ step: "undo", orders: await versions() }, audit), /etapa/)
    await assert.rejects(dispatch({ ...old[0], action: "deliver", tendered: "100" }, audit), /alterada/)
    await dispatchMany({ step: "depart", orders: (await versions()).map(o => ({ ...o, changeFloat: o.orderId === a.id ? "7,50" : "" })) }, audit)
  } finally { await db.$disconnect() }
})

test("a courier is taken off before the order leaves, which goes back to where it was", { skip: !isolated }, async () => {
  try {
    await setup()
    const { dispatchMany } = await import("../server/delivery.ts")
    await manageCourier({ action: "add", name: "Elis Fictícia" }, audit)
    const elis = await db.courier.findUniqueOrThrow({ where: { name: "Elis Fictícia" } })
    const { id } = await packedDelivery()
    const now = () => db.delivery.findUniqueOrThrow({ where: { orderId: id }, include: { events: { orderBy: { id: "asc" } } } })
    const off = async (version?: number) => dispatchMany({ step: "unassign", orders: [{ orderId: id, version: version ?? (await now()).version }] }, audit)
    await assert.rejects(off(), /etapa/, "nobody to take off")
    await step(id, "assign", { courierId: elis.id })
    await assert.rejects(off((await now()).version - 1), /alterada/)
    await off()
    const free = await now()
    assert.deepEqual([free.state, free.courierId, free.events.at(-1)!.reason], ["waiting", null, "Entregador retirado"])
    // Nothing holds the courier any more.
    await manageCourier({ action: "availability", courierId: elis.id, active: false }, audit)
    await manageCourier({ action: "availability", courierId: elis.id, active: true }, audit)

    await step(id, "assign", { courierId: elis.id })
    await step(id, "depart")
    await assert.rejects(off(), /etapa/, "already on the road")
    await step(id, "fail", { reason: "Cliente ausente" })
    await step(id, "return", { reason: "Devolvido à loja" })
    await step(id, "assign", { courierId: elis.id })
    await off()
    const back = await now()
    assert.deepEqual([back.state, back.courierId], ["returned", elis.id], "still a returned order")
    await step(id, "assign", { courierId: elis.id })
  } finally { await db.$disconnect() }
})

test("courier pay is copied at delivery and the change float is kept for cash orders only", { skip: !isolated }, async () => {
  try {
    await setup()
    await manageCourier({ action: "add", name: "Eva Fictícia" }, audit)
    const eva = await db.courier.findUniqueOrThrow({ where: { name: "Eva Fictícia" } })
    await assert.rejects(manageCourier({ action: "pay", courierId: eva.id, amount: "1000.01" }, audit), /1\.000/)
    await manageCourier({ action: "pay", courierId: eva.id, amount: "6.50" }, audit)
    const cash = await packedDelivery()
    const pix = await packedDelivery({ collection: "pix" })
    for (const order of [cash, pix]) await step(order.id, "assign", { courierId: eva.id })
    await assert.rejects(step(pix.id, "depart", { changeFloat: "10.00" }), /troco/)
    await step(cash.id, "depart", { changeFloat: "10.00" })
    await manageCourier({ action: "pay", courierId: eva.id, amount: "8.00" }, audit)
    await step(cash.id, "deliver", { tendered: String(cash.total) })
    const row = await db.delivery.findUniqueOrThrow({ where: { orderId: cash.id } })
    assert.equal(row.changeFloat?.toNumber(), 10)
    assert.equal(row.courierPay?.toNumber(), 8)
    // Gestão's report owes each courier what their deliveries recorded.
    const { financeReport } = await import("../server/finance.ts")
    const { financialDate } = await import("../src/finance.ts")
    const today = financialDate(Date.now())
    const { couriers } = await financeReport(today, today)
    assert.deepEqual(couriers.find(c => c.id === eva.id), { id: eva.id, name: "Eva Fictícia", deliveries: 1, pay: 800, unrated: 0 })
    await manageCourier({ action: "pay", courierId: eva.id, amount: "" }, audit)
    assert.equal((await db.courier.findUniqueOrThrow({ where: { id: eva.id } })).payPerDelivery, null)
    assert.equal(await db.managementEvent.count({ where: { action: "Pagamento por entrega" } }), 3)
  } finally { await db.$disconnect() }
})

test("a courier's own screen acts only on their deliveries and sees no other customers", { skip: !isolated }, async () => {
  try {
    await setup()
    const { courierView } = await import("../server/http/queue.ts")
    const { listOrders } = await import("../server/orders.ts")
    await manageCourier({ action: "add", name: "Fábio Fictício" }, audit)
    await manageCourier({ action: "add", name: "Gil Fictício" }, audit)
    const [fabio, gil] = await Promise.all(["Fábio Fictício", "Gil Fictício"].map(name => db.courier.findUniqueOrThrow({ where: { name } })))
    await assert.rejects(manageCourier({ action: "login", courierId: fabio.id, login: "ninguem" }, audit), /não encontrado/)
    await manageCourier({ action: "login", courierId: fabio.id, login: audit.actor }, audit)
    const mine = await packedDelivery()
    const other = await packedDelivery()
    await step(mine.id, "assign", { courierId: fabio.id })
    await step(other.id, "assign", { courierId: gil.id })
    const version = async (orderId: string) => (await db.delivery.findUniqueOrThrow({ where: { orderId } })).version
    // Departure stays with the dispatcher; another courier's order is refused.
    for (const action of ["depart", "undo"]) await assert.rejects(dispatch({ orderId: mine.id, version: await version(mine.id), action }, audit, audit.actor), /não permitida/)
    await step(mine.id, "depart")
    await step(other.id, "depart")
    await assert.rejects(dispatch({ orderId: other.id, version: await version(other.id), action: "deliver", tendered: "999" }, audit, audit.actor), /outro entregador/)
    await dispatch({ orderId: mine.id, version: await version(mine.id), action: "fail", reason: "Portão fechado" }, audit, audit.actor)
    assert.equal((await db.delivery.findUniqueOrThrow({ where: { orderId: mine.id } })).state, "failed")
    const view = courierView((await listOrders(false)).find(o => o.id === mine.id)!)
    assert.deepEqual([view.lines, view.stationTasks, view.delivery?.events, view.receipt, view.contactPhone], [[], [], [], undefined, undefined])
  } finally { await db.$disconnect() }
})

test("a courier account and its place on the roster are created together", { skip: !isolated }, async () => {
  try {
    await setup()
    const { manage, managerData, roleByName } = await import("../server/manager.ts")
    const { freeCourierLogins } = await import("../server/delivery.ts")
    await manage({ action: "createRole", name: "Entregador", permissions: ["delivery.own"] }, "terminal")
    const roleId = await roleByName("Entregador"), cook = await roleByName("Cozinha")
    const add = (login: string, courier?: unknown, role = roleId) => manage({ action: "add", login, roleId: role, courier }, "terminal")
    const linked = async (login: string) => (await db.courier.findUnique({ where: { login } }))?.name

    await add("hugo", { name: "  Hugo   Fictício " })
    assert.equal(await linked("hugo"), "Hugo Fictício")
    assert.equal(await db.managementEvent.count({ where: { action: "Entregador cadastrado", target: "Hugo Fictício", detail: "hugo" } }), 1)

    // Someone already on the roster keeps the same record.
    await manageCourier({ action: "add", name: "Iara Fictícia" }, audit)
    const iara = await db.courier.findUniqueOrThrow({ where: { name: "Iara Fictícia" } })
    await assert.rejects(add("iara", { name: "iara fictícia" }), /já está cadastrado/)
    assert.equal(await db.staff.count({ where: { login: "iara" } }), 0, "a refused courier must not leave an account behind")
    const operator = { login: audit.actor, deviceId: audit.deviceId, hash: "" }
    assert.deepEqual((await managerData(operator, access)).couriers, [{ id: iara.id, name: "Iara Fictícia" }])
    await add("iara", { id: iara.id })
    assert.equal(await linked("iara"), "Iara Fictícia")
    const data = await managerData(operator, access)
    assert.deepEqual(data.couriers, [])
    assert.equal(data.accounts?.find(a => a.login === "iara")?.courier, "Iara Fictícia")

    await assert.rejects(add("joana", { id: iara.id }), /indisponível/)
    await assert.rejects(add("joana", { name: "Hugo Fictício" }), /outro login/)
    await assert.rejects(add("joana", { name: " " }), /nome do entregador/)
    await assert.rejects(add("joana", { name: "Joana Fictícia" }, cook), /não usa a tela/)
    await manageCourier({ action: "add", name: "Kátia Fictícia" }, audit)
    const katia = await db.courier.findUniqueOrThrow({ where: { name: "Kátia Fictícia" } })
    await manageCourier({ action: "archive", courierId: katia.id, archived: true }, audit)
    await assert.rejects(add("joana", { id: katia.id }), /indisponível/)
    await assert.rejects(add("joana", { name: "Kátia Fictícia" }), /arquivado/)
    assert.equal(await db.staff.count({ where: { login: "joana" } }), 0)

    // An existing account moved to the courier role; a refusal keeps its old role.
    await add("joana", undefined, cook)
    await assert.rejects(manage({ action: "role", login: "joana", roleId, courier: { id: iara.id } }, "terminal"), /indisponível/)
    assert.equal((await db.staff.findUniqueOrThrow({ where: { login: "joana" } })).roleId, cook)
    await manage({ action: "role", login: "joana", roleId, courier: { name: "Joana Fictícia" } }, "terminal")
    assert.equal(await linked("joana"), "Joana Fictícia")

    // The CLI and older screens send no courier. Entregadores then offers the login.
    await add("lia")
    await add("davi", undefined, cook)
    assert.deepEqual(await freeCourierLogins(), ["lia"])
    await assert.rejects(manageCourier({ action: "login", courierId: iara.id, login: "hugo" }, audit), /já está ligado/)
    await manage({ action: "disable", login: "lia" }, "terminal")
    assert.deepEqual(await freeCourierLogins(), [])
  } finally { await db.$disconnect() }
})
