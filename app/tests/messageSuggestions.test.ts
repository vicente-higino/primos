import assert from "node:assert/strict"
import test from "node:test"
import { menuItems } from "../src/catalog.ts"
import { suggestItems } from "../src/messageSuggestions.ts"

const menu = menuItems.map((item, i) => ({ ...item, id: String(i), availability: "active" as const, prices: {}, minutes: null }))
test("fictional transcript matches the current menu and declared removals", () => {
  const result = suggestItems("Boa noite! Quero dois xis tudo sem cebola e uma batata média.", menu)
  assert.deepEqual(result.warnings, [])
  assert.deepEqual(result.rows.map(row => [row.quantity, row.options.find(o => o.id === row.selected)?.name]),
    [[2, "X-tudo"], [1, "Batata média 210g"]])
  assert.deepEqual(result.rows[0].options[0].changes, { "#carne-hamburguer": "1", "-Cebola": "remove" })
  assert.equal(suggestItems("2x X-tudo", menu).rows[0].quantity, 2)
  assert.equal(suggestItems("3 X-BACON", menu).rows[0].quantity, 3)
})
test("unresolved products require a choice and exclude unavailable items", () => {
  const result = suggestItems("Uma batata", menu.map(i => ({ ...i, stockOut: i.name.includes("grande") })))
  assert.equal(result.rows[0].selected, "")
  assert.equal(result.rows[0].options.length, 2)
  assert.match(result.question, /Batata pequena/)
  assert.equal(suggestItems("X-tudo", menu.map(i => ({ ...i, stockOut: true }))).rows.length, 0)
  assert.equal(suggestItems("X-tudo sem coisa", menu).rows.length, 0)
})
test("uncertain intent and invalid quantities never create a suggestion", () => {
  for (const text of ["Não quero um X-tudo", "X-tudo ou X-egg", "tenho alergia, X-tudo", "cancelar, X-egg",
    "0 X-egg", "999 X-egg", "atendente, X-tudo", "1,5 X-egg", "-2 X-tudo"]) {
    assert.equal(suggestItems(text, menu).rows.length, 0, text)
  }
})
test("no arbitrary message fields, contact details or payment claims enter proposals", () => {
  const result = suggestItems("Um X-tudo, pago no Pix, Rua Fictícia 456, 11900000999", menu)
  assert.equal(result.rows.length, 1)
  assert.ok(result.warnings.length)
  assert.doesNotMatch(JSON.stringify(result), /pix|ficticia|456|11900000999/i)
})
