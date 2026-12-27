import { createHash, createHmac, timingSafeEqual } from "node:crypto"
import { z } from "zod"
import { decodeJson, forbidden, parse } from "../../http/context.ts"

/** What the relay and the restaurant's computer must share. Neither the sending key nor the model's belongs here. */
export type LiveKeys = {
  profile: string; account: string; ACTION_WEBHOOK_SECRET: string; WA_RELAY_KEY: string; WA_RELAY_TOKEN: string
  /** Numbers let in. Null lets everyone in. */
  phones: ReadonlySet<string> | null
}

/** Longer than the provider's 51 hours of attempts, so nothing it may still deliver is refused. */
export const eventAge = 72 * 3_600_000
const id = z.string().regex(/^[\w:.=-]{1,256}$/)
const phone = z.string().regex(/^\+[1-9]\d{7,14}$/)
const envelope = z.object({
  id, event: z.string().min(1).max(100), timestamp: z.iso.datetime({ offset: true }),
  profiles: z.array(z.object({ id })).min(1).max(20),
  data: z.looseObject({ account_id: id.optional(), account: z.looseObject({ id }).optional() }),
})
// Through a buffer, half of a surrogate pair becomes a replacement mark, which PostgreSQL can store.
const clean = (text: string) => Buffer.from(text.replace(/\0/g, "")).toString("utf8").trim()
const text = (max: number) => z.string().max(max).transform(clean)

export type LiveMessage = {
  key: string; origin: "customer" | "phone"; phone: string; name: string; kind: "text" | "location" | "audio" | "other"
  body: string; point: { lat: number; lng: number } | null
}
export type DeliveryState = "sent" | "delivered" | "read" | "failed" | "held"
export type LiveEvent = { key: string; kind: string; at: Date } & (
  | { type: "message"; message: LiveMessage }
  | { type: "status"; state: DeliveryState; providerId: string; reference: string; phone: string; problem: string }
  | { type: "optOut"; phone: string }
  | { type: "account"; state: "active" | "disconnected" | "token" | "restricted" | "alert" | "quality" | "other"; detail: string })

const digest = (parts: string[]) => createHash("sha256").update(JSON.stringify(parts)).digest("hex")
export const messageKey = (keys: Pick<LiveKeys, "profile" | "account">, messageId: string) => "wa:" + digest([keys.profile, keys.account, messageId])

const labels: Record<string, string> = { audio: "Áudio", image: "Foto", video: "Vídeo", document: "Documento", sticker: "Figurinha", contacts: "Contato", location: "Localização" }
/** Only text and a location can be read. Everything else becomes its name, with whatever was written under it. */
function content(type: string, message: Record<string, unknown>): Pick<LiveMessage, "kind" | "body" | "point"> | null {
  const part = z.looseObject({}).safeParse(message[type]).data ?? {}
  if (type === "text") {
    const body = text(4096).safeParse(part.body).data
    return body ? { kind: "text", body, point: null } : null
  }
  if (type === "interactive" || type === "button") {
    const reply = z.object({ button_reply: z.object({ title: text(200) }).optional(), list_reply: z.object({ title: text(200) }).optional(), text: text(200).optional() }).safeParse(part).data
    const body = reply?.button_reply?.title ?? reply?.list_reply?.title ?? reply?.text
    return body ? { kind: "text", body, point: null } : null
  }
  if (type === "location") {
    const point = z.object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180) }).safeParse(part).data
    return { kind: point ? "location" : "other", body: labels.location, point: point ? { lat: point.latitude, lng: point.longitude } : null }
  }
  // A reaction asks for nothing.
  if (type === "reaction") return null
  const caption = text(1024).safeParse(part.caption).data
  return { kind: type === "audio" ? "audio" : "other", body: (labels[type] ?? "Mensagem que o Primos não lê") + (caption ? " · " + caption : ""), point: null }
}

const states = { "message.sent": "sent", "message.delivered": "delivered", "message.read": "read", "message.failed": "failed", "message.held": "held" } as const
const bad = new Set(["restricted", "violation", "banned", "scheduled_for_disable"])

/**
 * Checks the signature over the raw body, the profile, the account and the number, then reads what Primos uses. Null for
 * everything it does not use: refusing those would make the provider end the webhook. Runs on the relay before anything
 * is stored, and again on the restaurant's computer.
 */
export function liveEvent(keys: LiveKeys, bytes: Buffer, signature: string, now = Date.now()): LiveEvent | null {
  const expected = createHmac("sha256", keys.ACTION_WEBHOOK_SECRET).update(bytes).digest()
  if (!/^[a-f0-9]{64}$/i.test(signature) || !timingSafeEqual(expected, Buffer.from(signature, "hex"))) forbidden()
  const raw = decodeJson(bytes)
  if (z.object({ event: z.literal("webhook.test") }).safeParse(raw).success) return null
  const { id: eventId, event, timestamp, profiles, data } = parse(envelope, raw)
  if ((data.account_id ?? data.account?.id) !== keys.account || !profiles.some(p => p.id === keys.profile)) forbidden()
  const at = new Date(timestamp), key = digest([keys.profile, keys.account, eventId]), base = { key, kind: event, at }
  // A signed body stays valid for ever. An old one is a replay, or too late to answer.
  if (+at < now - eventAge || +at > now + 300_000) return null
  const allowed = (number: string) => !keys.phones || keys.phones.has(number)
  if (event === "message.received" || event === "message.echo") {
    const incoming = event === "message.received"
    const read = z.looseObject({ message_id: id, type: z.string().max(40), group_id: z.unknown().optional(), message: z.looseObject({}),
      contact: z.looseObject({ name: z.string().nullish(), phone: z.string().nullish() }).nullish() }).safeParse(data)
    const number = phone.safeParse(incoming ? data.from : data.to)
    if (!read.success || !number.success || !allowed(number.data)) return null
    const { message_id, type, message, contact, group_id } = read.data, digits = number.data.slice(1)
    // Meta's own copy repeats the person. Never act on a group, or when the two disagree about who it is.
    const inner = message[incoming ? "from" : "to"]
    if (group_id != null || message.group_id != null || (inner != null && inner !== digits && inner !== number.data)
      || (contact?.phone != null && contact.phone !== number.data && contact.phone !== digits)) return null
    const found = content(type, message)
    if (!found) return null
    const name = clean(contact?.name ?? "").replace(/[\p{Cc}\p{Cf}]+/gu, " ").replace(/\s+/g, " ").slice(0, 60)
    return { ...base, type: "message", message: { ...found, key: messageKey(keys, message_id), origin: incoming ? "customer" : "phone", phone: number.data, name } }
  }
  if (event in states) {
    const read = z.looseObject({ message_id: id, reference: z.string().max(200).nullish(), recipient: phone,
      errors: z.array(z.looseObject({ code: z.union([z.number(), z.string().max(40)]).optional() })).nullish() }).safeParse(data).data
    if (!read || !allowed(read.recipient)) return null
    const code = read.errors?.[0]?.code
    return { ...base, type: "status", state: states[event as keyof typeof states], providerId: read.message_id, reference: read.reference ?? "", phone: read.recipient,
      problem: event === "message.failed" ? "Recusada pelo WhatsApp" + (code === undefined ? "" : " (" + code + ")") : "" }
  }
  if (event === "contact.opted_out") {
    // The provider's guide does not show this body, so both likely places are read.
    const number = phone.safeParse(data.phone ?? z.looseObject({ phone: z.string() }).safeParse(data.contact).data?.phone)
    return number.success && allowed(number.data) ? { ...base, type: "optOut", phone: number.data } : null
  }
  const word = (value: unknown) => z.string().regex(/^[\w ]{1,48}$/).safeParse(value).data ?? ""
  if (event === "account.connected") return { ...base, type: "account", state: "active", detail: "" }
  if (event === "account.disconnected") return { ...base, type: "account", state: "disconnected", detail: word(data.reason) }
  if (event === "account.token_expired") return { ...base, type: "account", state: "token", detail: word(data.reason) }
  if (event === "whatsapp.account.quality_updated") return { ...base, type: "account", state: "quality", detail: word(data.quality_rating) }
  if (event === "whatsapp.account.alert_received") return { ...base, type: "account", state: "alert", detail: word(z.looseObject({}).safeParse(data.alert).data?.severity) }
  if (event === "whatsapp.account.status_updated") {
    const state = word(data.state)
    return { ...base, type: "account", state: bad.has(state) ? "restricted" : state === "reinstated" ? "active" : "other", detail: state }
  }
  return null
}
