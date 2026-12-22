import assert from "node:assert/strict"
import test from "node:test"
import type { Guide } from "../src/guide.ts"
import { db } from "../server/db.ts"
import { createApp } from "../server/http/app.ts"
import { currentMenu } from "../server/menu.ts"
import { saveCustomer } from "../server/customers.ts"
import { publishAreas } from "../server/areas.ts"
import { startSimulation } from "../server/messaging/simulator.ts"
import { audit, isolated, sale, setup } from "./operations.ts"

test("guided review, confirmation and staff acceptance are separate and versioned", { skip: !isolated }, async t => {
  t.after(() => db.$disconnect())
  const secret = await setup()
  await startSimulation()
  const app = createApp({ demo: true, tls: true, checkDatabase: async () => {} })
  const login = await app.request("/api/session", { method: "POST", body: JSON.stringify({ login: audit.actor, secret }) })
  const { deviceToken, token } = await login.json()
  const headers = { authorization: "Bearer " + deviceToken, "x-staff-session": token }
  const disabled = createApp({ demo: false, tls: true, checkDatabase: async () => {} })
  assert.equal((await disabled.request("/api/messaging/guide", { method: "POST", headers, body: "{}" })).status, 404)
  const current = () => db.conversation.findUniqueOrThrow({ where: { id: "ana" } })
  const path = "/api/messaging/guide"
  const post = (body: object, url = path) => app.request(url, { method: "POST", headers, body: JSON.stringify(body) })
  async function step(action: string, cart?: object, expected = 200) {
    const response = await post({ action, cart, conversationId: "ana", version: (await current()).version })
    assert.equal(response.status, expected, await response.text())
  }
  const draft = await sale()
  const { id, productId, name, quantity, changes } = draft.lines[0]
  const cart = { menuVersion: draft.menuVersion, type: "Pickup", method: "pix", address: "", reference: "",
    areaVersion: 0, notes: "Talheres", lines: [{ id, name, quantity, productId, changes, notes: "Bem passado" }] }
  const count = await db.order.count()
  await step("save", { ...cart, lines: [], method: "" })
  await step("review", { ...cart, total: 0 }, 400)
  await step("review", { ...cart, menuVersion: 999 }, 409)
  await step("review", cart)
  await step("accept", undefined, 409)
  await step("confirm")
  assert.equal(await db.order.count(), count)
  const ingredientId = (await currentMenu()).items.find(i => i.id === productId)!.parts[0].ingredientId!
  await db.ingredient.update({ where: { id: ingredientId }, data: { tracked: true, onHand: 0 } })
  await step("accept", undefined, 409)
  assert.equal(await db.order.count(), count)
  await db.ingredient.update({ where: { id: ingredientId }, data: { tracked: false } })
  assert.ok((await post({ action: "message", conversationId: "ana", eventId: "revision", origin: "customer", body: "Quero mudar" }, "/api/messaging")).ok)
  await step("accept", undefined, 409)
  await step("review", cart)
  await step("confirm")
  const msg = await db.chatMessage.findFirstOrThrow({ where: { conversationId: "ana", origin: "customer" }, orderBy: { id: "desc" } })
  assert.equal((await post({ ...draft, source: "WhatsApp", chatMessageId: msg.id }, "/api/orders")).status, 400)
  const accept = { action: "accept", conversationId: "ana", version: (await current()).version }
  const results = await Promise.all([post(accept), post(accept)])
  assert.equal(results.filter(r => r.ok).length, 1, (await Promise.all(results.map(r => r.text()))).join(" "))
  assert.equal(await db.order.count(), count + 1)
  const order = await db.order.findUniqueOrThrow({ where: { chatMessageId: msg.id } })
  assert.equal(order.preferredMethod, "pix")
  assert.equal(order.notes, cart.notes)
  assert.equal(order.total.toNumber(), draft.total)
  assert.equal((await current()).guide, null)

  const profile = await saveCustomer({ name: "Ana", phone: "11900000101",
    addresses: [{ label: "Casa", address: "Rua de Teste, 20", reference: "" }] }, audit.actor)
  const delivery = { ...cart, customerVersion: profile.version, type: "Delivery", method: "credit",
    address: "Rua de Teste, 20", savedLabel: "Casa" }
  await step("review", { ...delivery, address: "Outra rua" }, 409)
  await step("review", delivery)
  await step("confirm")
  await publishAreas({ version: 0, feeCents: 700, minutes: 20, areas: [] }, audit)
  await step("accept", undefined, 409)
  assert.equal(await db.order.count(), count + 1)
  await step("handoff")
  assert.equal((await current()).mode, "waiting")
  await step("accept", undefined, 409)
  const recap = async () => ((await current()).guide as unknown as Guide).recapId!
  const reply = (recapId: number, eventId: string, body = "Confirmo o pedido", kind = "text") =>
    post({ action: "message", conversationId: "ana", origin: "customer", eventId, recapId, body, kind }, "/api/messaging")
  const updated = { ...delivery, areaVersion: 1 }
  await step("review", updated)
  const old = await recap()
  assert.equal((await reply(old, "maybe", "Confirmo o pedido?")).status, 409)
  assert.equal((await reply(old, "voice", "Confirmo o pedido", "voice")).status, 403)
  assert.ok((await post({ action: "message", conversationId: "ana", origin: "phone", body: "Aguarde", eventId: "phone" }, "/api/messaging")).ok)
  assert.equal((await reply(old, "interrupted")).status, 409)
  await step("review", updated)
  const changed = await recap()
  assert.equal((await reply(old, "stale")).status, 409)
  await publishAreas({ version: 1, feeCents: 800, minutes: 20, areas: [] }, audit)
  assert.equal((await reply(changed, "fee")).status, 409)
  await step("accept", undefined, 409)
  await step("review", { ...delivery, areaVersion: 2 })
  const latest = await recap()
  assert.equal((await reply(latest, "explicit")).status, 200)
  const confirmed = await current()
  assert.equal((await reply(latest, "explicit")).status, 200)
  assert.equal((await current()).version, confirmed.version)
  assert.equal(await db.order.count(), count + 1)
  await step("accept")
  const saved = await db.order.findFirstOrThrow({ where: { customerId: profile.id }, include: { delivery: true } })
  assert.equal(saved.delivery?.fee.toNumber(), 8)
  assert.equal(saved.delivery?.collection, "credit")
  assert.equal(saved.total.toNumber(), draft.total + 8)
})
