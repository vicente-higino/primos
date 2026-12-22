import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { db } from "../server/db.ts"
import { purgeDrafts } from "../server/drafts.ts"
import { createApp } from "../server/http/app.ts"
import { roleByName } from "../server/manager.ts"
import { enroll, isolated, manager, sale, setup } from "./operations.ts"

test("drafts stay with their employee and screen, and an order is saved once", { skip: !isolated }, async () => {
  const app = createApp({ demo: true, tls: false, checkDatabase: async () => {} })
  type Headers = Record<string, string>
  const send = (method: string, path: string, headers: Headers, body?: unknown) =>
    app.request("/api/" + path, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
  async function login(device: Headers, login: string, secret: string) {
    const response = await send("POST", "session", device, { login, secret })
    assert.equal(response.status, 200)
    return { ...device, "x-staff-session": (await response.json()).token }
  }
  const draft = (order: Awaited<ReturnType<typeof sale>>, notes = "") => ({ source: order.source, orderType: order.orderType, customer: order.customer,
    remember: { on: true, label: "" }, notes, lines: order.lines.map(({ stations: _, ...line }) => ({ ...line, price: 1, detail: "" })) })
  const put = async (who: Headers, id: string, holder: string, seq: number, sale: unknown) => (await send("PUT", "drafts/" + id, who, { holder, seq, sale })).json()
  const list = async (who: Headers) => (await (await send("GET", "drafts", who)).json()).drafts as { id: string; items: number; customer: string }[]
  const open = (who: Headers, id: string, holder: string) => send("POST", `drafts/${id}/open`, who, { holder })
  const effects = async () => [await db.order.count(), await db.stockMovement.count(), await db.stockReservation.count(), await db.printJob.count(), await db.stationTask.count(),
    (await db.serviceState.findFirstOrThrow()).lastNumber]
  try {
    const secret = await setup()
    const device = await enroll(), elsewhere = await enroll()
    const staff = await login(device, manager.login, secret)
    const add = async (login: string, role: string) => (await (await send("POST", "manager", staff, { action: "add", login, roleId: await roleByName(role) })).json()).secret as string
    const other = await login(device, "bia", await add("bia", "Atendente"))
    const cook = await login(device, "cook", await add("cook", "Cozinha"))
    const away = await login(elsewhere, manager.login, secret)

    // Saving is only that: no order, stock, slip, ticket or order number.
    const order = await sale(2)
    const before = await effects()
    assert.deepEqual(await put(staff, order.id, "a", 1, draft(order)), { state: "saved" })
    assert.deepEqual(await effects(), before)
    assert.deepEqual((await list(staff)).map(({ id, items, customer }) => ({ id, items, customer })), [{ id: order.id, items: 2, customer: "Teste" }])

    // Another employee here, or the same one on another screen, gets nothing and changes nothing.
    for (const who of [other, away]) {
      assert.deepEqual(await list(who), [])
      assert.equal((await open(who, order.id, "x")).status, 409)
      assert.deepEqual(await put(who, order.id, "a", 9, draft(order, "invadido")), { state: "moved" })
      await send("DELETE", "drafts/" + order.id, who)
    }
    for (const [method, path] of [["GET", "drafts"], ["DELETE", "drafts/" + order.id], ["POST", `drafts/${order.id}/open`]])
      assert.equal((await send(method, path, cook, method === "POST" ? { holder: "x" } : undefined)).status, 403)
    assert.equal((await send("GET", "drafts", device)).status, 428)
    assert.equal((await list(staff)).length, 1)

    // A late save never replaces a newer one, and logging out and in again keeps the draft.
    await put(staff, order.id, "a", 3, draft(order, "nova"))
    assert.deepEqual(await put(staff, order.id, "a", 2, draft(order, "velha")), { state: "saved" })
    await send("DELETE", "session", staff)
    assert.equal((await send("GET", "drafts", staff)).status, 428)
    const back = await login(device, manager.login, secret)
    const opened = await (await open(back, order.id, "b")).json()
    assert.deepEqual([opened.seq, opened.sale.notes], [3, "nova"])

    // The tab that lost the draft can neither save nor send it.
    assert.deepEqual(await put(back, order.id, "a", 4, draft(order)), { state: "moved" })
    const stale = await send("POST", "orders", back, { ...order, draftHolder: "a" })
    assert.equal(stale.status, 400)
    assert.match((await stale.json()).error, /outra aba/)

    // A refused submission keeps the draft.
    assert.equal((await send("POST", "orders", back, { ...order, draftHolder: "b", menuVersion: 999 })).status, 409)
    assert.equal((await list(back)).length, 1)

    // Five copies of one submission make one order and one set of tickets.
    const [orders] = await effects()
    const answers = await Promise.all(Array.from({ length: 5 }, () => send("POST", "orders", back, { ...order, draftHolder: "b" })))
    assert.deepEqual(answers.map(r => r.status), Array(5).fill(201))
    assert.equal(new Set(await Promise.all(answers.map(async r => (await r.json()).number))).size, 1)
    const after = await effects()
    assert.equal(after[0], orders + 1)
    assert.equal(after[5], before[5] + 1)
    // Later clock, same order. Other items under the same id are refused, never dropped silently.
    assert.equal((await send("POST", "orders", back, { ...order, createdAt: new Date(Date.now() + 5000).toISOString() })).status, 201)
    const changed = await send("POST", "orders", back, { ...order, lines: order.lines.map(line => ({ ...line, quantity: 3 })) })
    assert.equal(changed.status, 400)
    assert.match((await changed.json()).error, /já foi salvo como #/)
    assert.deepEqual(await effects(), after)

    // The order took the draft with it, and a late save cannot bring it back.
    assert.deepEqual(await list(back), [])
    assert.deepEqual(await put(back, order.id, "b", 9, draft(order)), { state: "sent" })
    assert.equal(await db.orderDraft.count(), 0)

    // Discard, expiry, input limits and removal with the device.
    const second = randomUUID(), third = randomUUID()
    await put(back, second, "b", 1, draft(order))
    await put(back, third, "b", 1, draft(order))
    assert.equal((await send("DELETE", "drafts/" + second, back)).status, 200)
    assert.deepEqual((await list(back)).map(d => d.id), [third])
    await db.orderDraft.update({ where: { id: third }, data: { updatedAt: new Date(Date.now() - 11 * 3600_000) } })
    await purgeDrafts()
    assert.equal(await db.orderDraft.count(), 1)
    await db.orderDraft.update({ where: { id: third }, data: { updatedAt: new Date(Date.now() - 13 * 3600_000) } })
    assert.equal((await open(back, third, "b")).status, 409)
    assert.deepEqual(await list(back), [])
    assert.equal(await db.orderDraft.count(), 0)
    assert.equal((await send("PUT", "drafts/" + third, back, { holder: "b", seq: 1, sale: { ...draft(order), notes: "x".repeat(201) } })).status, 400)
    await put(back, third, "b", 1, draft(order))
    await db.device.deleteMany({ where: { drafts: { some: {} } } })
    assert.equal(await db.orderDraft.count(), 0)
  } finally { await db.$disconnect() }
})
