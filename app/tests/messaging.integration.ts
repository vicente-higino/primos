import assert from "node:assert/strict"
import test from "node:test"
import { db } from "../server/db.ts"
import { processReplies } from "../server/messaging/simulator.ts"
import { createApp } from "../server/http/app.ts"
import { manage, roleByName } from "../server/manager.ts"
import { isolated, manager, sale, setup } from "./operations.ts"

test("simulated inbox is private, demo-only and idempotent", { skip: !isolated }, async t => {
  t.after(() => db.$disconnect())
  const secret = await setup()
  const make = (demo: boolean) => createApp({ demo, tls: true, checkDatabase: async () => {} })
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

  const conversationId = "rui"
  const current = async () => (await (await app.request(path, { headers })).json()).find((c: { id: string }) => c.id === conversationId)
  async function control(action: string, login?: string) {
    return post({ action, login, conversationId, version: (await current()).version })
  }
  async function send(origin: string, body: string, kind = "text") {
    const res = await post({ action: "message", conversationId, origin, body, kind, eventId: body.replaceAll(" ", "_") })
    assert.equal(res.status, 200)
  }
  const run = () => processReplies(new Date(Date.now() + 20000))
  assert.equal((await control("automatic")).status, 200)
  await send("customer", "oi")
  assert.ok((await current()).replyAt)
  await send("web", "respondido")
  assert.equal((await current()).mode, "human")
  assert.equal(await run(), false)
  await send("customer", "mais um")
  assert.equal(await run(), false)
  await control("automatic")
  await control("replay")
  assert.equal((await current()).mode, "automatic")
  await send("customer", "atendente")
  assert.equal((await current()).mode, "waiting")
  await control("automatic")
  for (const body of ["tenho alergia", "cancelar pedido", "na verdade quero outro", "talvez"]) {
    await send("customer", body)
    const paused = await current()
    assert.ok(paused.aiPause)
    assert.equal(paused.replyAt, null)
    assert.equal(await run(), false)
    await control("automatic")
  }
  await send("customer", "entrega")
  await control("take")
  assert.equal((await current()).assignee, manager.login)
  assert.ok((await current()).aiPause)
  assert.equal(await run(), false)
  await control("automatic")
  await send("customer", "foto", "photo")
  await Promise.all([run(), run()])
  assert.equal(await db.chatMessage.count({ where: { conversationId, origin: "bot" } }), 1)

  await send("customer", "esperando")
  await control("disconnect")
  const before = await current()
  await send("companion", "atendido")
  await send("customer", "pin", "location")
  const offline = await current()
  assert.equal(offline._count.messages, 2)
  assert.deepEqual(offline.messages, before.messages)
  assert.equal(await run(), false)
  assert.equal((await control("automatic")).status, 409)
  const hidden = await db.chatMessage.findFirstOrThrow({ where: { deferred: true, origin: "customer" } })
  assert.equal((await post({ ...linked, chatMessageId: hidden.id }, orders)).status, 400)
  await control("reconnect")
  const synced = await current()
  assert.equal(synced.mode, "human")
  assert.ok(synced.aiPause)
  assert.equal(synced.messages[0].kind, "location")
  assert.equal(synced.messages[1].origin, "companion")
  assert.equal(synced._count.messages, 0)
  await control("replay")
  assert.deepEqual((await current()).messages, synced.messages)
  assert.equal((await post({ action: "release", version: synced.version, conversationId })).status, 409)
  const history = await app.request(path + "/history?conversationId=rui&before=" + hidden.id, { headers })
  assert.equal((await history.json())[0].origin, "companion")

  await manage({ action: "createRole", name: "Mensagens", permissions: ["orders.view", "messaging.view", "messaging.reply"] }, "terminal")
  const agent = await manage({ action: "add", login: "teste", roleId: await roleByName("Mensagens") }, "terminal")
  const agentHeaders = await login("teste", agent.secret!)
  assert.equal((await app.request(path + "/agents", { headers: agentHeaders })).status, 403)
  assert.equal((await app.request(path + "/guide", { method: "POST", headers: agentHeaders, body: "{}" })).status, 403)
  const limitedInbox = await (await app.request(path, { headers: agentHeaders })).json()
  assert.equal("guide" in limitedInbox[0], false)
  assert.equal((await control("assign", "cook")).status, 409)
  assert.equal((await control("assign", "teste")).status, 200)
  assert.equal((await current()).assignee, "teste")
  assert.equal((await post({ ...event, conversationId, origin: "staff", eventId: "other" })).status, 409)
  for (const action of ["resumeAi", "automatic", "disconnect", "replay", "assign", "outcome", "retry"]) {
    const body = { action, conversationId, version: (await current()).version,
      outcome: action === "outcome" ? "failed" : undefined, noticeId: action === "retry" ? 1 : undefined, login: action === "assign" ? "gerente" : undefined }
    assert.equal((await app.request(path, { method: "POST", headers: agentHeaders, body: JSON.stringify(body) })).status, 403)
  }
  assert.equal((await current()).audit[0].actor, manager.login)
  await control("release")
  await control("automatic")
  await send("customer", "tarde")
  await processReplies(new Date(Date.now() + 90000))
  assert.ok((await current()).aiPause)
  await control("disconnect")
  await send("customer", "nao autorizo ia")
  await control("reconnect")
  await control("replay")
  assert.equal((await control("resumeAi")).status, 409)
  assert.equal((await control("automatic")).status, 409)
  await send("customer", "Autorizo o uso de IA", "voice")
  assert.equal((await control("resumeAi")).status, 409)
  await send("customer", "autorizo o uso de ia")
  const renewed = await current()
  assert.equal(renewed.aiAfter, renewed.messages[0].id)
  assert.equal((await control("resumeAi")).status, 200)
  assert.equal((await current()).aiPause, null)
  assert.equal(await run(), false)
  assert.equal((await current()).mode, "waiting")
})
