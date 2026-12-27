import assert from "node:assert/strict"
import { createHmac, randomBytes } from "node:crypto"
import test from "node:test"
import { once } from "node:events"
import { serve } from "@hono/node-server"
import { db } from "../server/db.ts"
import { checkConnection, configuration } from "../server/http/actionConnect.ts"
import { createRelay, expirePackets, retryStalled } from "../server/http/relay.ts"
import { relayClient, startReceiver, testSession } from "../server/messaging/receiver.ts"
import { isolated, setup } from "./operations.ts"

const secret = () => randomBytes(32).toString("hex")
const config = configuration({
  ACTION_PROFILE: "demo", ACTION_ACCOUNT: "trial", ACTION_TEST_PHONE: "+5511900000199",
  WA_RELAY_KEY: secret(), WA_RELAY_TOKEN: secret(), ACTION_WEBHOOK_SECRET: secret(),
})

test("connection probe is read-only and checks both IDs", async () => {
  const env = { ...config, ACTION_CONNECT_KEY: "rk_test_" + secret() }
  const paths: string[] = []
  await checkConnection(env, async (url, init) => {
    assert.equal(init?.redirect, "error")
    assert.equal(init?.method ?? "GET", "GET")
    paths.push(String(url))
    return Response.json({ id: "trial", profile_id: "demo" })
  })
  assert.deepEqual(paths, ["https://actionconnect.com.br/v1/me", "https://actionconnect.com.br/v1/accounts/trial"])
  await assert.rejects(checkConnection(env, async () => Response.json({ id: "trial", profile_id: "other" })))
  await assert.rejects(checkConnection({ ...env, ACTION_CONNECT_KEY: "ak_live_fake" }, async () => Response.json({})))
  assert.throws(() => configuration({ ...config, WA_RELAY_TOKEN: config.WA_RELAY_KEY }))
  assert.throws(() => relayClient(config, "http://relay.invalid"))
})

test("signed inbox, encrypted queue, commit before ack and retry recovery", { skip: !isolated }, async t => {
  t.after(() => db.$disconnect())
  await setup()
  await assert.rejects(startReceiver(), /Base protegida/)
  const app = createRelay(config)
  const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 })
  t.after(() => { server.close() })
  await once(server, "listening")
  const address = server.address()
  assert.ok(address && typeof address !== "string")
  const loopback = "http://127.0.0.1:" + address.port
  const base = "https://relay.invalid"
  // Stand in for the TLS reverse proxy, keeping the entire test on loopback.
  const transport: typeof fetch = async (url, init) => fetch(loopback + new URL(String(url)).pathname, init)
  const client = relayClient(config, base, transport)
  const data = { account_id: "trial", from: config.ACTION_TEST_PHONE, message_id: "msg1",
    type: "text", message: { text: { body: "Olá, vocês entregam?" } } }
  const incoming = { event: "message.received", data, id: "first",
    profiles: [{ id: "demo" }], timestamp: new Date().toISOString() }
  const webhook = async (event: unknown, tamper = false) => {
    const body = JSON.stringify(event, null, 2)
    const signature = createHmac("sha256", config.ACTION_WEBHOOK_SECRET).update(body).digest("hex")
    return (await fetch(loopback + "/action-connect", { method: "POST", headers: { "X-Action-Signature": signature },
      body: body + (tamper ? " " : "") })).status
  }
  assert.equal((await app.request("/api/orders")).status, 404)
  for (const route of ["status", "next", "ack"])
    assert.equal((await app.request("/queue/" + route, { method: "POST" })).status, 403)
  assert.equal(await webhook({ event: "webhook.test" }), 204)
  assert.equal(await webhook(incoming, true), 403)
  assert.equal(await webhook({ ...incoming, profiles: [{ id: "other" }] }), 403)
  assert.equal(await webhook({ ...incoming, data: { ...data, account_id: "other" } }), 403)
  assert.equal(await webhook({ ...incoming, data: { ...data, from: "+5511900000123" } }), 204)
  assert.equal(await webhook({ ...incoming, data: { ...data, message: null } }), 400)
  assert.equal(await webhook("x".repeat(66000)), 400)
  assert.equal(await client.receive(), false)
  assert.deepEqual(await Promise.all([webhook(incoming), webhook(incoming)]), [204, 204])
  const row = await db.relayPacket.findFirstOrThrow()
  assert.ok(!Buffer.from(row.payload).includes(data.message.text.body))
  assert.equal((await client.status()).pending, 1)
  await assert.rejects(relayClient({ ...config, WA_RELAY_KEY: secret() }, base, transport).receive())
  await assert.rejects(relayClient({ ...config, ACTION_WEBHOOK_SECRET: secret() }, base, transport).receive())
  assert.equal(await db.chatMessage.count(), 0)
  // A failed local insert rolls back the receipt and leaves the relay packet available.
  await db.conversation.create({ data: { id: "collision", name: "Teste", phone: "+5511900000104" } })
  await assert.rejects(client.receive())
  assert.equal(await db.messagingReceipt.count(), 0)
  assert.equal((await client.status()).pending, 1)
  await db.conversation.delete({ where: { id: "collision" } })
  const broken = relayClient(config, base, async (url, init) => {
    if (String(url).endsWith("/ack")) {
      assert.equal(await db.chatMessage.count(), 1)
      return new Response(null, { status: 503 })
    }
    return transport(url, init)
  })
  await assert.rejects(broken.receive(), /Relay indisponível/)
  assert.equal((await client.status()).retried, 1)
  assert.equal(await client.receive(), true)
  assert.equal(await client.receive(), false)
  await webhook(incoming)
  await webhook({ ...incoming, id: "alternate-event-id" })
  assert.ok(await client.receive())
  assert.ok(await client.receive())
  assert.equal(await db.chatMessage.count(), 1)
  const echo = { ...incoming, id: "echo", event: "message.echo", data: { ...data, from: undefined, to: data.from,
    message_id: "msg2", message: { text: { body: "Sim!" } } } }
  await webhook(echo)
  assert.ok(await client.receive())
  const chat = await db.conversation.findFirstOrThrow({ include: { messages: { orderBy: { id: "asc" } } } })
  assert.notEqual(chat.phone, config.ACTION_TEST_PHONE)
  assert.deepEqual(chat.messages.map(m => m.origin), ["customer", "phone"])
  assert.equal(await db.order.count({ where: { chatMessageId: { not: null } } }), 0)
  // A real provider is never contacted, even for an opted-in pilot.
  const values = { ...config, ACTION_REPLY_KEY: "rk_test_" + secret(), WA_RELAY_URL: base }
  const controller = new AbortController()
  const sends: Request[] = []
  const provider: typeof fetch = async (url, init) => {
    sends.push(new Request(url, init))
    return new Response(null, { status: 503 })
  }
  assert.throws(() => testSession(config, config, controller.signal))
  assert.throws(() => testSession(config, { ...values, ACTION_REPLY_KEY: "ak_live_fake" }, controller.signal))
  const arm = (current = values) => testSession(config, values, controller.signal, async () => current, provider)
  const session = arm()
  const pilot = relayClient(config, base, transport, session)
  const challenge = (id: string, body = session.phrase) => ({ ...incoming, id, timestamp: new Date().toISOString(),
    data: { ...data, message_id: id, message: { text: { body } } } })
  const valid = challenge("personal")
  for (const changed of [{ from: "+5511900000111" }, { group_id: "group" }, { contact: { phone: "+5511900000111" } },
    { message: { ...valid.data.message, from: "5511900000111" } }])
    assert.equal(await webhook({ ...valid, data: { ...valid.data, ...changed } }), 204)
  assert.equal((await pilot.status()).pending, 0)
  await webhook(challenge("ordinary", "Olá"))
  assert.ok(await pilot.receive())
  assert.equal(sends.length, 0)
  await webhook(valid)
  assert.ok(await pilot.receive())
  await webhook({ ...valid, id: "duplicate" })
  assert.ok(await pilot.receive())
  await webhook(challenge("another"))
  assert.ok(await pilot.receive())
  assert.equal(sends.length, 1)
  assert.equal(sends[0].url, "https://actionconnect.com.br/v1/whatsapp/messages")
  assert.equal(sends[0].redirect, "error")
  assert.match(sends[0].headers.get("Idempotency-Key")!, /^action:[a-f0-9]{64}$/)
  assert.deepEqual(await sends[0].json(), { account_id: "trial", to: config.ACTION_TEST_PHONE, type: "text",
    text: { body: "Primos · Teste recebido. Nenhum pedido foi criado." } })
  for (const reason of ["expired", "phone", "removed", "stop", "aborted"]) {
    const trial = arm(reason === "phone" ? { ...values, ACTION_TEST_PHONE: "+5511900000111" }
      : reason === "removed" ? { ...values, ACTION_REPLY_KEY: "" } : values)
    const receiver = relayClient(config, base, transport, trial)
    if (reason === "stop") {
      await webhook(challenge("cancel", "PARAR"))
      assert.ok(await receiver.receive())
    }
    if (reason === "aborted") controller.abort()
    const attempt = challenge(reason, trial.phrase)
    if (reason === "expired") attempt.timestamp = new Date(0).toISOString()
    await webhook(attempt)
    assert.ok(await receiver.receive())
  }
  assert.equal(sends.length, 1)
  assert.equal(await db.order.count({ where: { chatMessageId: { not: null } } }), 0)
  await webhook({ ...incoming, id: "quality", event: "whatsapp.account.quality_updated",
    data: { account_id: "trial", quality_rating: "YELLOW" } })
  await client.receive()
  assert.equal(await db.messagingReceipt.count({ where: { detail: "YELLOW" } }), 1)
  await webhook(incoming)
  await db.relayPacket.updateMany({ data: { attempts: 20 } })
  assert.equal((await client.status()).stalled, 1)
  assert.equal(await client.receive(), false)
  assert.equal((await retryStalled()).count, 1)
  assert.ok(await client.receive())
  await webhook(echo)
  await db.relayPacket.updateMany({ data: { createdAt: new Date(0) } })
  await expirePackets()
  assert.equal((await client.status()).pending, 0)
})
