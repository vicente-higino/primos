// One printer at the counter, one for deliveries and one in the kitchen, with virtual printers only.
import assert from "node:assert/strict"
import test from "node:test"
import { db } from "../server/db.ts"
import { correctOrder, saveOrder } from "../server/orders.ts"
import { kitchenTickets } from "../server/printing/tickets.ts"
import { processOne } from "../server/printing/worker.ts"
import { unprintedStations } from "../server/stations.ts"
import { routeWarnings, type PrinterConfig } from "../src/printing.ts"
import { defaultStations } from "../src/stations.ts"
import type { OrderLine, RestaurantOrder } from "../src/domain.ts"
import type { Outcome } from "../server/printing/adapters.ts"
import { audit, isolated, sale } from "./operations.ts"
import { restaurant } from "./payment-tools.ts"

const sent = async (): Promise<Outcome> => ({ status: "sent", note: "" }), failed = async (): Promise<Outcome> => ({ status: "failed", note: "Teste" })
const route = { phone: "11999990000", address: "Rua das Flores, 10", reference: "Portão azul", fee: "5,00", minutes: 20, collection: "cash", tendered: "200,00" }

test("the counter, the couriers and the kitchen each get their own slips", { skip: !isolated, timeout: 60_000 }, async t => {
  const { boss, call } = await restaurant()
  t.after(() => db.$disconnect())
  const add = (name: string) => db.printer.create({ data: { name, target: "tcp:192.168.0.50", stations: [], triggers: [] } })
  const counter = await add("Caixa"), delivery = await add("Entrega"), kitchen = await add("Cozinha")
  const pick = (p: { id: number; version: number }) => ({ id: p.id, version: p.version })
  const names = new Map([[1, "Compartilhada"], [counter.id, "Caixa"], [delivery.id, "Entrega"], [kitchen.id, "Cozinha"]])
  const jobs = (orderId: string) => db.printJob.findMany({ where: { orderId }, orderBy: { id: "asc" } })
  const where = async (orderId: string) => (await jobs(orderId)).filter(j => j.printerId !== 1).map(j => j.kind + " " + names.get(j.printerId)).sort()
  const edit = async (id: string, action: "edit" | "cancel", body?: Awaited<ReturnType<typeof sale>>, more = {}) => { const row = await db.order.findUniqueOrThrow({ where: { id }, include: { delivery: true } })
    return correctOrder({ orderId: id, action, revision: row.revision, paymentId: null, status: row.status, deliveryVersion: row.delivery?.version ?? null, reason: "Teste", ...more }, audit, true, body && { ...body, id }) }

  await t.test("the ready-made arrangement needs three different printers as they are now", async () => {
    const arrange = (body: object) => call("POST", "printers", boss, { action: "arrange", ...body })
    assert.equal((await arrange({ counter: pick(counter), delivery: pick(counter), kitchen: pick(kitchen) })).status, 400)
    assert.equal((await arrange({ counter: pick(counter), delivery: pick(delivery), kitchen: { id: kitchen.id, version: 9 } })).status, 409)
    assert.deepEqual((await db.printer.findUniqueOrThrow({ where: { id: counter.id } })).triggers, [], "nothing is kept of a refusal")
    assert.equal((await arrange({ counter: pick(counter), delivery: pick(delivery), kitchen: pick(kitchen) })).status, 200)
    const saved = await db.printer.findUniqueOrThrow({ where: { id: kitchen.id } })
    assert.ok(saved.joined && saved.stations.includes("Grill") && !saved.stations.includes("Packing"))
    assert.equal(saved.target, kitchen.target)
    assert.deepEqual(await unprintedStations(), [], "Pedido has everything to pack")
  })

  await t.test("each order type reaches its place, once", async () => {
    const table = await saveOrder({ ...await sale(), customer: "Mesa 4" }, audit, false)
    assert.deepEqual(await where(table.id), ["kitchen Cozinha", "order Caixa"])
    const whole = (await jobs(table.id)).find(j => j.kind === "order")!
    assert.match(whole.content, /Mesa 4/); assert.match(whole.content, /A receber/)
    const base = await sale(), home = await saveOrder({ ...base, orderType: "Delivery", customer: "Ana", delivery: route }, audit, false)
    assert.deepEqual(await where(home.id), ["kitchen Cozinha", "order Entrega"])
    const slip = (await jobs(home.id)).find(j => j.kind === "order")!
    for (const text of ["Ana", route.phone, route.address, route.reference, "Cobrar na entrega", "Troco"]) assert.ok(slip.content.includes(text), text)
    assert.ok(!(await jobs(home.id)).find(j => j.kind === "kitchen")!.content.includes("Ana"), "the kitchen reads no customer")

    await edit(table.id, "edit", { ...await sale(3), customer: "Mesa 4" })
    const after = await jobs(table.id)
    assert.equal(after.find(j => j.id === whole.id)!.status, "obsolete")
    assert.match(after.filter(j => j.kind === "order").at(-1)!.content, /SUBSTITUI O PEDIDO ANTERIOR/)
    assert.equal(after.filter(j => j.kind === "addition").length, 1)
    await edit(table.id, "cancel")
    const ended = await jobs(table.id)
    assert.ok(ended.filter(j => j.status === "pending" && j.printerId !== 1).every(j => j.content.includes("CANCELADO")))
    assert.deepEqual(ended.filter(j => j.status === "pending" && j.printerId !== 1).map(j => names.get(j.printerId)).sort(), ["Caixa", "Cozinha"])
  })

  await t.test("money received before the order says so", async () => {
    const real = await saveOrder(await sale(), audit, false)
    await db.printJob.deleteMany({ where: { orderId: real.id } })
    await db.$transaction(tx => kitchenTickets(tx, { ...real, paid: true }))
    const slip = (await jobs(real.id)).find(j => j.kind === "order")!
    assert.match(slip.content, /PAGO/); assert.doesNotMatch(slip.content, /A receber/)
  })

  await t.test("one kitchen slip has every station, and a correction rewrites all of it", async () => {
    const real = await saveOrder(await sale(), audit, false)
    const line = (id: string, name: string, station: string, quantity = 1): OrderLine => ({ id, name, quantity, stations: [station, "Packing"], parts: [{ station, name, amount: 1, unit: "un" }] })
    const order = (revision: number, lines: OrderLine[]): RestaurantOrder => ({ ...real, revision, lines, stationTasks: [...new Set(lines.flatMap(l => l.stations))].map(station => ({ station, status: "pending" as const })) })
    const write = async (now: RestaurantOrder, before?: RestaurantOrder) => { await db.$transaction(tx => kitchenTickets(tx, now, before)); return (await jobs(real.id)).filter(j => j.printerId === kitchen.id) }
    await db.printJob.deleteMany({ where: { orderId: real.id } })
    const first = order(1, [line("a", "X-salada", "Grill", 2), line("b", "Batata", "Fryer")])
    const [slip, ...others] = await write(first)
    assert.equal(others.length, 0)
    assert.match(slip.content, /CHAPA[\s\S]*2x X-salada[\s\S]*FRITURA[\s\S]*1x Batata/)
    assert.equal(slip.label, `Comanda · Chapa + Fritura · #${real.number}`)
    // Only Chapa changes, and the paper it replaces had Fritura too.
    const second = order(2, [line("a", "X-salada", "Grill"), line("b", "Batata", "Fryer")])
    const fixed = (await write(second, first)).at(-1)!
    assert.equal(fixed.kind, "correction")
    assert.match(fixed.content, /1x X-salada[\s\S]*1x Batata/)
    assert.equal((await db.printJob.findUniqueOrThrow({ where: { id: slip.id } })).status, "obsolete")
    // Fritura leaves the order. Later corrections still replace the slip that had it.
    const third = order(3, [line("a", "X-salada", "Grill")])
    await write(third, second)
    const last = await write(order(4, [line("c", "X-bacon", "Grill")]), third)
    assert.deepEqual(last.filter(j => j.status === "pending").map(j => j.revision), [4])
    // Another joined printer shares Chapa, which did not change, so its slip still has to come out.
    const grill = await db.printer.create({ data: { name: "Só chapa", target: "tcp:192.168.0.52", stations: ["Grill"], joined: true, triggers: ["kitchen", "addition", "correction", "cancel"] } })
    await db.printJob.deleteMany({ where: { orderId: real.id } })
    await write(first)
    await write(order(2, [line("a", "X-salada", "Grill", 2)]), first)
    assert.deepEqual((await jobs(real.id)).filter(j => j.printerId === grill.id).map(j => [j.kind, j.status]), [["kitchen", "pending"]])
    await db.printer.update({ where: { id: grill.id }, data: { enabled: false } })
    const more = (await write(order(5, [line("c", "X-bacon", "Grill"), line("d", "Batata", "Fryer")]), order(4, [line("c", "X-bacon", "Grill")]))).at(-1)!
    assert.equal(more.kind, "addition")
    assert.ok(more.content.includes("Batata") && !more.content.includes("X-bacon"))
  })

  await t.test("the same correction on two printers is tried again on both", async () => {
    await db.printJob.deleteMany()
    await db.printer.updateMany({ where: { id: { in: [counter.id, delivery.id, 1] } }, data: { enabled: false } })
    const twin = await db.printer.create({ data: { name: "Cozinha 2", target: "tcp:192.168.0.51", stations: ["Grill"], triggers: ["kitchen", "correction"] } })
    await db.printer.update({ where: { id: kitchen.id }, data: { joined: false } })
    const order = await saveOrder(await sale(3), audit, false)
    while (await processOne(sent)) { /* drain */ }
    await edit(order.id, "edit", await sale(1))
    while (await processOne(failed)) { /* first try of each */ }
    const waiting = (await jobs(order.id)).filter(j => j.kind === "correction")
    assert.deepEqual(waiting.map(j => [j.printerId, j.status]).sort(), [[kitchen.id, "retry"], [twin.id, "retry"]].sort())
  })
})

test("a printer limited to some orders warns about the ones left out", () => {
  const printer = { enabled: true, triggers: ["order"], orderTypes: ["Dine in", "Pickup"], stations: [] } as unknown as PrinterConfig
  assert.equal(routeWarnings([printer], defaultStations).length, 1)
  assert.match(routeWarnings([printer], defaultStations)[0], /Pedido · .*Entrega/)
  assert.deepEqual(routeWarnings([printer, { ...printer, orderTypes: ["Delivery"] }], defaultStations), [])
  assert.deepEqual(routeWarnings([{ ...printer, triggers: ["receipt"] }], defaultStations), [], "nobody asked for Pedido slips")
  assert.match(routeWarnings([{ ...printer, triggers: ["kitchen"], stations: ["Grill"] }], defaultStations)[0], /Comanda de Chapa/)
})
