import { cepPattern, cepText, numberKey, type AddressMatch } from "../src/addresses.ts"
import type { Point } from "../src/areas.ts"
import { normalize } from "../src/search.ts"
import { db } from "./db.ts"

/*
 * Optional online fallback for house numbers missing from the offline index (owner decision,
 * 2026-12-19). Off unless GOOGLE_MAPS_API_KEY is set. Sends only street, number, district,
 * city and CEP: never names, phones, order data or pins. The owner accepted that storing these
 * coordinates and showing them on the OpenStreetMap tiles goes against Google's terms.
 */
// Read at lookup time: app/.env may be loaded after this module.
const apiKey = () => process.env.GOOGLE_MAPS_API_KEY?.trim()
const dailyLimit = () => Number(process.env.GOOGLE_GEOCODER_DAILY_LIMIT) || 300
let day = ""
let used = 0
// Answers kept in memory for a day, so retyping a number or a repeat order asks Google once.
// Network failures are not kept. Bounded so a long-running API cannot grow without limit.
type Answer = { point: Point; cep?: string } | undefined
const answers = new Map<string, { at: number; answer: Answer }>()
const answerTtl = 24 * 60 * 60 * 1000
const answerLimit = 500

/*
 * Managers can switch the lookup off in Gestão → Áreas de entrega without removing the key.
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
  return { configured: !!apiKey(), enabled: await lookupEnabled() }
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

async function geocode(key: string, row: AddressMatch, number: string, cep?: string): Promise<Answer> {
  const address = [row.street + ", " + number.trim(), row.district, row.city, cep].filter(Boolean).join(" - ")
  // The street point is part of the key, since the distance check depends on it.
  const cacheKey = address + "|" + row.point.lat + "," + row.point.lng
  const kept = answers.get(cacheKey)
  if (kept && Date.now() - kept.at < answerTtl) return kept.answer
  answers.delete(cacheKey)
  const today = new Date().toISOString().slice(0, 10)
  if (today !== day) { day = today; used = 0 }
  if (used >= dailyLimit()) return
  used++
  const keep = (answer: Answer) => {
    if (answers.size >= answerLimit) answers.delete(answers.keys().next().value!)
    answers.set(cacheKey, { at: Date.now(), answer })
    return answer
  }
  const url = new URL("https://maps.googleapis.com/maps/api/geocode/json")
  url.search = new URLSearchParams({ address, components: "country:BR", region: "br", language: "pt-BR", key }).toString()
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(4000) })
    const body = response.ok ? await response.json() as { status?: string; results?: Result[] } : undefined
    if (body?.status !== "OK" && body?.status !== "ZERO_RESULTS") console.warn("Google geocoder unavailable:", body?.status ?? response.status)
    const answered = body?.status === "OK" || body?.status === "ZERO_RESULTS"
    const found = body?.results?.find(result => usable(result, row, number))
    if (!found) return answered ? keep(undefined) : undefined
    const postal = cepText(found.address_components.find(c => c.types.includes("postal_code"))?.long_name ?? "")
    return keep({ point: { lat: found.geometry.location.lat, lng: found.geometry.location.lng },
      ...(cepPattern.test(postal) ? { cep: postal } : {}) })
  } catch {
    // Offline or slow: staff keep the local result and can place the pin by hand.
    console.warn("Google geocoder unreachable")
  }
}

/**
 * Fills what local data lacks for the first row: Google's position for a missing or estimated
 * number, and the CEP when neither staff nor an earlier order gave one. A known local position stays.
 */
export async function withGoogle(rows: AddressMatch[], number: string, cep?: string) {
  const [first] = rows
  const key = apiKey()
  if (!key || !first || !await lookupEnabled()) return rows
  const needPoint = missing(first, number)
  const needCep = !cep && !first.cep && /^\d/.test(numberKey(number))
  if (!needPoint && !needCep) return rows
  const found = await geocode(key, first, number, cep)
  if (!found) return rows
  const row: AddressMatch = needPoint
    ? { ...first, number: number.trim(), point: found.point, source: "google", label: undefined, cep: found.cep }
    : { ...first, cep: first.cep ?? found.cep }
  return [row, ...rows.slice(1)]
}
