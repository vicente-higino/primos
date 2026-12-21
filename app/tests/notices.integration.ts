import assert from "node:assert/strict"
import test from "node:test"
import { recordCash } from "../server/cash.ts"
import { db } from "../server/db.ts"
import { processNotices, queueNotice } from "../server/messaging/notices.ts"
import { startSimulation, simulate } from "../server/messaging/simulator.ts"
import { changeOrder, correctOrder, saveOrder } from "../server/orders.ts"
import { dispatch, manageCourier } from "../server/delivery.ts"
import { audit, isolated, manager, sale, setup } from "./operations.ts"

test("local transactional notifications follow fulfillment, consent and recovery", { skip: !isolated }, async t => {
  t.after(() => db.$disconnect())
  await setup()
  await startSimulation()
  const conversationId = "ana"
  const command = async (data: Record<string, unknown>) => {
    const { version } = await db.conversation.findUniqueOrThrow({ where: { id: conversationId } })
    await simulate({ conversationId, version, ...data } as Parameters<typeof simulate>[0], audit.actor, true)
  }
  const latest = () => db.chatNotice.findFirstOrThrow({ orderBy: { id: "desc" } })
  async function order(delivery = false) {
    const draft = await sale()
    await command({ action: "message", origin: "customer", kind: "text", eventId: draft.id, body: "Olá" })
    const msg = await db.chatMessage.findFirstOrThrow({ where: { conversationId }, orderBy: { id: "desc" } })
    return saveOrder({ ...draft, chatMessageId: msg.id, source: "WhatsApp",
      ...(delivery ? { orderType: "Delivery" as const, delivery: { phone: "11900000101", address: "Rua de Teste, 10",
        reference: "", fee: "5.00", minutes: 30, collection: "cash" as const, tendered: "" } } : {}) }, audit, false)
  }
  async function ready(saved: Awaited<ReturnType<typeof order>>) {
    for (const { station } of saved.stationTasks)
      for (const status of ["preparing", "ready"] as const)
        assert.ok("order" in await changeOrder(saved.id, { station, status }, audit))
  }
  await order()
  assert.equal((await latest()).state, "suppressed")
  await command({ action: "consent", enabled: true })
  await command({ action: "outcome", outcome: "failed" })
  const pickup = await order()
  assert.equal((await latest()).state, "queued")
  await processNotices()
  const confirmation = await latest()
  assert.equal(confirmation.state, "failed")
  await command({ action: "retry", noticeId: confirmation.id })
  await Promise.all([processNotices(), processNotices()])
  assert.equal((await latest()).state, "sent")
  await command({ action: "deliver", noticeId: confirmation.id })
  await command({ action: "read", noticeId: confirmation.id })
  assert.equal((await latest()).state, "read")
  assert.equal(await db.chatMessage.count({ where: { eventId: confirmation.key } }), 1)
  await command({ action: "disconnect" })
  await ready(pickup)
  await processNotices()
  assert.equal((await latest()).kind, "ready")
  assert.equal((await latest()).state, "held")
  await command({ action: "outcome", outcome: "uncertain" })
  await command({ action: "reconnect" })
  await processNotices()
  assert.equal((await latest()).state, "uncertain")
  await processNotices(new Date(Date.now() + 6000))
  assert.equal((await latest()).state, "sent")
  assert.equal(await db.chatMessage.count({ where: { eventId: (await latest()).key } }), 1)

  const job = await order(true)
  await processNotices()
  await ready(job)
  await manageCourier({ action: "add", name: "Teste" }, audit)
  const courier = await db.courier.findFirstOrThrow({ where: { name: "Teste" } })
  await dispatch({ action: "assign", courierId: courier.id, orderId: job.id, version: 0 }, audit)
  assert.equal((await latest()).kind, "confirmed")
  await command({ action: "outcome", outcome: "limited" })
  await dispatch({ action: "depart", orderId: job.id, version: 1 }, audit)
  await processNotices()
  assert.equal((await latest()).kind, "departed")
  assert.equal(await processNotices(), false)
  await processNotices(new Date(Date.now() + 16000))
  assert.equal((await latest()).state, "sent")

  const canceled = await order()
  const pending = await latest()
  await correctOrder({ action: "cancel", orderId: canceled.id, revision: 0, status: "new",
    reason: "Teste", paymentId: null, deliveryVersion: null }, audit, true)
  assert.equal((await db.chatNotice.findUniqueOrThrow({ where: { id: pending.id } })).state, "suppressed")
  assert.equal((await latest()).state, "approval")
  assert.equal(await processNotices(), false)
  await command({ action: "approve", noticeId: (await latest()).id })
  await processNotices()
  assert.equal((await latest()).state, "sent")

  const changed = await order()
  await db.order.update({ where: { id: changed.id }, data: { contactPhone: "11900000222" } })
  await processNotices()
  assert.equal((await latest()).reason, "Telefone do pedido alterado")

  for (const kind of ["preparing", "completed"]) await command({ action: "switch", kind, enabled: true })
  const paid = await order()
  await processNotices()
  await recordCash({ action: "pay", shiftId: 1, method: "pix", orderId: paid.id }, manager, audit.deviceId)
  for (const { station } of paid.stationTasks) {
    for (const status of ["preparing", "ready"] as const) {
      assert.ok("order" in await changeOrder(paid.id, { station, status }, audit))
      await processNotices()
    }
  }
  assert.ok("order" in await changeOrder(paid.id, { status: "completed" }, audit))
  await processNotices()
  const sent = await db.chatNotice.findMany({ where: { orderId: paid.id, state: "sent" }, orderBy: { id: "asc" } })
  assert.deepEqual(sent.map(n => n.kind), ["confirmed", "preparing", "ready", "completed"])

  const stale = await order()
  await db.chatMessage.updateMany({ where: { conversationId, origin: "customer" }, data: { createdAt: new Date(0) } })
  await processNotices()
  assert.equal((await latest()).state, "held")
  await command({ action: "switch", kind: "template", enabled: true })
  await processNotices()
  assert.match((await db.chatMessage.findUniqueOrThrow({ where: { eventId: (await latest()).key } })).body, /Modelo simulado/)
  await assert.rejects(db.$transaction(async tx => {
    await queueNotice(tx, stale.id, "ready")
    throw new Error("rollback")
  }), /rollback/)
  assert.equal((await latest()).kind, "confirmed")
  await order()
  await command({ action: "take" })
  await command({ action: "message", eventId: "stop", origin: "customer", kind: "text", body: "PARAR" })
  const chat = await db.conversation.findUniqueOrThrow({ where: { id: conversationId } })
  assert.equal(chat.mode, "human")
  assert.equal(chat.assignee, audit.actor)
  await command({ action: "consent", enabled: true })
  assert.equal(await processNotices(), false)
  assert.equal((await latest()).state, "suppressed")
})
