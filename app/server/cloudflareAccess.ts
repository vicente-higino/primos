import { createPublicKey, verify, type KeyObject, type webcrypto } from "node:crypto"
import { z } from "zod"

/*
 * Cloudflare Access asks for a code sent by e-mail before it lets a visitor through, and signs who it let in. The
 * signature is checked here, so a door behind it stays shut if that page is removed, misconfigured or belongs to
 * another account.
 */
const authority = (team: string) => "https://" + team
const keysAddress = (team: string) => (process.env.PRIMOS_ACCESS_URL ?? authority(team)) + "/cdn-cgi/access/certs"

const keysShape = z.object({ keys: z.array(z.looseObject({ kid: z.string(), kty: z.literal("RSA") })) })
const headerShape = z.object({ alg: z.literal("RS256"), kid: z.string() })
// Without an e-mail it is a machine's token, never a person.
const claimsShape = z.object({ iss: z.string(), aud: z.union([z.string(), z.array(z.string())]), exp: z.number(), nbf: z.number().optional(), email: z.string().min(3) })

let kept: { team: string; at: number; keys: Map<string, KeyObject> } | undefined
let asking: Promise<void> | undefined
let askedAt = 0
async function refresh(team: string) {
  askedAt = Date.now()
  const response = await fetch(keysAddress(team), { signal: AbortSignal.timeout(10_000), redirect: "error" })
  if (!response.ok) throw new Error("Access keys: " + response.status)
  const { keys } = keysShape.parse(await response.json())
  kept = { team, at: Date.now(), keys: new Map(keys.map(key => [key.kid, createPublicKey({ key: key as webcrypto.JsonWebKey, format: "jwk" })])) }
}
/** Cloudflare changes its keys every few weeks. An unknown one is looked up, but strangers cannot make that happen often. */
async function keyOf(team: string, kid: string) {
  const current = () => kept?.team === team ? kept : undefined
  const stale = !current() || Date.now() - current()!.at > 6 * 3600_000 || !current()!.keys.has(kid)
  if (stale && (kept?.team !== team || Date.now() - askedAt > 30_000))
    await (asking ??= refresh(team).finally(() => { asking = undefined })).catch(error => console.error("Access:", error instanceof Error ? error.message : error))
  return current()?.keys.get(kid)
}

const read = (part: string): unknown => JSON.parse(Buffer.from(part, "base64url").toString("utf8"))

/** Who Cloudflare let in and until when, in milliseconds. Null for anything it did not sign for this address. */
export async function visitor(token: string | undefined, team: string, audience: string): Promise<{ email: string; until: number } | null> {
  const parts = token?.split(".") ?? []
  if (parts.length !== 3 || token!.length > 8192) return null
  try {
    const { kid } = headerShape.parse(read(parts[0]))
    const key = await keyOf(team, kid)
    if (!key || !verify("RSA-SHA256", Buffer.from(parts[0] + "." + parts[1]), key, Buffer.from(parts[2], "base64url"))) return null
    const { iss, aud, exp, nbf, email } = claimsShape.parse(read(parts[1])), now = Date.now() / 1000
    if (iss !== authority(team) || ![aud].flat().includes(audience) || exp <= now || (nbf ?? 0) > now + 60) return null
    return { email, until: exp * 1000 }
  } catch { return null }
}
