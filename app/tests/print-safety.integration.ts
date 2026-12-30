// Slips when something goes wrong between the order and the paper, with virtual printers and print computers only.
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { db } from "../server/db.ts"
import { correctOrder, saveOrder } from "../server/orders.ts"
import { nextJob, takeJob, waits } from "../server/printing/agents.ts"
import type { Outcome } from "../server/printing/adapters.ts"
import { failedSlips, settleSlip } from "../server/printing/slips.ts"
import { processOne, recoverJobs } from "../server/printing/worker.ts"
import { audit, isolated, sale } from "./operations.ts"
import { restaurant } from "./payment-tools.ts"

const sent = async (): Promise<Outcome> => ({ status: "sent", note: "" }), failed = async (): Promise<Outcome> => ({ status: "failed", note: "Teste" }), unknown = async (): Promise<Outcome> => ({ status: "uncertain", note: "Teste" })

test("no slip is lost, repeated or printed out of date by itself", { skip: !isolated, timeout: 60_000 }, async t => {
  const r = await restaurant(), { boss, call } = r
  t.after(() => db.$disconnect())
  await db.printJob.deleteMany()
  // Paper printers in name only: every test hands over the slips by itself.
  const paper = async (name: string, more = {}) => db.printer.create({ data: { name, target: "tcp:192.168.0.50", stations: ["Grill", "Fryer", "Packing"], triggers: ["kitchen", "addition", "correction", "cancel", "packing"], ...more } })
  const kitchen = await paper("Cozinha")
  /** Each part starts with one paper printer on and nothing waiting. */
  const fresh = async () => { await db.printJob.deleteMany(); await db.printer.update({ where: { id: kitchen.id }, data: { enabled: true, backupId: null, target: kitchen.target } }) }
  const jobs = (orderId: string) => db.printJob.findMany({ where: { orderId }, orderBy: { id: "asc" } })
  const due = () => db.printJob.updateMany({ where: { status: "retry" }, data: { availableAt: new Date() } })
  const drain = async (send = sent) => { while (await processOne(send)) { /* until nothing is due */ } }
  const edit = async (order: { id: string }, action: "cancel" | "edit", quantity = 1) => { const { revision, status } = await db.order.findUniqueOrThrow({ where: { id: order.id } })
    return correctOrder({ orderId: order.id, action, revision, paymentId: null, status, deliveryVersion: null, reason: "Teste" }, audit, true, action === "edit" ? { ...await sale(quantity), id: order.id } : undefined) }

  await t.test("on paper, a paused printer keeps the kitchen's slips and Pedidos warns", async () => {
    await fresh()
    await db.printer.update({ where: { id: kitchen.id }, data: { enabled: false } })
    const screens = await r.place()
    assert.deepEqual((await jobs(screens.id)).filter(j => j.printerId === kitchen.id), [], "with screens the kitchen sees the order there")
    assert.equal((await call("POST", "stations", boss, { action: "paper", paper: true })).status, 200)
    await db.printer.update({ where: { id: 1 }, data: { enabled: false } })
    const order = await r.place()
    const waiting = await jobs(order.id)
    assert.ok(waiting.length > 0 && waiting.every(j => j.status === "pending" && j.printerId === kitchen.id))
    await drain()
    const alerts = (await failedSlips()).filter(s => waiting.some(j => j.id === s.id))
    assert.deepEqual(alerts.map(s => [s.paused, s.printer]), waiting.map(() => [true, "Cozinha"]))
    await assert.rejects(settleSlip({ id: waiting[0].id, action: "again" }, audit), /já mudou/)
    await db.printer.update({ where: { id: kitchen.id }, data: { enabled: true } })
    await drain()
    assert.ok((await jobs(order.id)).every(j => j.status === "sent"), "they come out when it is turned on again")
    assert.deepEqual(await failedSlips(), [])
  })

  await t.test("a slip in doubt is replaced by the correction, and never comes out after it", async () => {
    await fresh()
    const order = await r.place(3)
    await drain(unknown)
    assert.ok((await failedSlips()).some(s => s.uncertain))
    const doubtful = (await jobs(order.id)).filter(j => j.kind === "kitchen")
    await edit(order, "edit", 1)
    assert.ok((await db.printJob.findMany({ where: { id: { in: doubtful.map(j => j.id) } } })).every(j => j.status === "obsolete"))
    await assert.rejects(settleSlip({ id: doubtful[0].id, action: "again" }, audit), /já mudou/)
    await drain()
    assert.ok((await jobs(order.id)).some(j => j.kind === "correction" && j.status === "sent"))
  })

  await t.test("a cancellation made while a slip is on its way stops its next try", async () => {
    await fresh()
    const order = await r.place()
    let problem: unknown
    await processOne(async () => { await edit(order, "cancel").catch(error => { problem = error }); return { status: "failed", note: "Desligou no meio do pedido" } })
    assert.equal(problem, undefined)
    await due()
    await drain()
    const [first, ...rest] = await jobs(order.id)
    assert.equal(first.status, "obsolete")
    assert.ok(rest.some(j => j.kind === "cancel" && j.status === "sent"))
    assert.ok(!rest.some(j => j.kind === "kitchen" && j.status === "sent" && j.id > first.id), "nothing to prepare comes out after CANCELADO")
  })

  await t.test("a backup of paper is used once, and a virtual one never swallows a slip", async () => {
    await fresh()
    const settings = (extra: object) => { const { id: _, version: _v, ...data } = kitchen; return { ...data, enabled: true, ...extra } }
    const refused = await call("POST", "printers", boss, { action: "save", id: kitchen.id, version: kitchen.version, settings: settings({ backupId: 1 }) })
    assert.notEqual(refused.status, 200)
    await db.printer.update({ where: { id: 1 }, data: { enabled: true } })
    // As saved before this rule existed.
    await db.printer.update({ where: { id: kitchen.id }, data: { backupId: 1 } })
    const lost = await r.place()
    for (let i = 0; i < 9; i++) { await due(); await drain(failed) }
    assert.ok((await jobs(lost.id)).filter(j => j.printerId === kitchen.id).every(j => j.status === "failed"), "it asks for a person instead of looking printed")
    assert.ok((await failedSlips()).some(s => !s.uncertain))
    const spare = await paper("Reserva", { triggers: [], stations: [] })
    await db.printer.update({ where: { id: kitchen.id }, data: { backupId: spare.id } })
    const moved = await r.place()
    for (let i = 0; i < 12; i++) { await due(); await drain(failed) }
    const all = await jobs(moved.id), again = all.filter(j => j.printerId === spare.id)
    assert.ok(again.length > 0 && again.every(j => j.status === "failed"), "the backup failing too does not send it round again")
    assert.equal(again.length, all.filter(j => j.printerId === kitchen.id && j.status === "redirected").length)
    await db.printer.update({ where: { id: kitchen.id }, data: { backupId: null } })
    await db.printJob.deleteMany()
  })

  await t.test("a clock set back by hours holds no slip", async () => {
    await fresh()
    const make = (data: object) => db.printJob.create({ data: { event: randomUUID(), kind: "test", label: "x", content: "x", printerId: kitchen.id, target: kitchen.target, ...data } })
    const ahead = new Date(Date.now() + 3 * 3_600_000), first = await make({ availableAt: ahead }), second = await make({})
    await drain()
    assert.deepEqual((await db.printJob.findMany({ where: { id: { in: [first.id, second.id] } } })).map(j => j.status), ["sent", "sent"])
    const cut = await make({ status: "sending" })
    await db.$executeRaw`UPDATE "PrintJob" SET "updatedAt" = ${ahead} WHERE id = ${cut.id}`
    await recoverJobs()
    assert.equal((await db.printJob.findUniqueOrThrow({ where: { id: cut.id } })).status, "uncertain")
  })

  await t.test("a print computer that comes back in time gets the slip, and one that vanishes with it leaves a doubt", async () => {
    await fresh()
    const agent = await db.printAgent.create({ data: { name: "Balcão", tokenHash: "x" } })
    await db.printJob.deleteMany()
    await db.printer.update({ where: { id: kitchen.id }, data: { target: `agent:${agent.id}:Térmica` } })
    const order = await r.place()
    // Right after the server restarted nobody has called yet.
    await processOne()
    const [slip] = await jobs(order.id)
    assert.equal(slip.status, "retry")
    assert.ok(+slip.availableAt - Date.now() > 5000, "long enough for the other computer to call again")
    waits.poll = 5000
    const offered = nextJob(agent.id, new AbortController().signal)
    await due()
    waits.print = 400
    const printing = processOne(), id = await offered
    assert.ok(takeJob(agent.id, id!))
    assert.equal(takeJob(agent.id, id!), null, "handed over once")
    await printing
    assert.equal((await db.printJob.findUniqueOrThrow({ where: { id: slip.id } })).status, "uncertain")
    await due()
    assert.equal((await jobs(order.id)).find(j => j.id === slip.id)!.attempts, 2, "never tried again by itself")
  })

  await t.test("notes keep their accents, and each station gets its own slip", async () => {
    await fresh()
    await db.printer.update({ where: { id: kitchen.id }, data: { target: "tcp:192.168.0.50" } })
    const order = await saveOrder({ ...await sale(), notes: "Pão à parte · ½ porção de maionese", customer: "José Conceição" }, audit, false), rows = await jobs(order.id)
    assert.ok(rows.every(j => j.content.includes("Pão à parte · ½ porção de maionese")))
    assert.equal(new Set(rows.filter(j => j.kind === "kitchen").map(j => j.station)).size, rows.filter(j => j.kind === "kitchen").length)
  })
})
