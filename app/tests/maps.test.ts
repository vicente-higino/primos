import assert from "node:assert/strict"
import test from "node:test"
import { addressIndex, metresBetween, nearest, streetsWithin } from "../server/maps.ts"
import { addressText, savedDraft } from "../src/addresses.ts"
import { terminalAllows } from "../server/terminals.ts"

const point = { lat: -22.81, lng: -43.32 }
const road = { id: 0, street: "Rua São José", district: "Jardim América", city: "Rio de Janeiro", point,
  numbers: [["12", -43.322, -22.81] as [string, number, number]] }
const rows = [road, { ...road, id: 1, district: "Centro", city: "Niterói", numbers: [] }]

test("accent-insensitive localities and house numbers stay scoped to their street", async () => {
  const search = addressIndex(rows)
  const matches = await search({ action:"search", query:"sao jose", number:"12" })
  assert.equal(matches.length,2)
  assert.equal(matches[0].point.lng,-43.322)
  assert.equal(matches[1].number,"")
  const [niteroi] = await search({action:"search",query:"sao jose niteroi"})
  assert.equal(niteroi.city,"Niterói")
  assert.deepEqual(await search({action:"number",match:niteroi,number:"12"}),[niteroi])
  assert.deepEqual(await search({action:"search",query:"outra rua"}),[])
  const text = addressText(niteroi,"42","Apto 10, bloco 2")
  const draft = savedDraft(text,point)
  assert.equal(draft.number,"42")
  assert.equal(draft.extra,"Apto 10, bloco 2")
  assert.equal(savedDraft("Rua antiga, 3",point).text,"Rua antiga, 3")
})

test("streets around a point are measured to their closest stretch", async t => {
  const wilman = { lat: -22.7503265, lng: -43.4511757 }, near = await streetsWithin(wilman, 500)
  if (!near.size) return t.skip("no local map")
  assert.ok(near.has("Rua Antônio Wilman"))
  assert.ok(!(await streetsWithin({ lat: -22.7410067, lng: -43.4790166 }, 500)).has("Rua Antônio Wilman"))
  // The sea has none, and a cell without a file is no failure.
  assert.equal((await streetsWithin({ lat: -25, lng: -40 }, 500)).size, 0)
  assert.equal(Math.round(metresBetween(wilman, { lat: wilman.lat + 0.001, lng: wilman.lng })), 111)
})

test("reverse lookup measures road segments, keeps the tapped point and never interpolates a number", () => {
  const line: [number,string,[number,number][]] = [0,"",[[-43.33,-22.81],[-43.31,-22.81]]]
  const near = nearest(point,[line,[0,"21",[[-43.32,-22.81005]]]],rows)
  assert.equal(near?.number,"21")
  assert.deepEqual(near?.point,point)
  assert.equal(nearest(point,[line,[0,"21",[[-43.32,-22.811]]]],rows)?.number,"")
  assert.equal(nearest({...point,lat:-22.83},[line],rows),undefined)
})

test("only estimate within explicit ranges and respect parity", async () => {
  const search = addressIndex([{...road, numbers:[], ranges:[[10,20,"even",[[-43.32,-22.81],[-43.30,-22.81]]]]}])
  const lookup = async (number:string) => (await search({action:"number",match:road,number}))[0]
  const found = await lookup("14")
  assert.equal(found.source,"estimate")
  assert.ok(Math.abs(found.point.lng + 43.312) < 1e-8)
  for (const value of ["15","14A","S/N","8","22"]) assert.equal((await lookup(value)).number,"")
})

test("prefer a single mapped entrance after reindexing and flag conflicting doors", async () => {
  const search = addressIndex([{...road,id:9,numbers:[
    ["12A",-43.321,-22.81],["12A",-43.322,-22.81,"entrance"],
    ["13",-43.321,-22.81,"entrance"],["13",-43.323,-22.81,"entrance"],
  ]}])
  const [door] = await search({action:"number",match:road,number:"12 a"})
  assert.equal(door.id,9)
  assert.equal(door.source,"entrance")
  assert.equal(door.point.lng,-43.322)
  const [conflict] = await search({action:"number",match:road,number:"13"})
  assert.equal(conflict.source,"ambiguous")
  assert.equal(conflict.number,"")
})

test("only staff order terminals can query addresses", () => {
  for (const terminal of ["Cashier","Delivery","Kiosk"] as const)
    assert.equal(terminalAllows(terminal,"POST","/api/addresses"),terminal !== "Kiosk")
})
