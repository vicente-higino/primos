import assert from "node:assert/strict"
import test from "node:test"
import { hasPhrase, isTable, itemPhrases, orderPhrases, togglePhrase } from "../src/phrases.ts"
import { freeLabels } from "../src/customers.ts"

test("a phrase goes into a note and comes out, and what was typed stays", () => {
  assert.equal(togglePhrase("", "Bem passado"), "Bem passado")
  assert.equal(togglePhrase("sem pressa ", "Bem passado"), "sem pressa, Bem passado")
  assert.equal(togglePhrase("sem pressa,", "Bem passado"), "sem pressa, Bem passado")
  assert.equal(togglePhrase("A, Bem passado, B", "Bem passado"), "A, B")
  assert.equal(togglePhrase("bem passado, B", "Bem passado"), "B")
  assert.equal(togglePhrase("A\nBem passado, B", "Bem passado"), "A\nB")
  for (const text of ["", "A", "A, B", "linha 1\nlinha 2"]) for (const phrase of orderPhrases)
    assert.equal(togglePhrase(togglePhrase(text, phrase), phrase), text)
  // Part of a longer sentence is not the phrase.
  assert.equal(hasPhrase("Sem sal na carne", "Sem sal"), false)
})

test("phrases follow the stations, and drinks have none", () => {
  assert.deepEqual(itemPhrases(["Drinks", "Packing"]), [])
  assert.deepEqual(itemPhrases(["Grill", "HotDog", "Packing"]), ["Bem passado", "Ao ponto", "Cortar ao meio", "Molho à parte"])
  assert.deepEqual(itemPhrases(["Montagem", "Packing"]), ["Cortar ao meio", "Molho à parte"])
  assert.ok(itemPhrases(["Grill", "Pizza", "Fryer"]).length <= 6)
})

test("tables and free address names", () => {
  assert.deepEqual(["Mesa 4", "Mesa 12 ", "Mesa do fundo", "Ana"].map(isTable), [true, true, false, false])
  assert.deepEqual(freeLabels([{ label: "casa" }, { label: "" }], 1), [["Trabalho", "Trabalho"]])
  assert.equal(freeLabels([{ label: "Casa" }], 0).length, 2)
})
