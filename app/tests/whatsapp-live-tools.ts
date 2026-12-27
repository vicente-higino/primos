import assert from "node:assert/strict"
import { createHmac, randomBytes, randomUUID } from "node:crypto"
import { db } from "../server/db.ts"
import { createRelay } from "../server/http/relay.ts"
import { answer, pull } from "../server/messaging/live/worker.ts"
import type { Deps } from "../server/messaging/live/agent.ts"
import { liveConfig } from "../server/messaging/live/config.ts"
import { liveEvent } from "../server/messaging/live/events.ts"
import type { Decision } from "../server/messaging/live/model.ts"
import { forgetVerified, sendDue } from "../server/messaging/live/send.ts"
import { currentMenu } from "../server/menu.ts"
import type { SettingName } from "../src/settings.ts"
import { setup } from "./operations.ts"

const hex = () => randomBytes(32).toString("hex")
export const ana = "+5511900000201", rui = "+5511900000202", stranger = "+5511900000299", house = "+5511900000100"
type Input = { menu: { lists: Record<string, string[]>; products: { product: number; name: string; remove: string[] | string; groups: { group: number; name: string; options: string[] | string }[]; extras: string[] | string }[] }; payments: string[]; cart: { lines: { line: number; product: number; name: string }[] }; asked: string | null; text: string }
export type Script = (input: Input, at: (name: string) => number) => Partial<Decision> | "timeout" | "credits" | "garbage" | Promise<Partial<Decision> | "timeout">
export const item = (product: number, more: Partial<Decision["edits"][number]> = {}): Decision["edits"][number] => ({ op: "add", line: null, product, quantity: 1, without: [], choices: [], extras: [], note: null, ...more })

/** The restaurant's computer, its relay and stand-ins of both providers, all in one disposable database. Nothing leaves this process. */
export async function world(changes: Partial<Record<SettingName, string>> = {}) {
  const secret = await setup()
  // Only a disposable database gets here. The agent refuses a demonstration.
  await db.serviceState.update({ where: { id: 1 }, data: { origin: "local" } })
  forgetVerified()
  const values: Partial<Record<SettingName, string>> = { WA_LIVE_MODE: "on", WA_LIVE_PHONES: ana + ", " + rui, WA_LIVE_PROFILE: "profile-1", WA_LIVE_ACCOUNT: "account-1", WA_LIVE_SEND_KEY: "rk_live_" + hex(),
    WA_LIVE_WEBHOOK_SECRET: hex(), WA_LIVE_RELAY_URL: "https://relay.invalid", WA_LIVE_RELAY_KEY: hex(), WA_LIVE_RELAY_TOKEN: hex(), WA_LIVE_OPENAI_KEY: "sk-" + hex(), WA_LIVE_CONSENT: "notice", ...changes }
  const config = liveConfig(values)!
  assert.ok(config)
  const relay = createRelay(config, (keys, body, signature) => liveEvent(keys, body, signature, state.now()))
  const state = {
    clock: 0, now: () => Date.now() + state.clock, on: true,
    /** Every message a customer's phone would have shown, once for each idempotency key. */
    phone: [] as { to: string; body: string; key: string; id: string }[],
    requests: 0, calls: 0, bodies: [] as string[],
    script: (() => ({ intent: "unclear" })) as Script,
    provider: "ok" as "ok" | "lost" | "down" | "limited" | "closed" | "refused" | "plan",
    account: { status: "active", profile: "profile-1", profiles: ["profile-1"], routed: true },
    relay: "ok" as "ok" | "ackLost" | "down", stored: new Map<string, string>(),
  }
  const fake: typeof fetch = async (url, init) => {
    const target = new URL(String(url)), json = (body: unknown, status = 200, headers = {}) => Response.json(body, { status, headers })
    assert.equal(init?.redirect, "error")
    if (target.hostname === "relay.invalid") {
      if (state.relay === "down") throw new TypeError("fetch failed")
      const response = await relay.request(target.pathname, init as RequestInit)
      if (state.relay === "ackLost" && target.pathname.endsWith("/ack")) { state.relay = "ok"; throw new TypeError("connection lost after the relay") }
      return response
    }
    if (target.hostname === "actionconnect.com.br") {
      assert.equal(new Headers(init?.headers).get("authorization"), "Bearer " + config.sendKey)
      if (target.pathname === "/v1/me") return json({ api_key: { mode: "live", permission: "write", scope: "profiles", profile_ids: state.account.profiles } })
      if (target.pathname === "/v1/accounts/account-1") return json({ id: "account-1", profile_id: state.account.profile, type: "whatsapp_coex", status: state.account.status, webhook_routed_here: state.account.routed, phone: house })
      if (init?.method !== "POST") { const sent = state.phone.find(p => target.pathname.endsWith(p.id)); return sent ? json({ id: sent.id, account_id: "account-1", status: "delivered" }) : json({ error: { code: "not_found", message: "" } }, 404) }
      assert.equal(target.pathname, "/v1/whatsapp/messages")
      state.requests++
      const body = JSON.parse(String(init.body)), key = new Headers(init.headers).get("Idempotency-Key")!
      assert.equal(body.account_id, "account-1"); assert.equal(body.type, "text"); assert.equal(body.reference, key); assert.ok(key.length >= 8 && key.length <= 255)
      assert.ok([ana, rui].includes(body.to), "sent to someone outside the list")
      if (state.provider === "down") throw new TypeError("fetch failed")
      if (state.provider === "limited") return json({ error: { code: "rate_limited", message: "" } }, 429, { "Retry-After": "7" })
      if (state.provider === "closed") return json({ error: { code: "outside_service_window", message: "" } }, 422)
      if (state.provider === "plan") return json({ error: { code: "plan_limit_reached", message: "" } }, 402)
      if (state.provider === "refused") return json({ error: { code: "unauthorized", message: "" } }, 401)
      // As documented: the same key and body give the first answer again, and another body is refused.
      const earlier = state.phone.find(p => p.key === key)
      if (earlier && state.stored.get(key) !== String(init.body)) return json({ error: { code: "idempotency_key_reused", message: "" } }, 422)
      const sent = earlier ?? { to: body.to, body: body.text.body, key, id: "msg-" + (state.phone.length + 1) }
      if (!earlier) { state.phone.push(sent); state.stored.set(key, String(init.body)) }
      if (state.provider === "lost") { state.provider = "ok"; throw new TypeError("connection lost after sending") }
      return json({ id: sent.id, status: "queued" }, 202)
    }
    assert.equal(String(url), "https://api.openai.com/v1/responses")
    const text = String(init?.body), body = JSON.parse(text)
    state.calls++
    state.bodies.push(text)
    assert.equal(body.store, false); assert.equal(body.text.format.strict, true); assert.equal(body.tools, undefined)
    for (const hidden of [ana, rui, ana.slice(3), "account-1", "CONFIRMO "]) assert.ok(!body.input.includes(hidden), "sent to the model: " + hidden)
    const input: Input = JSON.parse(body.input)
    const answered = await state.script(input, name => { const found = input.menu.products.find(p => p.name === name); assert.ok(found, "not on the menu: " + name); return found.product })
    if (answered === "timeout") throw new DOMException("timeout", "TimeoutError")
    if (answered === "credits") return json({ error: { code: "credit_balance_exhausted", type: "insufficient_quota", message: "" } }, 429)
    const full = answered === "garbage" ? { intent: "order", price: 0, confirm: true } : { intent: "order", edits: [], type: null, address: null, payment: null, change: null, name: null, doubt: null, category: null, ...answered }
    return json({ status: "completed", usage: { input_tokens: 4000, output_tokens: 200 }, output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify(full) }] }] })
  }
  const deps: Deps = { read: async () => state.on ? liveConfig(values) : null, fetch: fake, signal: new AbortController().signal, now: state.now }
  const event = (name: string, data: object, id: string = randomUUID(), at = state.now()) => ({ id, event: name, timestamp: new Date(at).toISOString(), profiles: [{ id: "profile-1" }], data: { account_id: "account-1", ...data } })
  /** A signed delivery of the provider, as it arrives at the relay. */
  const webhook = async (body: unknown, tamper = "") => {
    const text = JSON.stringify(body), signature = createHmac("sha256", config.ACTION_WEBHOOK_SECRET).update(text).digest("hex")
    return (await relay.request("/action-connect", { method: "POST", headers: { "X-Action-Signature": signature }, body: text + tamper })).status
  }
  const message = (body: string, from = ana, id: string = randomUUID(), at?: number) => event("message.received", { from, message_id: id, type: "text", contact: { name: from === ana ? "Ana" : "Rui", phone: from }, message: { from: from.slice(1), type: "text", text: { body } } }, randomUUID(), at)
  const echo = (body: string, to = ana) => event("message.echo", { to, message_id: randomUUID(), type: "text", contact: { name: null, phone: to }, message: { from: house.slice(1), to: to.slice(1), type: "text", text: { body } } })
  const step = async () => { await pull(deps); await answer(deps, 0); await sendDue(deps) }
  return { secret, values, config, relay, state, deps, event, webhook, message, echo, step,
    /** What the customer writes, and everything that came back to their phone. */
    async say(body: string, from = ana) {
      const before = state.phone.length
      assert.equal(await webhook(message(body, from)), 204)
      await step()
      return state.phone.slice(before).filter(p => p.to === from).map(p => p.body).join("\n---\n")
    },
    chat: (phone = ana) => db.waChat.findUniqueOrThrow({ where: { account_phone: { account: "account-1", phone } } }),
    orders: () => db.order.findMany({ where: { waQuote: { isNot: null } }, include: { lines: { orderBy: { position: "asc" } }, delivery: true, payments: true }, orderBy: { createdAt: "asc" } }),
    async price(name: string) { return Math.round((await currentMenu()).items.find(i => i.name === name)!.base * 100) } }
}
export const codeOf = (text: string) => { const code = /CONFIRMO \d{6}/.exec(text)?.[0]; assert.ok(code, "no code in: " + text); return code }
