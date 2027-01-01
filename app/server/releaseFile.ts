import { createPublicKey, verify, type KeyObject } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { z } from "zod"

/*
 * The signed description of a published version, latest.json. scripts/release.ts signs it on a computer without a
 * database, so nothing here may import db.ts, not even through another file.
 */
const sizeLimit = 1_000_000_000

export class UpdateError extends Error {}

const releaseShape = z.object({
  version: z.string().regex(/^\d+\.\d+\.\d+$/), file: z.string().regex(/^\w+-Setup-[\d.]+\.exe$/),
  size: z.number().int().positive().max(sizeLimit), sha256: z.string().regex(/^[0-9a-f]{64}$/), notes: z.string().max(5000),
  changes: z.object({ index: z.string().regex(/^\w+-Files-[\d.]+\.idx$/), pack: z.string().regex(/^\w+-Files-[\d.]+\.bin$/), indexSha256: z.string().regex(/^[0-9a-f]{64}$/) }).optional(),
})
export type Release = z.infer<typeof releaseShape>

/** The public half of the release key. The package keeps it beside the app; without it there are no updates. */
export function readReleaseKey(file: string): KeyObject | null {
  if (!existsSync(file)) return null
  const xml = readFileSync(file, "utf8")
  const part = (name: string) => Buffer.from(new RegExp(`<${name}>([^<]+)</${name}>`).exec(xml)?.[1] ?? "", "base64").toString("base64url")
  return createPublicKey({ key: { kty: "RSA", n: part("Modulus"), e: part("Exponent") }, format: "jwk" })
}

export function openRelease(manifest: Buffer, signature: string, key: KeyObject): Release {
  if (!verify("sha256", manifest, key, Buffer.from(signature.trim(), "base64"))) throw new UpdateError("A versão publicada não tem uma assinatura válida.")
  return releaseShape.parse(JSON.parse(manifest.toString("utf8")))
}
