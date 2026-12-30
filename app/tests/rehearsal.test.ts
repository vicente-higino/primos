import assert from "node:assert/strict"
import test from "node:test"

process.env.DATABASE_URL ??= "postgresql://ninguem@127.0.0.1:1/verify_unit"
const { contents } = await import("../server/rehearsal.ts")
const dump = (rows: string[], end = "\n", setval = 12) => ["SET x = 0;", 'COPY public."Order" (id, total) FROM stdin;', ...rows, "\\.", "", `SELECT pg_catalog.setval('public."Order_id_seq"', ${setval}, true);`, ""].join(end)
const read = (text: string, size = 7) => { const all = contents(), bytes = Buffer.from(text); for (let i = 0; i < bytes.length; i += size) all.read(bytes.subarray(i, i + size)); return all.result() }

test("a restored table is equal only when every row is, in any order", () => {
  const rows = ["1\t10.00", "2\t20.00", "3\tCafé \\r\\n com açúcar\u2028x"], good = read(dump(rows))
  assert.ok(good)
  assert.equal(read(dump(rows.toReversed())), good, "PostgreSQL may store them in another order")
  assert.equal(read(dump(rows, "\r\n"), 1000), good, "Windows ends lines in its own way")
  for (const other of [["1\t10.01", ...rows.slice(1)], rows.slice(1), [...rows, rows[0]], ["1\t20.00", "2\t10.00", rows[2]]]) assert.notEqual(read(dump(other)), good, other.join())
  assert.notEqual(read(dump(rows, "\n", 11)), good, "the numbering counts too, or an old number could come back")
  assert.equal(read(dump(rows).split("\\.")[0]), null, "a table cut in the middle is never equal to anything")
})
