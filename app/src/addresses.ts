import type { Point } from "./areas.ts"

export type AddressMatch = {
  id: number; street: string; district: string; city: string; number: string; point: Point
}
export type AddressRequest =
  | { action: "search"; query: string; number?: string }
  | { action: "reverse"; point: Point }
  | { action: "number"; id: number; number: string }

export function addressText(match: AddressMatch, number: string, extra: string) {
  const locality = [match.district, match.city].filter(Boolean).join(" · ")
  return [match.street, number.trim(), extra.trim(), locality].filter(Boolean).join(", ")
}
