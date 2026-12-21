// Google address lookup: key import from app/.env, Gestão switch, day cache and failures, with a fake Google and fake tables.
// No request leaves the machine and no database is opened. Set before db.ts loads app/.env.
process.env.GOOGLE_MAPS_API_KEY = "fake-test-key-for-geocoder"
delete process.env.PRIMOS_TEST
process.env.GOOGLE_GEOCODER_DAILY_LIMIT = ""
process.env.DATABASE_URL = "postgresql://unused:unused@127.0.0.1:1/unused"
import assert from "node:assert/strict"
import { test } from "node:test"
const { db } = await import("../server/db.ts")
const geo = await import("../server/geocoder.ts")

// Fake audit table: no database is touched.
const events: { action: string; detail: string }[] = []
const audit = db.managementEvent as any
audit.findFirst = async () => events.filter(e => e.action === geo.switchAction).at(-1) ?? null
audit.create = async ({ data }: any) => { events.push(data); return data }

// Fake settings table. The key arrives once from the environment, as on an upgraded installation.
const saved: { name: string; value: string | null }[] = []
const settings = db.setting as any
settings.findMany = async () => saved
settings.createMany = async ({ data }: any) => { saved.push(...data); return { count: data.length } }
;(db as any).$transaction = async (work: any) => work(db)

// Fake Google: counts calls, never goes online.
let calls = 0
let mode: "ok" | "zero" | "down" = "ok"
const sent: URLSearchParams[] = []
// Latitude offset of Google's door from the tap: 0.0002 is about 22 m, 0.001 about 110 m.
let far = 0.0002
globalThis.fetch = (async (url: URL) => {
  calls++
  assert.equal(url.searchParams.get("key"), "fake-test-key-for-geocoder")
  if (mode === "down") throw new Error("offline")
  const latlng = url.searchParams.get("latlng")
  if (latlng) {
    sent.push(url.searchParams)
    const [lat, lng] = latlng.split(",").map(Number)
    const results = mode === "zero" ? [] : [
      // A door on another street comes first and must be skipped.
      { address_components: [{ long_name: "9", short_name: "9", types: ["street_number"] },
        { long_name: "Travessa Vizinha", short_name: "", types: ["route"] }],
        geometry: { location: { lat, lng }, location_type: "ROOFTOP" } },
      { address_components: [{ long_name: "212", short_name: "212", types: ["street_number"] },
        { long_name: "Rua Exemplo Fictícia", short_name: "", types: ["route"] },
        { long_name: "21240-030", short_name: "", types: ["postal_code"] }],
        geometry: { location: { lat: lat + far, lng }, location_type: "ROOFTOP" } }]
    return new Response(JSON.stringify({ status: mode === "zero" ? "ZERO_RESULTS" : "OK", results }))
  }
  const address = url.searchParams.get("address")!
  const number = address.split(",")[1].split(" - ")[0].trim()
  const results = mode === "zero" ? [] : [{
    address_components: [
      { long_name: number, short_name: number, types: ["street_number"] },
      { long_name: "Rua Exemplo Fictícia", short_name: "", types: ["route"] },
      { long_name: "21240-010", short_name: "", types: ["postal_code"] }],
    geometry: { location: { lat: -22.8101, lng: -43.3201 }, location_type: "ROOFTOP" } }]
  return new Response(JSON.stringify({ status: mode === "zero" ? "ZERO_RESULTS" : "OK", results }))
}) as typeof fetch

const row = (n = "1") => ({ id: 1, street: "Rua Exemplo Fictícia", district: "Bairro Teste", city: "Rio de Janeiro",
  number: n, point: { lat: -22.81, lng: -43.32 }, source: "estimate" as const })

test("geocoder switch, cache and failures", async () => {
  assert.deepEqual(await geo.onlineLookup(), { configured: true, enabled: true }, "on by default with a key")
  assert.deepEqual(events.splice(0).map(e => e.action), ["Configuração importada"])
  assert.ok(saved.length === 1 && !saved[0].value!.includes("fake-test-key"), "stored encrypted")

  let [found] = await geo.withGoogle([row()], "150")
  assert.equal(found.source, "google"); assert.equal(found.cep, "21240-010"); assert.equal(calls, 1)
  ;[found] = await geo.withGoogle([row()], "150")
  assert.equal(found.source, "google"); assert.equal(calls, 1, "same address answered from the cache")
  await geo.withGoogle([row()], "150", "21240-010")
  assert.equal(calls, 2, "a different CEP is a different request")

  mode = "zero"
  ;[found] = await geo.withGoogle([row()], "151")
  assert.equal(found.source, "estimate"); assert.equal(calls, 3)
  await geo.withGoogle([row()], "151")
  assert.equal(calls, 3, "a 'not found' answer is cached too")

  mode = "down"
  ;[found] = await geo.withGoogle([row()], "152")
  assert.equal(found.source, "estimate"); assert.equal(calls, 4)
  mode = "ok"
  ;[found] = await geo.withGoogle([row()], "152")
  assert.equal(found.source, "google"); assert.equal(calls, 5, "a network failure is not cached")

  assert.deepEqual(await geo.setOnlineLookup(false, "gerente.teste", "device-test"), { configured: true, enabled: false })
  assert.deepEqual(events.at(-1), { actor: "gerente.teste", deviceId: "device-test", action: geo.switchAction, target: "Endereços", detail: "desligada" })
  ;[found] = await geo.withGoogle([row()], "160")
  assert.equal(found.source, "estimate"); assert.equal(calls, 5, "switched off: no request")
  ;[found] = await geo.withGoogle([row()], "150")
  assert.equal(found.source, "estimate"); assert.equal(calls, 5, "switched off: cached answers are not used either")

  assert.deepEqual(await geo.setOnlineLookup(true, "gerente.teste", "device-test"), { configured: true, enabled: true })
  ;[found] = await geo.withGoogle([row()], "160")
  assert.equal(found.source, "google"); assert.equal(calls, 6, "switched on again")
  assert.equal(events.length, 2, "each change is one audit event")

  const exact = { ...row("170"), source: "staff" as const, cep: "21240-020" }
  ;[found] = await geo.withGoogle([exact], "170")
  assert.equal(found, exact); assert.equal(calls, 6, "staff pin with a CEP never asks Google")

  // Map tap: Google's nearest number on the same street, pin kept where staff tapped.
  const tap = { lat: -22.811234, lng: -43.321234 }
  const road = { ...row(""), source: undefined }
  let [tapped] = (await geo.reverseWithGoogle([road], tap))!
  assert.equal(tapped.number, "212"); assert.equal(tapped.source, "google"); assert.equal(tapped.cep, "21240-030")
  assert.deepEqual(tapped.point, road.point, "Google's door position is not used")
  assert.equal(calls, 7)
  assert.deepEqual([...sent.at(-1)!.keys()].sort(), ["key", "language", "latlng", "location_type", "result_type"],
    "a tap sends only the point")
  assert.equal(sent.at(-1)!.get("latlng"), "-22.81123,-43.32123")
  await geo.reverseWithGoogle([road], { lat: -22.8112341, lng: -43.3212339 })
  assert.equal(calls, 7, "a tap on the same spot is answered from the cache")
  far = 0.001
  ;[tapped] = (await geo.reverseWithGoogle([road], { lat: -22.8125, lng: -43.3225 }))!
  assert.equal(tapped, road, "a door more than 60 m from the tap is ignored"); assert.equal(calls, 8)
  const house = { ...row("75"), source: undefined }
  ;[tapped] = (await geo.reverseWithGoogle([house], tap))!
  assert.equal(tapped, house); assert.equal(calls, 8, "a house the local map has never asks Google")
  assert.equal(await geo.reverseWithGoogle([], tap) .then(r => r?.length), 0)
  assert.equal(calls, 8, "no local street: no request")
  await geo.setOnlineLookup(false, "gerente.teste", "device-test")
  ;[tapped] = (await geo.reverseWithGoogle([road], { lat: -22.813, lng: -43.323 }))!
  assert.equal(tapped, road); assert.equal(calls, 8, "switched off: taps do not ask")
  await geo.setOnlineLookup(true, "gerente.teste", "device-test")

  // Removing the key in Gestão wins over the environment.
  saved[0].value = null
  assert.deepEqual(await geo.onlineLookup(), { configured: false, enabled: true })
  await geo.withGoogle([row()], "180")
  assert.equal(calls, 8, "no key: no request")
  await db.$disconnect()
})
