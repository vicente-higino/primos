import assert from "node:assert/strict"
import test from "node:test"
import { chatPlace, chatPlaces } from "../src/whatsapp/places.ts"

const place = (address: string) => { const { street, number, complement, district, city } = chatPlace({ address, reference: "" }, "").place; return [street, number, complement, district, city] }

test("reads an address kept as one text", () => {
  assert.deepEqual(place("Rua das Flores, 12, fundos, Centro · Nova Iguaçu, CEP 26000-000"), ["Rua das Flores", "12", "fundos", "Centro", "Nova Iguaçu"])
  assert.deepEqual(place("Rua das Flores, 12A, Centro · Nova Iguaçu"), ["Rua das Flores", "12A", "", "Centro", "Nova Iguaçu"])
  assert.deepEqual(place("Rua das Flores, S/N"), ["Rua das Flores", "S/N", "", "", ""])
  assert.deepEqual(place("Rua 5, 20"), ["Rua 5", "20", "", "", ""])
  assert.deepEqual(place("Em frente à praça"), ["Em frente à praça", "", "", "", ""])
})

test("the parts of the order or of Clientes win over the text", () => {
  const match = { street: "Rua A", district: "Centro", city: "Nova Iguaçu" }
  assert.deepEqual(chatPlace({ address: "Rua A 3", reference: "Portão", draft: { text: "Rua A", number: "3", extra: "casa 2", match } }, "Casa").place, { ...match, number: "3", complement: "casa 2", reference: "Portão" })
  assert.deepEqual(chatPlace({ address: "Rua A 3", reference: "", street: "Rua A", number: "3", district: "Centro" }, "Casa").place, { street: "Rua A", number: "3", complement: "", district: "Centro", city: "", reference: "" })
})

test("lists each address once, the latest delivery first, with what was saved for it", () => {
  const sent = (address: string, at: string, latitude: number | null = null) => ({ at, delivery: { address, reference: "", latitude, longitude: latitude, areaId: null } })
  const list = chatPlaces([sent("Rua B, 2", "2026-12-20T15:00:00Z"), sent("Rua A, 1", "2026-12-10T15:00:00Z", -22), sent("rua b 2", "2026-12-01T15:00:00Z")],
    [{ label: "Casa", address: "Rua A, 1", reference: "Portão" }, { label: "Trabalho", address: "Rua C, 3", reference: "" }])
  assert.deepEqual(list.map(p => [p.label, p.address]), [["Entrega · 20/12/2026", "Rua B, 2"], ["Casa", "Rua A, 1"], ["Trabalho", "Rua C, 3"]])
  assert.equal(list[1].place.reference, "Portão"); assert.deepEqual(list[1].point, { lat: -22, lng: -22 })
})
