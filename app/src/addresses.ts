import type { Point } from "./areas.ts"

export type AddressMatch = {
  source?: "estimate" | "entrance" | "staff" | "ambiguous"
  label?: string
  id: number; street: string; district: string; city: string; number: string; point: Point
}
// Transient form state survives tab switches. Only the formatted address and
// reviewed coordinates are accepted by the server.
export type Street = Pick<AddressMatch, "street" | "city" | "district">
export function numberKey(value: string) {
  return value.trim().toUpperCase().replace(/\s+/g,"").replace(/^(SN|S\/N|SEMN[ÚU]MERO)$/, "S/N")
}
export type AddressDraft = {
  text: string; number: string; extra: string; match?: Street
  pending?: "reverse" | "number"; review?: string
  entrances?: AddressMatch[]
  label?: string
}
export type AddressRequest =
  | { action: "search"; query: string; number?: string }
  | { action: "reverse"; point: Point }
  | { action: "number"; match: Street; number: string }

export function addressText(match: Street, number: string, extra: string) {
  const locality = [match.district, match.city].filter(Boolean).join(" · ")
  return [match.street, number.trim(), extra.trim(), locality].filter(Boolean).join(", ")
}

export function savedDraft(address: string, point?: Point): AddressDraft {
  const raw = { text: address, number: "", extra: "" }
  if (!point) return raw
  const parts = address.split(", ")
  const [district, city] = parts.pop()?.split(" · ") ?? []
  const street = parts.shift()
  if (!street || !district || !city) return raw
  const number = /^(\d+[\w-]*|S\/N)$/i.test(parts[0] ?? "") ? parts.shift()! : ""
  const extra = parts.join(", ")
  const match = { street, district, city }
  return addressText(match, number, extra) === address ? { text: street, number, extra, match } : raw
}
