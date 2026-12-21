import assert from "node:assert/strict"
import test from "node:test"
import { parseCsv, toCsv } from "../src/csv.ts"

test("CSV keeps accents, separators, quotes and line breaks, and never writes a live formula", () => {
  const rows = [["Nome", "Observação"], ["Ana; \"Bia\"", "linha 1\nlinha 2"], ["=SOMA(A1)", "-10"], ["José", ""]]
  const text = toCsv(rows)
  assert.ok(text.startsWith("\uFEFF"))
  assert.match(text, /'=SOMA/)
  assert.deepEqual(parseCsv(text), rows.map((cells, index) => ({ cells, line: [1, 2, 4, 5][index] })))
  assert.equal(toCsv([[1.5, -2, null]]), "\uFEFF1,5;-2;\r\n")
})

test("CSV reads commas, tabs and files without a final line break, and skips blank lines", () => {
  assert.deepEqual(parseCsv("a,b\n1,\"x, y\"\n\n,\n2,z"), [
    { line: 1, cells: ["a", "b"] }, { line: 2, cells: ["1", "x, y"] }, { line: 5, cells: ["2", "z"] }])
  assert.deepEqual(parseCsv("a\tb\r\n1\t2\r\n").map(row => row.cells), [["a", "b"], ["1", "2"]])
  assert.deepEqual(parseCsv(""), [])
})
