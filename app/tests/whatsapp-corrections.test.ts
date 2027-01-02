import assert from "node:assert/strict"
import test from "node:test"
import { differences, ranking, summaryOf, type Shown } from "../src/whatsapp/corrections.ts"
import { fixedIn } from "../src/whatsapp/fixed.ts"
import { fixedList } from "../src/whatsapp/fixedList.ts"
import type { Correction, MistakeKind } from "../src/whatsapp/model.ts"

const line = (name: string, quantity = 1, ...parts: string[]) => ({ name, quantity, parts }), order = (...lines: Shown["lines"]): Shown => ({ lines, type: "Pickup", method: "Pix" })
const row = (id: number, kind: MistakeKind, before: Shown, after: Shown, more: Partial<Correction> = {}): Correction => ({ id, chatId: 1, source: null, at: "2027-01-0" + id + "T12:00:00.000Z", actor: "gerente", sent: "customer", before, after, changed: [], verdict: "agent", kind, example: "", ...more })

test("only what is different is shown, whatever the order of the lines", () => {
  assert.deepEqual(differences(order(line("A"), line("B", 2)), order(line("B"), line("B"), line("A"))), [])
  assert.deepEqual(differences(order(line("A", 1, "Carne", "sem milho")), order(line("A", 1, "sem milho", "Frango"))), [{ aspect: "parts", subject: "A", was: "Carne", now: "Frango" }])
  assert.deepEqual(differences(order(line("A"), line("B")), { ...order(line("A", 3)), type: "Delivery", method: null }).map(d => [d.aspect, d.was, d.now]), [["quantity", "1×", "3×"], ["product", "1×", ""], ["type", "Retirada", "Entrega"], ["method", "Pix", ""]])
  // One of two without it is not the same as both.
  assert.equal(differences(order(line("A", 1), line("A", 1, "sem milho")), order(line("A", 2, "sem milho"))).length, 1)
  assert.equal(differences(order(line("A", 1, "x"), line("A", 2, "y")), order(line("A", 2, "x"), line("A", 1, "y"))).length, 1)
})

test("the most frequent mistake comes first, and only those a manager confirmed", () => {
  const a = order(line("A", 1, "Carne")), b = order(line("A", 1, "Frango")), marked = { sent: "marked" as const }
  const list = ranking([row(1, "detail", a, b), row(2, "question", a, a, marked), row(3, "detail", a, b), row(4, "product", a, order(line("B"))), row(5, "handoff", a, a, marked), row(6, "method", a, { ...a, method: "Crédito" }, { verdict: "customer" }), row(7, "detail", a, b, { verdict: null })].map(summaryOf))
  assert.deepEqual(list.map(g => [g.kind, g.subject, g.rows.length]), [["detail", "A", 2], ["product", "A → B", 1], ["handoff", "", 1], ["question", "", 1]])
})
test("what a version fixed leaves the list, and comes back only with another case", () => {
  const a = order(line("A", 1, "Carne")), b = order(line("A", 1, "Frango")), fixed = { fixed: "1.2.0" }
  assert.deepEqual(ranking([row(1, "detail", a, b, fixed), row(2, "type", a, { ...a, type: "Delivery" }, fixed)].map(summaryOf)), [])
  assert.deepEqual(ranking([row(1, "detail", a, b, fixed), row(3, "detail", a, b), row(4, "product", a, order(line("B")))].map(summaryOf)).map(g => [g.kind, g.rows.map(r => r.id), g.back]), [["product", [4], undefined], ["detail", [3], "1.2.0"]])
  const list: typeof fixedList = { 1: ["1.2.0", "2027-01-02T03:00:00.000Z"] }
  assert.deepEqual([fixedIn(1, "2027-01-01T12:00:00.000Z", list), fixedIn(1, undefined, list), fixedIn(1, "2027-01-02T03:00:00.000Z", list), fixedIn(2, "2027-01-01T12:00:00.000Z", list)], ["1.2.0", "1.2.0", undefined, undefined], "a later one with that number is another mistake")
  for (const [id, [version, until]] of Object.entries(fixedList)) { assert.match(id + version, /^\d+\.\d+\.\d+$/); assert.equal(new Date(until).toISOString(), until) }
})
