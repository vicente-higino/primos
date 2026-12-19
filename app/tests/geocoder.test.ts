// Google address lookup: Gestão switch, day cache and failures, with a fake Google and a fake audit table.
// No request leaves the machine and no database is opened. Set before db.ts loads app/.env.
process.env.GOOGLE_MAPS_API_KEY = "fake-test-key"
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

// Fake Google: counts calls, never goes online.
let calls = 0
let mode: "ok" | "zero" | "down" = "ok"
globalThis.fetch = (async (url: URL) => {
  calls++
  assert.equal(url.searchParams.get("key"), "fake-test-key")
  if (mode === "down") throw new Error("offline")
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

  delete process.env.GOOGLE_MAPS_API_KEY
  assert.deepEqual(await geo.onlineLookup(), { configured: false, enabled: true })
  await geo.withGoogle([row()], "180")
  assert.equal(calls, 6, "no key: no request")
  await db.$disconnect()
})
