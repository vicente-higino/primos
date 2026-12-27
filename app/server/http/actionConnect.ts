import { createHash, createHmac, timingSafeEqual } from "node:crypto"
import { z } from "zod"
import { decodeJson, forbidden, InputError, parse, readBounded } from "./context.ts"

const id = z.string().regex(/^[\w:-]{1,128}$/)
const phone = z.string().regex(/^\+[1-9]\d{7,14}$/)
const hex = z.string().regex(/^[\da-f]{64}$/)
const identities = z.object({ ACTION_PROFILE: id, ACTION_ACCOUNT: id })
const settings = identities.extend({
  ACTION_TEST_PHONE: phone,
  ACTION_WEBHOOK_SECRET: z.string().min(16).max(512),
  WA_RELAY_KEY: hex, WA_RELAY_TOKEN: hex,
}).refine(v => new Set([v.WA_RELAY_KEY, v.WA_RELAY_TOKEN, v.ACTION_WEBHOOK_SECRET]).size === 3)
export type RelaySettings = z.infer<typeof settings>
export function configuration(env: NodeJS.ProcessEnv) {
  return parse(settings, env, "Configuração de teste do WhatsApp inválida.")
}

const envelope = z.object({
  id, timestamp: z.iso.datetime({ offset: true }), event: z.string().min(1).max(100),
  profiles: z.array(z.object({ id })).min(1).max(20),
  // account.connected and account.disconnected describe the account instead of naming it.
  data: z.looseObject({ account_id: id.optional(), account: z.looseObject({ id }).optional() })
    .refine(data => data.account_id || data.account),
})
const text = z.object({ type: z.literal("text"), message_id: id,
  message: z.object({ text: z.object({ body: z.string().trim().min(1).max(4096).refine(s => !s.includes("\0") && Buffer.from(s).toString("utf8") === s) }) }),
})
const quality = z.enum(["GREEN", "YELLOW", "RED"])
const accountEvents = new Set(["account.connected", "account.disconnected", "account.token_expired",
  "whatsapp.account.status_updated", "whatsapp.account.alert_received", "whatsapp.account.quality_updated"])

function digest(parts: string[]) {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex")
}

export type ProviderEvent = {
  key: string; kind: string; occurredAt: Date; detail?: string | null
  message?: { origin: "customer" | "phone"; body: string; eventId: string }
}
export function verifiedEvent(config: RelaySettings, bytes: Buffer, signature: string): ProviderEvent | null {
  const expected = createHmac("sha256", config.ACTION_WEBHOOK_SECRET).update(bytes).digest()
  if (!/^[a-f0-9]{64}$/i.test(signature) || !timingSafeEqual(expected, Buffer.from(signature, "hex"))) forbidden()
  const raw = decodeJson(bytes)
  if (z.object({ event: z.literal("webhook.test") }).safeParse(raw).success) return null
  const { id, event, timestamp, profiles, data } = parse(envelope, raw)
  if ((data.account_id ?? data.account?.id) !== config.ACTION_ACCOUNT || !profiles.some(p => p.id === config.ACTION_PROFILE)) forbidden()
  const scope = [config.ACTION_PROFILE, config.ACTION_ACCOUNT]
  const base = { key: digest([...scope, id]), kind: event, occurredAt: new Date(timestamp) }
  if (event === "message.received" || event === "message.echo") {
    const incoming = event === "message.received"
    if ((incoming ? data.from : data.to) !== config.ACTION_TEST_PHONE) return null
    if (data.type !== "text") return { ...base, detail: "unsupported" }
    // Coexistence can repeat the sender in Meta's nested payload (digits only).
    // Never act on a group or conflicting identity even if the outer number matches.
    const party = incoming ? "from" : "to"
    const peer = z.enum([config.ACTION_TEST_PHONE, config.ACTION_TEST_PHONE.slice(1)])
    const direct = z.object({
      group_id: z.never().optional(), contact: z.object({ phone: peer.optional() }).optional(),
      message: z.object({ [party]: peer.optional(), group_id: z.never().optional(), type: z.literal("text").optional() }),
    })
    const { message_id, message } = parse(text, data)
    if (!direct.safeParse(data).success) return null
    const origin = incoming ? "customer" : "phone"
    return { ...base, message: { eventId: "action:" + digest([...scope, message_id]), origin, body: message.text.body } }
  }
  if (!accountEvents.has(event)) return null
  const detail = event === "whatsapp.account.quality_updated" ? parse(quality, data.quality_rating)
    : event === "whatsapp.account.status_updated" ? parse(z.string().regex(/^[a-z_]{1,48}$/i), data.state) : null
  return { ...base, detail }
}

export const packet = z.object({ receipt: z.uuid(), key: hex, payload: z.base64().max(100_000) })
export const status = z.object({ pending: z.int().nonnegative(), stalled: z.int().nonnegative(), retried: z.int().nonnegative() })
export const acknowledgment = packet.pick({ receipt: true, key: true }).strict()

// Verify the actual scope, not just the prefix of the key.
export async function checkPilot(config: RelaySettings, token: string, send = fetch) {
  async function get(path: string) {
    const result = await send("https://actionconnect.com.br/v1/" + path, {
      headers: { authorization: "Bearer " + token }, redirect: "error", signal: AbortSignal.timeout(5000),
    })
    if (!result.ok) throw new Error("Conta indisponível.")
    return decodeJson(await readBounded(result.body, 65536))
  }
  parse(z.object({ api_key: z.object({ mode: z.literal("live"), permission: z.literal("write"),
    scope: z.literal("profiles"), profile_ids: z.tuple([z.literal(config.ACTION_PROFILE)]) }) }), await get("me"))
  const account = parse(z.object({ id: z.literal(config.ACTION_ACCOUNT), profile_id: z.literal(config.ACTION_PROFILE),
    type: z.literal("whatsapp_coex"), status: z.literal("active"), webhook_routed_here: z.literal(true), phone: phone }),
    await get("accounts/" + config.ACTION_ACCOUNT))
  if (account.phone === config.ACTION_TEST_PHONE) forbidden()
}

// The sole recipient comes from the validated relay settings, never from model output.
export async function sendPilotText(config: RelaySettings, token: string, eventId: string, body: string, signal: AbortSignal, send = fetch) {
  if (!body || body.length > 3000) throw new Error("Resposta inválida.")
  await postText(config, token, eventId, "Primos · Teste de IA\n" + body, signal, send)
}

export async function acknowledgeTest(config: RelaySettings, token: string, eventId: string, signal: AbortSignal, send = fetch) {
  await postText(config, token, eventId, "Primos · Teste recebido. Nenhum pedido foi criado.", signal, send)
}

async function postText(config: RelaySettings, token: string, eventId: string, body: string, signal: AbortSignal, send: typeof fetch) {
  const response = await send("https://actionconnect.com.br/v1/whatsapp/messages", {
    method: "POST", redirect: "error", signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
    headers: { authorization: "Bearer " + token, "content-type": "application/json", "Idempotency-Key": eventId },
    body: JSON.stringify({ account_id: config.ACTION_ACCOUNT, to: config.ACTION_TEST_PHONE, type: "text",
      text: { body } }),
  })
  await response.body?.cancel()
  if (!response.ok) throw new Error("Envio não confirmado.")
}

// The guide documents the account endpoint, but response variants need live confirmation.
// Require positive proof of both IDs, never trust the onboarding redirect alone.
export async function checkConnection(env: NodeJS.ProcessEnv, send = fetch) {
  const config = parse(identities.extend({ ACTION_CONNECT_KEY: z.string().regex(/^rk_(test|live)_[^\s]+$/) }), env)
  for (const path of ["me", "accounts/" + config.ACTION_ACCOUNT]) {
    const response = await send("https://actionconnect.com.br/v1/" + path, {
      redirect: "error", signal: AbortSignal.timeout(5000),
      headers: { authorization: "Bearer " + config.ACTION_CONNECT_KEY },
    })
    if (!response.ok) throw new InputError("Falha na consulta ao provedor.")
    const body = decodeJson(await readBounded(response.body, 65536))
    if (path === "me") parse(z.object({}), body)
    else parse(z.object({ id: z.literal(config.ACTION_ACCOUNT), profile_id: z.literal(config.ACTION_PROFILE) }), body)
  }
}
