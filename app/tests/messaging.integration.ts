import assert from "node:assert/strict"
import test from "node:test"
import { db } from "../server/db.ts"
import { createApp } from "../server/http/app.ts"
import { manage, roleByName } from "../server/manager.ts"
import { isolated, manager, sale, setup } from "./operations.ts"

test("simulated inbox is private, demo-only and idempotent", { skip: !isolated }, async t => {
  t.after(() => db.$disconnect())
  const secret = await setup()
  const make = (demo: boolean) => createApp({ demo, tls: true, pairingCode: "12345678", checkDatabase: async () => {} })
  const app = make(true)
  const path = "/api/messaging"
  async function login(name: string, password: string) {
    const res = await app.request("/api/session", { method: "POST", body: JSON.stringify({ login: name, secret: password }) })
    const { deviceToken, token } = await res.json()
    return { authorization: "Bearer " + deviceToken, "x-staff-session": token }
  }
  const headers = await login(manager.login, secret)
  const post = (body: unknown, url = path) => app.request(url, { headers, method: "POST", body: JSON.stringify(body) })
  const cook = await manage({ action: "add", login: "cook", roleId: await roleByName("Cozinha") }, "terminal")
  assert.equal((await app.request(path, { headers: await login("cook", cook.secret!) })).status, 403)
  assert.equal((await make(false).request(path, { headers })).status, 404)
  for (let i = 0; i < 2; i++) assert.equal((await post({ action: "start" })).status, 200)
  assert.equal(await db.chatMessage.count(), 3)
  const event = { action: "message", eventId: "sample", conversationId: "ana", body: "Olá", origin: "phone" }
  assert.equal((await post({ ...event, body: " " })).status, 400)
  assert.equal((await post({ ...event, conversationId: "absent" })).status, 409)
  for (const response of await Promise.all([post(event), post(event)])) assert.equal(response.status, 200)
  assert.equal((await post({ ...event, body: "changed" })).status, 409)
  const [ana] = await (await app.request(path, { headers })).json()
  assert.equal(ana.messages.length, 2)
  assert.equal(ana.messages[0].origin, "phone")
  assert.equal(ana.messages[0].actor, undefined)
  const draft = { ...await sale(), chatMessageId: ana.messages[1].id }
  const orders = "/api/orders"
  assert.equal((await post(draft, orders)).status, 403)
  const linked = { ...draft, source: "WhatsApp" }
  assert.equal((await make(false).request(orders, { method: "POST", headers, body: JSON.stringify(linked) })).status, 403)
  assert.equal((await post({ ...linked, chatMessageId: ana.messages[0].id }, orders)).status, 400)
  assert.equal((await post({ ...linked, menuVersion: 999 }, orders)).status, 409)
  assert.equal(await db.order.count({ where: { chatMessageId: draft.chatMessageId } }), 0)
  const other = { ...await sale(), source: "WhatsApp", chatMessageId: draft.chatMessageId }
  const results = await Promise.all([post(linked, orders), post(other, orders)])
  assert.deepEqual(results.map(r => r.status).sort(), [201, 400])
  const saved = await results.find(r => r.status === 201)!.json()
  assert.equal(saved.simulatedChat, true)
  assert.equal(saved.contactPhone, "11900000101")
  assert.ok(saved.stationTasks.length > 0)
  const [updated] = await (await app.request(path, { headers })).json()
  assert.equal(updated.messages[1].order.number, saved.number)
  assert.equal(await db.order.count({ where: { chatMessageId: draft.chatMessageId } }), 1)
})
