import assert from "node:assert/strict"
import test from "node:test"
import { addressIndex, nearest } from "../server/maps.ts"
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

test("reverse lookup measures road segments, keeps the tapped point and never interpolates a number", () => {
  const line: [number,string,[number,number][]] = [0,"",[[-43.33,-22.81],[-43.31,-22.81]]]
  const near = nearest(point,[line,[0,"21",[[-43.32,-22.81005]]]],rows)
  assert.equal(near?.number,"21")
  assert.deepEqual(near?.point,point)
  assert.equal(nearest(point,[line,[0,"21",[[-43.32,-22.811]]]],rows)?.number,"")
  assert.equal(nearest({...point,lat:-22.83},[line],rows),undefined)
})

test("only staff order terminals can query addresses", () => {
  for (const terminal of ["Cashier","Delivery","Kiosk"] as const)
    assert.equal(terminalAllows(terminal,"POST","/api/addresses"),terminal !== "Kiosk")
})
