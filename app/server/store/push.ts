import { createCipheriv, createECDH, createPrivateKey, hkdfSync, randomBytes, sign, type KeyObject } from "node:crypto"
import { readSettingsKey } from "../settings.ts"
import { publicOrigin } from "./origin.ts"

/*
 * Web Push: a message to a browser through the push service of its maker. RFC 8030 (delivery), 8291 (encryption) and 8292
 * (VAPID). The service sees where and when, never the text. It needs no account and no key from the owner.
 */
export type Subscription = { endpoint: string; p256dh: string; auth: string }

/**
 * Push services of the browsers. The address comes from the customer's page and this computer sends to it, so any other host
 * is refused. Apple and Microsoft document these domains for this use; Mozilla and Google document one host each.
 */
const services = /^(fcm\.googleapis\.com|([a-z\d-]+\.)*push\.services\.mozilla\.com|([a-z\d-]+\.)+push\.apple\.com|([a-z\d-]+\.)+notify\.windows\.com)$/
/** The address as it will be used, or null when it is not one of a known push service. */
export function pushAddress(endpoint: string) {
  let url
  try { url = new URL(endpoint) } catch { return null }
  return url.protocol === "https:" && !url.username && !url.password && !url.port && !url.hash && services.test(url.hostname) ? url.href : null
}

type Keys = { open: Buffer; secret: KeyObject }
let kept: { root: string; keys: Keys } | undefined
/**
 * This restaurant's signature towards the push services, made from the key file that already protects the settings. Nothing
 * more to keep, copy or restore. On another computer it is another one, and pages subscribe again by themselves.
 */
export function pushKeys(): Keys | null {
  let root
  try { root = readSettingsKey() } catch { return null }
  if (!root) return null
  if (kept?.root === root.toString("hex")) return kept.keys
  const pair = createECDH("prime256v1"), d = Buffer.from(hkdfSync("sha256", root, "", "primos store web push", 32))
  pair.setPrivateKey(d)
  const open = pair.getPublicKey(), text = (part: Buffer) => part.toString("base64url")
  const keys = { open, secret: createPrivateKey({ format: "jwk", key: { kty: "EC", crv: "P-256", d: text(d), x: text(open.subarray(1, 33)), y: text(open.subarray(33)) } }) }
  kept = { root: root.toString("hex"), keys }
  tokens.clear()
  return keys
}

/** RFC 8291, one record. The last two arguments are only for the example of the standard. */
export function encrypt(text: string, { p256dh, auth }: Pick<Subscription, "p256dh" | "auth">, salt = randomBytes(16), own?: Buffer) {
  const pair = createECDH("prime256v1"), browser = Buffer.from(p256dh, "base64url")
  if (own) pair.setPrivateKey(own); else pair.generateKeys()
  const mine = pair.getPublicKey(), derive = (key: Buffer, with_: Buffer, info: Buffer | string, size: number) => Buffer.from(hkdfSync("sha256", key, with_, info, size))
  const shared = derive(pair.computeSecret(browser), Buffer.from(auth, "base64url"), Buffer.concat([Buffer.from("WebPush: info\0"), browser, mine]), 32)
  const cipher = createCipheriv("aes-128-gcm", derive(shared, salt, "Content-Encoding: aes128gcm\0", 16), derive(shared, salt, "Content-Encoding: nonce\0", 12))
  const size = Buffer.alloc(5); size.writeUInt32BE(4096); size[4] = mine.length
  // 2 marks the last record.
  return Buffer.concat([salt, size, mine, cipher.update(text, "utf8"), cipher.update(Buffer.from([2])), cipher.final(), cipher.getAuthTag()])
}

const tokens = new Map<string, { value: string; until: number }>()
/** Lasts 12 hours and is used for six: Apple asks not to renew it more than once an hour. */
function token(audience: string, keys: Keys, now: number) {
  const contact = publicOrigin() || "https://localhost", found = tokens.get(audience + " " + contact)
  if (found && found.until > now) return found.value
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url")
  const body = part({ typ: "JWT", alg: "ES256" }) + "." + part({ aud: audience, exp: Math.floor(now / 1000) + 12 * 3_600, sub: contact })
  const value = body + "." + sign("sha256", Buffer.from(body), { key: keys.secret, dsaEncoding: "ieee-p1363" }).toString("base64url")
  tokens.set(audience + " " + contact, { value, until: now + 6 * 3_600_000 })
  return value
}

/** Tests talk to a stand-in on this computer, and never to a push service. The demo opened by hand may. */
const address = (endpoint: string) => process.env.PRIMOS_TEST === "1" && process.env.PRIMOS_STORE_DEMO !== "1" ? (process.env.PRIMOS_PUSH_URL ?? "http://127.0.0.1:9") + new URL(endpoint).pathname : endpoint

/** `gone`: this browser will never receive it. `later`: worth another try. */
export type Sent = "ok" | "gone" | "later"
/** `topic`: a newer message replaces one with the same topic that has not arrived yet. */
export async function push(to: Subscription, text: string, topic: string, seconds: number): Promise<Sent> {
  const keys = pushKeys(), endpoint = pushAddress(to.endpoint)
  if (!keys || !endpoint) return "gone"
  let body
  try { body = encrypt(text, to) } catch { return "gone" }
  try {
    const response = await fetch(address(endpoint), { method: "POST", redirect: "manual", signal: AbortSignal.timeout(10_000), body,
      headers: { authorization: `vapid t=${token(new URL(endpoint).origin, keys, Date.now())}, k=${keys.open.toString("base64url")}`, "content-encoding": "aes128gcm", "content-type": "application/octet-stream", ttl: String(seconds), urgency: "high", topic } })
    await response.body?.cancel()
    if (response.ok) return "ok"
    // Expired and unknown addresses are everyday. Anything else is worth a line, without the address.
    if (response.status !== 404 && response.status !== 410) console.error("Store push:", new URL(endpoint).hostname, response.status)
    return response.status === 429 || response.status >= 500 ? "later" : "gone"
  } catch { return "later" }
}
