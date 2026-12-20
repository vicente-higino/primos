import { createHash, randomInt, timingSafeEqual } from "node:crypto"

const digest = (value: string) => createHash("sha256").update(value).digest()

export function newPairingCode() {
  return String(randomInt(0, 100_000_000)).padStart(8, "0")
}

/** The server session's pairing code. Gestão can replace it without restarting the API. */
export function pairingCode(initial: string) {
  let code = initial
  let hash = digest(initial)
  return {
    current: () => code,
    matches: (input: string) => timingSafeEqual(digest(input), hash),
    rotate() {
      code = newPairingCode()
      hash = digest(code)
      return code
    },
  }
}

export type PairingCode = ReturnType<typeof pairingCode>
