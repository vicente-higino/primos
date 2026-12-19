import type { Point } from "./areas.ts"

export type AddressMatch = {
  // order: learned from an earlier delivery whose pin staff confirmed. google: online fallback.
  source?: "estimate" | "entrance" | "staff" | "order" | "google" | "ambiguous"
  label?: string
  /** From Google or an earlier order to this number, when known. */
  cep?: string
  id: number; street: string; district: string; city: string; number: string; point: Point
}
// Street identity survives map imports. Numeric index IDs can change.
export type Street = Pick<AddressMatch, "street" | "city" | "district">
export function numberKey(value: string) {
  return value.trim().toUpperCase().replace(/\s+/g,"").replace(/^(SN|S\/N|SEMN[ÚU]MERO)$/, "S/N")
}
export type AddressDraft = {
  text: string; number: string; extra: string; match?: Street
  pending?: "reverse" | "number"; review?: string
  entrances?: AddressMatch[]
  correctionLabel?: string
  label?: string
  cep?: string
}
export type AddressRequest =
  | { action: "search"; query: string; number?: string }
  | { action: "reverse"; point: Point }
  | { action: "number"; match: Street; number: string; cep?: string }

/** Formats typed digits as a CEP, 00000-000. */
export function cepText(value: string) {
  const digits = value.replace(/\D/g, "").slice(0, 8)
  return digits.length > 5 ? digits.slice(0, 5) + "-" + digits.slice(5) : digits
}
export const cepPattern = /^\d{5}-\d{3}$/
const cepSuffix = /,\s*CEP\s*(\d{5}-?\d{3})\s*$/i
export function withoutCep(address: string) {
  return address.replace(cepSuffix, "")
}

export function addressText(match: Street, number: string, extra: string, cep = "") {
  const locality = [match.district, match.city].filter(Boolean).join(" · ")
  return [match.street, number.trim(), extra.trim(), locality, cep && "CEP " + cep].filter(Boolean).join(", ")
}

export function savedDraft(text: string, point?: Point): AddressDraft {
  // The CEP closes the saved text. Older addresses have none.
  const cep = text.match(cepSuffix)?.[1]
  const address = withoutCep(text)
  const raw: AddressDraft = { text: address, number: "", extra: "", ...(cep ? { cep: cepText(cep) } : {}) }
  if (!point) return raw
  const parts = address.split(", ")
  const [district, city] = parts.pop()?.split(" · ") ?? []
  const street = parts.shift()
  if (!street || !district || !city) return raw
  const number = /^(\d+[\w-]*|S\/N)$/i.test(parts[0] ?? "") ? parts.shift()! : ""
  const extra = parts.join(", ")
  const match = { street, district, city }
  return addressText(match, number, extra) === address ? { ...raw, text: street, number, extra, match } : raw
}
