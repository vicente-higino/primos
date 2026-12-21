import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto"
import { verifiedEvent, type RelaySettings } from "../http/actionConnect.ts"

export function seal(config: RelaySettings, key: string, body: Buffer, signature: string) {
  const nonce = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", Buffer.from(config.WA_RELAY_KEY, "hex"), nonce)
  cipher.setAAD(Buffer.from(key))
  const encrypted = Buffer.concat([cipher.update(Buffer.from(signature, "hex")), cipher.update(body), cipher.final()])
  return Buffer.concat([nonce, cipher.getAuthTag(), encrypted])
}

export function openPacket(config: RelaySettings, key: string, payload: Buffer) {
  const decipher = createDecipheriv("aes-256-gcm", Buffer.from(config.WA_RELAY_KEY, "hex"), payload.subarray(0, 12))
  decipher.setAAD(Buffer.from(key))
  decipher.setAuthTag(payload.subarray(12, 28))
  const plain = Buffer.concat([decipher.update(payload.subarray(28)), decipher.final()])
  const event = verifiedEvent(config, plain.subarray(32), plain.subarray(0, 32).toString("hex"))
  if (!event || event.key !== key) throw new Error("Evento fora do escopo.")
  return event
}
