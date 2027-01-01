import assert from "node:assert/strict"
import { createHmac, randomBytes, randomUUID } from "node:crypto"
import { db } from "../server/db.ts"
import { createWebhook } from "../server/messaging/live/door.ts"
import { answer } from "../server/messaging/live/worker.ts"
import type { Deps } from "../server/messaging/live/agent.ts"
import { liveConfig } from "../server/messaging/live/config.ts"
import type { Decision } from "../server/messaging/live/model.ts"
import { forgetVerified, sendDue } from "../server/messaging/live/send.ts"
import { currentMenu } from "../server/menu.ts"
import type { SettingName } from "../src/settings.ts"
import { setup } from "./operations.ts"
import { menuItems } from "./whatsapp-menu.ts"

const hex = () => randomBytes(32).toString("hex")
export const ana = "+5511900000201", rui = "+5511900000202", stranger = "+5511900000299", house = "+5511900000100"
type Numbered = string | Record<string, string>
type Input = { menu: { lists: Record<string, string[] | Record<string, string>>; products: { product: number; name: string; remove: string[] | string; groups: { group: number; name: string; options: Numbered }[]; extras: Numbered }[] }; payments: string[]; cart: { lines: { line: number; product: number; name: string }[] }; asked: string | null; before: string | null; history: { from: string; text: string }[]; text: string }
type Interactive = { type: "button" | "list"; body: { text: string }; action: { buttons?: { type: string; reply: { id: string; title: string } }[]; button?: string; sections?: { title: string; rows: { id: string; title: string; description?: string }[] }[] } }
/** Refuses what WhatsApp would refuse, and writes the buttons as [title](id) under the text. */
function shown(body: { type: string; text?: { body: string }; interactive?: Interactive }) {
  if (body.type === "text") return body.text!.body
  const { type, body: { text }, action } = body.interactive!, unique = (list: string[]) => assert.equal(new Set(list).size, list.length, "repeated: " + list)
  assert.equal(body.type, "interactive")
  const options = type === "button" ? action.buttons!.map(b => { assert.equal(b.type, "reply"); return b.reply }) : action.sections!.flatMap(s => { assert.ok(s.title.length <= 24); return s.rows })
  assert.ok(options.length >= 1 && options.length <= (type === "button" ? 3 : 10)); assert.ok(text.length > 0 && text.length <= (type === "button" ? 1024 : 4096))
  if (type === "list") assert.ok(action.button!.length <= 20)
  for (const o of options) { assert.ok(o.title.length > 0 && o.title.length <= (type === "button" ? 20 : 24), o.title); assert.ok(o.id.length <= 200); assert.ok(((o as { description?: string }).description ?? "").length <= 72) }
  unique(options.map(o => o.id)); if (type === "button") unique(options.map(o => o.title))
  return text + "\n" + options.map(o => `[${o.title}](${o.id})`).join(" ")
}
export type Script = (input: Input, at: (name: string) => number) => Partial<Decision> | "timeout" | "credits" | "garbage" | Promise<Partial<Decision> | "timeout">
export const item = (product: number, more: Partial<Decision["edits"][number]> = {}): Decision["edits"][number] => ({ op: "add", line: null, product, quantity: 1, without: [], choices: [], extras: [], note: null, ...more })

/** The restaurant's computer, the provider's webhook and stand-ins of both providers, all in one disposable database. Nothing leaves this process. */
export async function world(changes: Partial<Record<SettingName, string>> = {}, menu = menuItems, /** The database is already set up, by the online store's tools. */ ready = "") {
  const secret = ready || await setup(menu)
  // Only a disposable database gets here. The agent refuses a demonstration.
  await db.serviceState.update({ where: { id: 1 }, data: { origin: "local" } })
  forgetVerified()
  const values: Partial<Record<SettingName, string>> = { WA_LIVE_MODE: "on", WA_LIVE_PHONES: ana + ", " + rui, WA_LIVE_PROFILE: "profile-1", WA_LIVE_ACCOUNT: "account-1", WA_LIVE_SEND_KEY: "rk_live_" + hex(),
    WA_LIVE_WEBHOOK_SECRET: hex(), WA_LIVE_DOMAIN: "whatsapp.exemplo-primos.com.br", WA_LIVE_OPENAI_KEY: "sk-" + hex(), WA_LIVE_CONSENT: "notice", ...changes }
  const config = liveConfig(values)!
  assert.ok(config)
  const door = createWebhook(async () => state.on ? liveConfig(values) : null, () => state.now())
  const state = {
    /** The address of the online store while it is open to the internet, and while orders may be put together there. */ store: null as string | null, build: null as string | null,
    clock: 0, now: () => Date.now() + state.clock, on: true,
    /** Every message a customer's phone would have shown, once for each idempotency key. */
    phone: [] as { to: string; body: string; key: string; id: string; sent: { type: string; text?: { body: string }; interactive?: Interactive } }[],
    requests: 0, calls: 0, bodies: [] as string[],
    script: (() => ({ intent: "unclear" })) as Script,
    /** The second reading of the whole conversation, with names. Null is the model failing. */
    second: null as null | ((conversation: { from: string; text: string }[]) => object | null), seconds: 0,
    provider: "ok" as "ok" | "lost" | "down" | "limited" | "closed" | "refused" | "plan",
    account: { status: "active", profile: "profile-1", profiles: ["profile-1"], routed: true },
    stored: new Map<string, string>(),
  }
  const fake: typeof fetch = async (url, init) => {
    const target = new URL(String(url)), json = (body: unknown, status = 200, headers = {}) => Response.json(body, { status, headers })
    assert.equal(init?.redirect, "error")
    if (target.hostname === "actionconnect.com.br") {
      assert.equal(new Headers(init?.headers).get("authorization"), "Bearer " + config.sendKey)
      if (target.pathname === "/v1/me") return json({ api_key: { mode: "live", permission: "write", scope: "profiles", profile_ids: state.account.profiles } })
      if (target.pathname === "/v1/accounts/account-1") return json({ id: "account-1", profile_id: state.account.profile, type: "whatsapp_coex", status: state.account.status, webhook_routed_here: state.account.routed, phone: house })
      if (init?.method !== "POST") { const sent = state.phone.find(p => target.pathname.endsWith(p.id)); return sent ? json({ id: sent.id, account_id: "account-1", status: "delivered" }) : json({ error: { code: "not_found", message: "" } }, 404) }
      assert.equal(target.pathname, "/v1/whatsapp/messages")
      state.requests++
      const body = JSON.parse(String(init.body)), key = new Headers(init.headers).get("Idempotency-Key")!
      assert.equal(body.account_id, "account-1"); assert.equal(body.reference, key); assert.ok(key.length >= 8 && key.length <= 255)
      assert.ok(!config.phones || config.phones.has(body.to), "sent to someone outside the list")
      if (state.provider === "down") throw new TypeError("fetch failed")
      if (state.provider === "limited") return json({ error: { code: "rate_limited", message: "" } }, 429, { "Retry-After": "7" })
      if (state.provider === "closed") return json({ error: { code: "outside_service_window", message: "" } }, 422)
      if (state.provider === "plan") return json({ error: { code: "plan_limit_reached", message: "" } }, 402)
      if (state.provider === "refused") return json({ error: { code: "unauthorized", message: "" } }, 401)
      // As documented: the same key and body give the first answer again, and another body is refused.
      const earlier = state.phone.find(p => p.key === key)
      if (earlier && state.stored.get(key) !== String(init.body)) return json({ error: { code: "idempotency_key_reused", message: "" } }, 422)
      const sent = earlier ?? { to: body.to, body: shown(body), sent: body, key, id: "msg-" + (state.phone.length + 1) }
      if (!earlier) { state.phone.push(sent); state.stored.set(key, String(init.body)) }
      if (state.provider === "lost") { state.provider = "ok"; throw new TypeError("connection lost after sending") }
      return json({ id: sent.id, status: "queued" }, 202)
    }
    assert.equal(String(url), "https://api.openai.com/v1/responses")
    const text = String(init?.body), body = JSON.parse(text)
    state.calls++
    state.bodies.push(text)
    assert.equal(body.store, false); assert.equal(body.text.format.strict, true)
    assert.equal(body.prompt_cache_options.mode, "explicit")
    assert.equal(body.input[1].content[0].prompt_cache_breakpoint.mode, "explicit")
    for (const hidden of [ana, rui, ana.slice(3), "account-1", "ok:"]) assert.ok(!text.includes(hidden), "sent to the model: " + hidden)
    const turn = JSON.parse(body.input[2].content)
    if (body.text.format.name === "conferencia") {
      assert.equal(body.tools, undefined)
      state.calls--
      state.seconds++
      const read = state.second?.(turn.conversation)
      return read ? json({ status: "completed", usage: { input_tokens: 4000, output_tokens: 200 }, output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify(read) }] }] }) : json({}, 400)
    }
    assert.deepEqual(body.tools.map((t: { name: string }) => t.name), ["consultar_opcoes"])
    const input: Input = { ...JSON.parse(body.input[1].content[0].text), ...turn }
    const answered = await state.script(input, name => { const found = input.menu.products.find(p => p.name === name); assert.ok(found, "not on the menu: " + name); return found.product })
    if (answered === "timeout") throw new DOMException("timeout", "TimeoutError")
    if (answered === "credits") return json({ error: { code: "credit_balance_exhausted", type: "insufficient_quota", message: "" } }, 429)
    const full = answered === "garbage" ? { intent: "order", price: 0, confirm: true } : { intent: "order", team: null, edits: [], type: null, address: null, payment: null, change: null, name: null, doubt: null, category: null, ...answered }
    return json({ status: "completed", usage: { input_tokens: 4000, output_tokens: 200 }, output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify(full) }] }] })
  }
  const deps: Deps = { read: async () => state.on ? liveConfig(values) : null, fetch: fake, signal: new AbortController().signal, now: state.now, askAlways: true, menuLink: async () => state.store, buildLink: async () => state.build }
  const event = (name: string, data: object, id: string = randomUUID(), at = state.now()) => ({ id, event: name, timestamp: new Date(at).toISOString(), profiles: [{ id: "profile-1" }], data: { account_id: "account-1", ...data } })
  /** A signed delivery of the provider, as it arrives through the tunnel. */
  const webhook = async (body: unknown, tamper = "") => {
    const text = JSON.stringify(body), signature = createHmac("sha256", config.secret).update(text).digest("hex")
    return (await door.request("/action-connect", { method: "POST", headers: { "X-Action-Signature": signature }, body: text + tamper })).status
  }
  const message = (body: string, from = ana, id: string = randomUUID(), at?: number) => event("message.received", { from, message_id: id, type: "text", contact: { name: from === ana ? "Ana" : "Rui", phone: from }, message: { from: from.slice(1), type: "text", text: { body } } }, randomUUID(), at)
  /** A tap, as WhatsApp delivers it: the id and the label of what was tapped. */
  const tap = (id: string, from = ana, title = "Botão", at?: number) => event("message.received", { from, message_id: randomUUID(), type: "interactive", contact: { name: from === ana ? "Ana" : "Rui", phone: from }, message: { from: from.slice(1), type: "interactive", interactive: { type: "button_reply", button_reply: { id, title } } } }, randomUUID(), at)
  const echo = (body: string, to = ana) => event("message.echo", { to, message_id: randomUUID(), type: "text", contact: { name: null, phone: to }, message: { from: house.slice(1), to: to.slice(1), type: "text", text: { body } } })
  /** A button as [title](id) shows it, or anything else as text. */
  const wrapped = (body: string, from = ana) => { const found = /^\[(.+)\]\((.+)\)$/.exec(body); return found ? tap(found[2], from, found[1]) : message(body, from) }
  const step = async () => { await answer(deps, 0); await sendDue(deps) }
  return { secret, values, config, door, state, deps, event, webhook, message, tap, wrapped, echo, step,
    /** What the customer writes, and everything that came back to their phone. */
    async say(body: string, from = ana) {
      const before = state.phone.length
      assert.equal(await webhook(wrapped(body, from)), 204)
      await step()
      return state.phone.slice(before).filter(p => p.to === from).map(p => p.body).join("\n---\n")
    },
    chat: (phone = ana) => db.waChat.findUniqueOrThrow({ where: { account_phone: { account: "account-1", phone } } }),
    orders: () => db.order.findMany({ where: { waQuote: { isNot: null } }, include: { lines: { orderBy: { position: "asc" } }, delivery: true, payments: true }, orderBy: { createdAt: "asc" } }),
    async price(name: string) { return Math.round((await currentMenu()).items.find(i => i.name === name)!.base * 100) } }
}
/** The button that confirms, ready to be tapped. */
export const codeOf = (text: string) => button(text, "Confirmar pedido")
export const button = (text: string, title: string) => { const found = [...text.matchAll(/\[([^\]]+)\]\(([^)]+)\)/g)].find(m => m[1] === title); assert.ok(found, "no button " + title + " in: " + text); return found[0] }
