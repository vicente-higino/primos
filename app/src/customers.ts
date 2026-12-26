import type { Point } from "./areas.ts"
import { withoutCep } from "./addresses.ts"
import { normalize } from "./search.ts"

/** A saved delivery address. The map point stays on the restaurant network with the rest of the profile. */
export type Address = { label: string; address: string; reference: string; point?: Point; archived?: boolean } & Partial<Record<typeof addressDetails[number], string>>
/** Optional parts of an address, filled in Clientes. The order uses `address`, which holds the whole text. */
export const addressDetails = ["street", "number", "complement", "district", "city", "state", "cep", "instructions", "areaId"] as const
export const addressLimit = 200
export type Customer = { id: number; version: number; name: string; phone: string; addresses: Address[]
  /** Staff should read the notes before selling. Never a block. */
  restricted?: boolean }
export type ProfileInput = Omit<Customer,"id"|"version"> & { id?: number; version?: number
  /** Someone else at a number that already has a profile, as staff confirmed. */
  shared?: boolean }
export type SearchResult = { customers: Customer[]; more: boolean }
/** Saving from the order form: create the profile, add the typed address, or refresh a saved one. */
export type RememberMode = "new" | "add" | "update"

export function phoneKey(phone: string) {
  const digits = phone.replace(/\D/g,"")
  return /^55\d{10,11}$/.test(digits) ? digits.slice(2) : digits
}

/** Phone with area code, the only form that is looked up and saved from the order form. */
export function fullPhone(phone: string) {
  return /^\d{10,11}$/.test(phoneKey(phone))
}

// Adding a CEP later refreshes the same saved address rather than adding another.
export function sameAddress(a: string, b: string) {
  const key = (text: string) => normalize(withoutCep(text)).replace(/[\s,.-]+/g, " ").trim()
  return key(a) === key(b)
}

function samePoint(a?: Point, b?: Point) {
  return a?.lat === b?.lat && a?.lng === b?.lng
}

function validPoint(point: unknown) {
  if (point === undefined) return true
  if (!point || typeof point !== "object") return false
  const { lat, lng } = point as Point
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180
}

/** The suggested name for a new address, unique within the profile. */
export function nextLabel(addresses: Address[]) {
  const used = new Set(addresses.map(a => a.label.trim().toLowerCase()))
  for (const label of ["Casa", "Trabalho"]) if (!used.has(label.toLowerCase())) return label
  let n = addresses.length + 1
  while (used.has(`endereço ${n}`)) n++
  return `Endereço ${n}`
}

export function savedAddress(profile: Customer | undefined, address: string) {
  return profile?.addresses.find(a => sameAddress(a.address, address))
}

/** What saving would do for this delivery, or null when there is nothing to save. */
export function rememberMode(profile: Customer | undefined, delivery: { phone: string; address: string; reference: string; point?: Point },
  match: Customer | null | undefined): RememberMode | null {
  if (delivery.address.trim().length < 4) return null
  if (!profile) return match === null && fullPhone(delivery.phone) ? "new" : null
  const saved = savedAddress(profile, delivery.address)
  if (!saved) return profile.addresses.length < addressLimit ? "add" : null
  return saved.reference !== delivery.reference.trim() || (!!delivery.point && !samePoint(saved.point, delivery.point)) ? "update" : null
}

export function profileIssue(profile: ProfileInput) {
  if (typeof profile.name !== "string" || !profile.name.trim() || profile.name.length > 120) return "Confira o nome do cliente."
  if (typeof profile.phone !== "string" || !/^[+()\d -]{8,24}$/.test(profile.phone) || !/^\d{8,11}$/.test(phoneKey(profile.phone)))
    return "Confira o telefone com DDD."
  if (!Array.isArray(profile.addresses) || profile.addresses.length > addressLimit) return `Cadastre até ${addressLimit} endereços.`
  const labels = new Set<string>()
  for (const a of profile.addresses) {
    if (!a || typeof a.label !== "string" || !a.label.trim() || a.label.length > 40 || labels.has(a.label.trim().toLowerCase()))
      return "Dê um nome diferente a cada endereço."
    labels.add(a.label.trim().toLowerCase())
    if (typeof a.address !== "string" || a.address.trim().length < 4 || a.address.length > 240 ||
        typeof a.reference !== "string" || a.reference.length > 160 || addressDetails.some(key => a[key] !== undefined && (typeof a[key] !== "string" || a[key].length > 240)) || !validPoint(a.point)) return "Confira o endereço e a referência."
  }
  return ""
}

/** The usual address names that no other address of the customer has. `index` is the one being named. */
export const freeLabels = (addresses: readonly { label: string }[], index: number | null) => ["Casa", "Trabalho"]
  .filter(name => !addresses.some((a, i) => i !== index && a.label.trim().toLowerCase() === name.toLowerCase())).map(name => [name, name] as const)
