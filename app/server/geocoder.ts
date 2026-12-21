import { cepPattern, cepText, numberKey, type AddressMatch } from "../src/addresses.ts"
import type { Point } from "../src/areas.ts"
import { normalize } from "../src/search.ts"
import { settingFields } from "../src/settings.ts"
import { db } from "./db.ts"
import { settingValues } from "./settings.ts"

/*
 * Optional online fallback for house numbers missing from the offline index (owner decision,
 * 2026-12-19). Off unless a key is saved in Gestão → Integrações. Sends only street, number, district,
 * city and CEP, or for a map tap the tapped point alone (owner request, 2026-12-20): never
 * names, phones or order data. The owner accepted that storing these
 * coordinates and showing them on the OpenStreetMap tiles goes against Google's terms.
 */
// Read at lookup time, so a saved key or limit applies at once. Test databases never go online.
async function googleAccess() {
  if (process.env.PRIMOS_TEST === "1") return
  const values = await settingValues()
  const key = values.GOOGLE_MAPS_API_KEY
  const limit = Number(values.GOOGLE_GEOCODER_DAILY_LIMIT ?? settingFields.GOOGLE_GEOCODER_DAILY_LIMIT.initial)
  return key ? { key, limit } : undefined
}
type GoogleAccess = NonNullable<Awaited<ReturnType<typeof googleAccess>>>
let day = ""
let used = 0
// Answers kept in memory for a day, so retyping a number or a repeat order asks Google once.
// Network failures are not kept. Bounded so a long-running API cannot grow without limit.
type Answer = { point: Point; cep?: string; number?: string } | undefined
const answers = new Map<string, { at: number; answer: Answer }>()
const answerTtl = 24 * 60 * 60 * 1000
const answerLimit = 500

/*
 * Managers can switch the lookup off in Entregas → Áreas without removing the key.
 * The switch lives in the audit log: the newest event with this action decides ("ligada" or
 * "desligada"), so every change is recorded and no schema change is needed. On by default.
 */
export const switchAction = "Busca de endereço no Google"
let switchedOn: boolean | undefined
async function lookupEnabled() {
  if (switchedOn === undefined) {
    const last = await db.managementEvent.findFirst({ where: { action: switchAction }, orderBy: { id: "desc" }, select: { detail: true } })
    switchedOn = last?.detail !== "desligada"
  }
  return switchedOn
}
export type OnlineLookup = { configured: boolean; enabled: boolean }
export async function onlineLookup(): Promise<OnlineLookup> {
  return { configured: !!await googleAccess(), enabled: await lookupEnabled() }
}
export async function setOnlineLookup(enabled: boolean, actor: string, deviceId: string) {
  await db.managementEvent.create({ data: { actor, deviceId, action: switchAction, target: "Endereços",
    detail: enabled ? "ligada" : "desligada" } })
  switchedOn = enabled
  return onlineLookup()
}

type Component = { long_name: string; short_name: string; types: string[] }
type Result = {
  address_components: Component[]
  geometry: { location: Point; location_type: string }
}

const words = (text: string) => normalize(text).replace(/[^a-z0-9]+/g, " ").trim()

/** True when the index has no exact position for a real house number, only the street or an estimate. */
function missing(row: AddressMatch, number: string) {
  const wanted = numberKey(number)
  if (!/^\d/.test(wanted)) return false
  return row.source === "estimate" || (!row.source && numberKey(row.number) !== wanted)
}

function usable(result: Result, row: AddressMatch, number: string) {
  if (!["ROOFTOP", "RANGE_INTERPOLATED"].includes(result.geometry.location_type)) return false
  const part = (type: string) => result.address_components.find(c => c.types.includes(type))?.long_name ?? ""
  if (numberKey(part("street_number")) !== numberKey(number)) return false
  const route = words(part("route")), street = words(row.street)
  if (!route || !(route.includes(street) || street.includes(route))) return false
  // Same neighbourhood of the map: reject a namesake street in another city.
  const { lat, lng } = result.geometry.location
  return Math.hypot((lng - row.point.lng) * 111 * Math.cos(lat * Math.PI / 180), (lat - row.point.lat) * 111) < 3
}

/** Asks Google once per cache key, within the daily cap. Undefined: not found, offline, or over the cap. */
async function ask({ key, limit }: GoogleAccess, cacheKey: string, query: Record<string, string>,
  pick: (results: Result[]) => Answer): Promise<Answer> {
  const kept = answers.get(cacheKey)
  if (kept && Date.now() - kept.at < answerTtl) return kept.answer
  answers.delete(cacheKey)
  const today = new Date().toISOString().slice(0, 10)
  if (today !== day) { day = today; used = 0 }
  if (used >= limit) return
  used++
  const keep = (answer: Answer) => {
    if (answers.size >= answerLimit) answers.delete(answers.keys().next().value!)
    answers.set(cacheKey, { at: Date.now(), answer })
    return answer
  }
  const url = new URL("https://maps.googleapis.com/maps/api/geocode/json")
  url.search = new URLSearchParams({ ...query, language: "pt-BR", key }).toString()
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(4000) })
    const body = response.ok ? await response.json() as { status?: string; results?: Result[] } : undefined
    if (body?.status !== "OK" && body?.status !== "ZERO_RESULTS") {
      console.warn("Google geocoder unavailable:", body?.status ?? response.status)
      return
    }
    return keep(pick(body.results ?? []))
  } catch {
    // Offline or slow: staff keep the local result and can place the pin by hand.
    console.warn("Google geocoder unreachable")
  }
}

const part = (result: Result, type: string) =>
  result.address_components.find(c => c.types.includes(type))?.long_name ?? ""
function postalCode(result: Result) {
  const postal = cepText(part(result, "postal_code"))
  return cepPattern.test(postal) ? { cep: postal } : {}
}

function geocode(google: GoogleAccess, row: AddressMatch, number: string, cep?: string) {
  const address = [row.street + ", " + number.trim(), row.district, row.city, cep].filter(Boolean).join(" - ")
  // The street point is part of the key, since the distance check depends on it.
  const cacheKey = address + "|" + row.point.lat + "," + row.point.lng
  return ask(google, cacheKey, { address, components: "country:BR", region: "br" }, results => {
    const found = results.find(result => usable(result, row, number))
    return found && { point: { lat: found.geometry.location.lat, lng: found.geometry.location.lng }, ...postalCode(found) }
  })
}

/**
 * Fills what local data lacks for the first row: Google's position for a missing or estimated
 * number, and the CEP when neither staff nor an earlier order gave one. A known local position stays.
 */
export async function withGoogle(rows: AddressMatch[], number: string, cep?: string) {
  const [first] = rows
  const google = first && await googleAccess()
  if (!google || !await lookupEnabled()) return rows
  const needPoint = missing(first, number)
  const needCep = !cep && !first.cep && /^\d/.test(numberKey(number))
  if (!needPoint && !needCep) return rows
  const found = await geocode(google, first, number, cep)
  if (!found) return rows
  const row: AddressMatch = needPoint
    ? { ...first, number: number.trim(), point: found.point, source: "google", label: undefined, cep: found.cep }
    : { ...first, cep: first.cep ?? found.cep }
  return [row, ...rows.slice(1)]
}

/** Metres between two points, close enough within a few hundred metres. */
const metres = (a: Point, b: Point) =>
  Math.hypot((a.lng - b.lng) * 111320 * Math.cos(a.lat * Math.PI / 180), (a.lat - b.lat) * 111320)

/**
 * Map tap: when the index has only the street at the tapped point (no tagged house within 15 m),
 * asks Google for the nearest house number on that same street. The pin stays where staff tapped;
 * only the number and a missing CEP come from Google, so the number is approximate.
 */
export async function reverseWithGoogle(rows: AddressMatch[] | null, point: Point) {
  const road = rows?.[0]
  if (!rows || !road || road.number) return rows
  const google = await googleAccess()
  if (!google || !await lookupEnabled()) return rows
  // About 1 m, so taps on the same spot ask once.
  const latlng = point.lat.toFixed(5) + "," + point.lng.toFixed(5)
  const street = words(road.street)
  const found = await ask(google, "reverse|" + latlng + "|" + street, {
    latlng, result_type: "street_address|premise", location_type: "ROOFTOP|RANGE_INTERPOLATED",
  }, results => {
    for (const result of results) {
      const number = part(result, "street_number").trim(), route = words(part(result, "route"))
      // Same street as the local map and a door near the tap, never a number from another block.
      if (!/^\d/.test(numberKey(number)) || !route || !(route.includes(street) || street.includes(route))) continue
      if (metres(point, result.geometry.location) > 60) continue
      return { point, number, ...postalCode(result) }
    }
  })
  if (!found?.number) return rows
  return [{ ...road, number: found.number, source: "google" as const, cep: road.cep ?? found.cep }, ...rows.slice(1)]
}
