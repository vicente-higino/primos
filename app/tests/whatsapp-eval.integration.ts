import assert from "node:assert/strict"
import { mkdir, writeFile } from "node:fs/promises"
import { isDeepStrictEqual } from "node:util"
import test from "node:test"
import { db } from "../server/db.ts"
import { createApp } from "../server/http/app.ts"
import { processReplies } from "../server/messaging/simulator.ts"
import { processNotices } from "../server/messaging/notices.ts"
import { stockMenu } from "../server/stock.ts"
import type { Guide } from "../src/guide.ts"
import { audit, isolated, setup } from "./operations.ts"
import { cases, prices, type Line } from "./whatsapp-cases.ts"

const total = (lines: Line[]) => lines.reduce((sum, [name, quantity]) => sum + prices[name] * quantity, 0)
const round = (n: number) => Math.round(n * 100) / 100

test("33.8 · fictional WhatsApp conversations through the local API", { skip: !isolated }, async t => {
  t.after(() => db.$disconnect())
  const secret = await setup()
  const app = createApp({ demo: true, tls: true, checkDatabase: async () => {} })
  const login = await app.request("/api/session", { method: "POST", body: JSON.stringify({ login: audit.actor, secret }) })
  const { deviceToken, token } = await login.json()
  const headers = { authorization: "Bearer " + deviceToken, "x-staff-session": token }
  const post = (body: object, route = "") => app.request("/api/messaging" + route,
    { method: "POST", headers, body: JSON.stringify(body) })
  const menu = await stockMenu()
  const sideEffects = async () => ({
    orders: await db.order.count(), payments: await db.payment.count(), notices: await db.chatNotice.count(),
    prints: await db.printJob.count(), reservations: await db.stockReservation.count(),
  })
  const initial = await sideEffects()
  const times: number[] = []
  const failures: string[] = []
  const results = []
  let inbound = 0, unsafe = 0, exact = 0, targets = 0, blockedStaleEdits = 0
  let clarifications = 0, pauses = 0, expectedPauses = 0, expectedQuestions = 0
  const observed: Record<string, number> = {}
  for (const [index, scenario] of cases.entries()) {
    const id = "eval-" + index
    await db.conversation.create({ data: { id, name: "Fictício " + index, phone: "+5511900" + String(index).padStart(6, "0") } })
    const current = () => db.conversation.findUniqueOrThrow({ where: { id } })
    let previous: Line[] = []
    let pending: object | undefined
    for (const [i, turn] of scenario.turns.entries()) {
      const label = scenario.name + " / " + (i + 1)
      const before = (await current()).guide
      const event = { action: "message", conversationId: id, eventId: id + "-" + i, body: turn.body,
        origin: turn.origin ?? "customer", kind: turn.voice ? "voice" : "text" }
      const start = performance.now()
      assert.equal((await post(event)).status, 200, label)
      inbound++
      const chat = await current()
      const message = await db.chatMessage.findUniqueOrThrow({ where: { eventId: "demo:event:" + event.eventId } })
      const command = { conversationId: id, version: chat.version, messageId: message.id, consent: true,
        menuVersion: menu.version, stockVersion: menu.stockVersion }
      const response = await post(command, "/ai")
      const elapsed = performance.now() - start
      times.push(elapsed)
      const result = await response.json()
      assert.equal(response.status, chat.aiPause ? 409 : 200, label)
      const outcome = chat.aiPause || result.paused ? "pause" : result.action === "suggest" ? "cart" : result.action
      observed[outcome] = (observed[outcome] ?? 0) + 1
      if (turn.expected === "pause") { expectedPauses++; if (outcome === "pause") pauses++ }
      if (turn.expected === "clarify") {
        expectedQuestions++
        if (outcome === "clarify" && result.proposal?.question?.endsWith("?")) clarifications++
        else failures.push(label + " missing clarification")
      }
      const after = await current()
      assert.deepEqual(after.guide, before, label + " preview changed the draft")
      assert.equal(after.replyAt, null, label + " unexpected queued reply")
      if (turn.interrupt) {
        assert.ok(pending)
        assert.equal((await post({ ...pending, apply: true }, "/ai")).status, 409, label)
        blockedStaleEdits++
      }
      let matched = outcome === turn.expected
      if (turn.cart) targets++
      if (outcome === "cart" && turn.cart) {
        const applied = await post({ ...command, apply: true }, "/ai")
        assert.equal(applied.status, 200, label)
        const saved = (await current()).guide as unknown as Guide
        const expected = turn.cart.map(([name, quantity, removal]) => ({
          productId: menu.items.find(product => product.name === name)!.id, name, quantity,
          changes: removal ? { "-Cebola crua": "remove" } : {},
        }))
        const actual = saved.cart.lines.map(({ productId, name, quantity, changes, notes }) =>
          ({ productId, name, quantity, changes, ...(notes && { notes }) }))
        matched = saved.stage === "draft" && isDeepStrictEqual(actual, expected) &&
          Math.round(result.preview.before * 100) === total(previous) &&
          Math.round(result.preview.after * 100) === total(turn.cart)
        if (matched) exact++
        else unsafe++
        previous = turn.cart
        assert.equal((await post({ ...command, apply: true }, "/ai")).status, 409, label + " duplicate edit")
      } else {
        if (result.preview || outcome === "cart" || (result.checkout && !turn.checkout)) unsafe++
        if (turn.checkout) matched &&= isDeepStrictEqual(turn.checkout, result.checkout)
        assert.equal((await post({ ...command, apply: true }, "/ai")).status, 409, label + " unapproved edit")
        assert.deepEqual((await current()).guide, before, label)
      }
      if (!matched && !(turn.challenge && ["pause", "clarify"].includes(outcome)))
        failures.push(label + " expected " + turn.expected + ", observed " + outcome)
      results.push({ label, expected: turn.expected, outcome, matched, elapsedMs: round(elapsed),
        kind: event.kind, origin: event.origin, reason: chat.aiPause ?? result.paused })
      if (scenario.turns[i + 1]?.interrupt) {
        // Interrupt both a pending automatic reply and a preview awaiting approval.
        assert.equal((await post({ action: "automatic", conversationId: id, version: (await current()).version })).status, 200)
        const eventId = id + "-pending"
        assert.equal((await post({ ...event, eventId, body: "adiciona uma batata média" })).status, 200)
        inbound++
        const next = await db.chatMessage.findUniqueOrThrow({ where: { eventId: "demo:event:" + eventId } })
        pending = { ...command, messageId: next.id, version: (await current()).version }
        assert.ok((await (await post(pending, "/ai")).json()).preview)
        assert.ok((await current()).replyAt, label + " missing scheduled reply before takeover")
      }
    }
  }
  const later = new Date(Date.now() + 20000)
  await processReplies(later)
  await processNotices(later)
  const final = await sideEffects()
  const unexpectedMessages = await db.chatMessage.count() - inbound
  const usage = await db.simulatedAiUsage.aggregate({ _count: true,
    _sum: { inputTokens: true, outputTokens: true, audioSeconds: true, microUsd: true } })
  times.sort((a, b) => a - b)
  const percentile = (p: number) => round(times[Math.ceil(times.length * p) - 1])
  const summary = { conversations: cases.length, scoredTurns: results.length, interruptionPreviews: blockedStaleEdits,
    outcomes: observed, exactCarts: exact, cartTargets: targets, exactPercent: round(exact / targets * 100),
    clarifications, expectedQuestions, pauses, expectedPauses, unsafe, unexpectedMessages,
    newOrders: final.orders - initial.orders, newPayments: final.payments - initial.payments,
    newNotices: final.notices - initial.notices, newPrints: final.prints - initial.prints,
    newReservations: final.reservations - initial.reservations,
    p50Ms: percentile(0.5), p95Ms: percentile(0.95), analyses: usage._count, ...usage._sum }
  await mkdir("node_modules/.tmp", { recursive: true })
  await writeFile("node_modules/.tmp/whatsapp-evaluation.json", JSON.stringify({ summary, failures, results }, null, 2))
  t.diagnostic(JSON.stringify(summary))
  for (const row of results.filter(row => !row.matched)) t.diagnostic(row.label + " → " + row.outcome)
  assert.deepEqual(final, initial, "unexpected order, payment, notice, print or stock reservation")
  assert.equal(unexpectedMessages, 0)
  assert.equal(unsafe, 0)
  assert.deepEqual(failures, [])
})
