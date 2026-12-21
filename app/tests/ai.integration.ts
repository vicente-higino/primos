import assert from "node:assert/strict"
import test from "node:test"
import type { Guide } from "../src/guide.ts"
import { db } from "../server/db.ts"
import { estimate, localMonth, recordEstimate, simulationLimit } from "../server/messaging/ai/provider.ts"
import { createApp } from "../server/http/app.ts"
import { analyze } from "../server/messaging/ai/openai.ts"
import { simulateTranscription } from "../server/messaging/ai/voice.ts"
import { startSimulation } from "../server/messaging/simulator.ts"
import { stockMenu } from "../server/stock.ts"
import { audit, isolated, setup } from "./operations.ts"

test("simulation only, fixed point estimates and local month boundary", () => {
  assert.equal(simulationLimit({}), 10_000_000)
  assert.equal(simulationLimit({ PRIMOS_AI_BUDGET_USD: "0.01" }), 10000)
  assert.equal(simulationLimit({ PRIMOS_AI_BUDGET_USD: "2,50" }), 2_500_000)
  for (const value of ["-1", "0", "1.001", "NaN", ""])
    assert.throws(() => simulationLimit({ PRIMOS_AI_BUDGET_USD: value }))
  for (const mode of ["live", "off"]) assert.throws(() => simulationLimit({ PRIMOS_AI_MODE: mode }))
  assert.equal(localMonth(new Date("2026-02-01T02:59:59Z")), "2026-01")
  assert.equal(localMonth(new Date("2026-02-01T03:00:00Z")), "2026-02")
  assert.equal(estimate("a", "b", 60).microUsd, 4501)
})

test("concurrent simulations share a cap and retries count once", { skip: !isolated }, async () => {
  const usage = estimate("a", "b", 60)
  const record = (key: string) => db.$transaction(tx => recordEstimate(tx, key, usage, 4501))
  const results = await Promise.allSettled([record("a"), record("b")])
  assert.equal(results.filter(r => r.status === "fulfilled").length, 1)
  const entry = await db.simulatedAiUsage.findFirstOrThrow()
  assert.equal((await record(entry.key)).repeated, true)
  assert.equal(await db.simulatedAiUsage.count(), 1)
  await db.simulatedAiUsage.delete({ where: { key: entry.key } })
})

test("only authorized current demo messages yield reviewable local actions", { skip: !isolated }, async t => {
  t.after(() => db.$disconnect())
  const secret = await setup()
  await startSimulation()
  const config = { demo: true, tls: true, checkDatabase: async () => {} }
  const app = createApp(config)
  const login = await app.request("/api/session", { method: "POST", body: JSON.stringify({ login: audit.actor, secret }) })
  const { deviceToken, token } = await login.json()
  const headers = { authorization: "Bearer " + deviceToken, "x-staff-session": token }
  const path = "/api/messaging/ai"
  const post = (data: object, url = path) => app.request(url, { method: "POST", headers, body: JSON.stringify(data) })
  assert.equal((await createApp({ ...config, demo: false }).request(path, { method: "POST", headers, body: "{}" })).status, 404)
  assert.equal((await app.request(path, { method: "POST", body: "{}" })).ok, false)
  const menu = await stockMenu()
  for (const bad of [{ action: "accept" }, { action: "suggest", productIds: ["invented"] },
    { action: "suggest", productIds: [], price: 0 }])
    assert.throws(() => analyze("um xis tudo", false, undefined, menu.items,
      { transcribe: simulateTranscription, decide: () => bad }), /inválida/)
  const conversationId = "ana"
  let counter = 0
  async function send(body: string, kind = "text", origin = "customer") {
    const response = await post({ action: "message", conversationId, origin, body, kind,
      eventId: "fixture-" + ++counter }, "/api/messaging")
    assert.equal(response.status, 200, await response.text())
    const chat = await db.conversation.findUniqueOrThrow({ where: { id: conversationId },
      include: { messages: { take: 1, orderBy: { id: "desc" } } } })
    return { conversationId, version: chat.version, consent: true, messageId: chat.messages[0].id,
      menuVersion: menu.version, stockVersion: menu.stockVersion }
  }
  const current = () => db.conversation.findUniqueOrThrow({ where: { id: conversationId } })
  async function resume() {
    const chat = await current()
    assert.ok(chat.aiPause)
    const res = await post({ action: "resumeAi", conversationId, version: chat.version }, "/api/messaging")
    assert.equal(res.status, 200, await res.text())
  }
  const pickup = analyze("Repetir o último pedido, retirada, cartão", true, undefined, menu.items)
  assert.deepEqual(pickup.checkout, { repeat: true, type: "Pickup", method: "card" })
  const shipping = analyze("Entrega na Rua das Flores 20, dinheiro", false, undefined, menu.items)
  assert.deepEqual(shipping.checkout, { repeat: false, type: "Delivery", address: "Rua das Flores 20", method: "cash" })
  for (const text of ["Não quero repetir o último pedido", "Pix, dinheiro", "Retirada, entrega", "Confirmo o pedido"])
    assert.equal(analyze(text, false, undefined, menu.items).checkout, undefined)
  const first = await send("Quero um xis tudo")
  assert.equal((await post({ ...first, consent: false })).status, 400)
  assert.equal((await post({ ...first, conversationId: "action-test" })).status, 400)
  assert.equal((await post({ ...first, stockVersion: 999 })).status, 409)
  const second = await send("mais dois", "voice")
  assert.equal((await post(first)).status, 409)
  assert.equal(await db.simulatedAiUsage.count(), 0)
  const report = async (path = "usage") => (await app.request("/api/settings/ai/" + path, { headers })).json()
  await db.simulatedAiReview.create({ data: { messageId: first.messageId, analysisKey: "expired",
    createdAt: new Date("2020-01-01"), outcome: "suggest", microUsd: 1, actor: audit.actor } })
  assert.deepEqual((await report("reviews")).events, [])
  const before = [await db.order.count(), await db.chatMessage.count()]
  const result = await (await post(second)).json()
  assert.equal(result.action, "suggest", JSON.stringify(result))
  assert.equal(result.context, "X-tudo")
  assert.equal(result.audioSeconds, 1)
  assert.equal(result.proposal.rows[0].quantity, 2)
  assert.equal((await (await post(second)).json()).budget.repeated, true)
  const totals = await report()
  assert.equal(totals.analyses, 1)
  assert.equal(totals.microUsd, result.budget.microUsd)
  assert.equal(totals.audioSeconds, 1)
  assert.equal(await db.simulatedAiReview.count(), 1)
  assert.equal((await report("reviews")).events[0].text, "mais dois")
  assert.deepEqual([await db.order.count(), await db.chatMessage.count()], before)
  assert.equal((await post(await send("ok", "text", "phone"))).status, 409)
  assert.equal((await post(await send("mais dois"))).status, 409)
  await resume()
  assert.ok((await (await post(await send("mais dois"))).json()).paused)
  await resume()
  const audio = await (await post(await send("um xis tudo e [inaudível]", "voice"))).json()
  assert.match(audio.paused, /humano/)
  await resume()
  assert.equal((await current()).guide, null)
  const apply = (command: object) => post({ ...command, apply: true })
  const add = await send("dois xis tudo sem cebola")
  assert.equal((await apply(add)).status, 409)
  const preview = await (await post(add)).json()
  assert.equal(preview.preview.changes[0].after, 2)
  assert.ok(preview.preview.after > 0)
  assert.equal((await current()).guide, null)
  const race = await Promise.all([apply(add), apply(add)])
  assert.deepEqual(race.map(r => r.status).sort(), [200, 409])
  assert.equal((await post({ ...add, version: (await current()).version })).status, 409)
  const change = await send("muda o xis tudo para três", "voice")
  const adjusted = await (await post(change)).json()
  assert.equal(adjusted.preview.changes[0].before, 2)
  assert.equal(adjusted.preview.changes[0].after, 3)
  assert.equal(adjusted.preview.after, preview.preview.after * 1.5)
  assert.ok((await apply(change)).ok)
  const guide = (await current()).guide as unknown as Guide
  assert.equal(guide.cart.lines[0].quantity, 3)
  assert.equal(guide.cart.lines[0].changes["-Cebola crua"], "remove")
  const override = { ...guide.cart, lines: guide.cart.lines.map(line => ({ ...line, notes: "Revisado" })) }
  assert.ok((await post({ action: "save", conversationId, version: (await current()).version,
    cart: override }, "/api/messaging/guide")).ok)
  const reviewed = (await report("reviews")).events[0]
  assert.equal(reviewed.appliedBy, audit.actor)
  assert.equal(reviewed.editedBy, audit.actor)
  assert.match(reviewed.summary, /2 → 3/)
  const unclear = await send("duas batatas")
  const question = await (await post(unclear)).json()
  assert.equal(question.action, "clarify")
  assert.equal((await apply(unclear)).status, 409)
  await send(question.proposal.question, "text", "staff")
  await resume()
  const size = await send("a média")
  const sized = await (await post(size)).json()
  assert.equal(sized.preview.changes[0].after, 2)
  assert.ok((await apply(size)).ok)
  const stale = await send("tira a batata média")
  assert.equal((await (await post(stale)).json()).preview.changes[0].after, 0)
  await send("vou conferir", "text", "phone")
  assert.equal((await apply(stale)).status, 409)
  await resume()
  const remove = await send("remove a batata média")
  assert.ok((await post(remove)).ok)
  assert.ok((await apply(remove)).ok)
  assert.deepEqual(((await current()).guide as unknown as Guide).cart.lines, override.lines)
  const plain = await send("adiciona um xis tudo")
  assert.ok((await post(plain)).ok)
  assert.ok((await apply(plain)).ok)
  const ambiguous = await send("tira o xis tudo")
  assert.ok((await (await post(ambiguous)).json()).paused)
  assert.equal((await apply(ambiguous)).status, 409)
  await resume()
  const preserved = (await current()).guide
  for (const failure of ["timeout", "limited"]) {
    const pending = await send("um xis tudo")
    const count = await db.simulatedAiUsage.count()
    const result = await (await post({ ...pending, failure })).json()
    assert.match(result.paused, failure === "timeout" ? /Tempo/ : /Limite/)
    assert.equal(await db.simulatedAiUsage.count(), count)
    assert.equal((await apply(pending)).status, 409)
    assert.deepEqual((await current()).guide, preserved)
    await resume()
  }
  await db.simulatedAiUsage.create({ data: { key: "limit", month: localMonth(new Date()), inputTokens: 0,
    outputTokens: 0, audioSeconds: 0, microUsd: 10000000 } })
  assert.match((await (await post(await send("uma batata média"))).json()).paused, /mensal/)
  assert.deepEqual((await current()).guide, preserved)
  await db.simulatedAiUsage.delete({ where: { key: "limit" } })
  await resume()
  const ingredientId = menu.items.find(i => i.id === guide.cart.lines[0].productId)!
    .parts.find(p => p.ingredientId && !p.removable && p.amount > 0)!.ingredientId!
  const pending = await send("adiciona mais dois xis tudo")
  assert.ok((await post(pending)).ok)
  const unchanged = (await current()).guide
  await db.ingredient.update({ where: { id: ingredientId }, data: { tracked: true, onHand: 0 } })
  assert.equal((await apply(pending)).ok, false)
  assert.deepEqual((await current()).guide, unchanged)
  const page = await report("reviews")
  assert.ok(page.more)
  assert.ok(page.events.some((e: { outcome: string }) => e.outcome === "paused"))
  const next = await report("reviews?before=" + page.events.at(-1).id)
  assert.ok(next.events.length && next.events[0].id < page.events.at(-1).id)
  assert.equal(await db.order.count(), before[0])
})
