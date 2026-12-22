import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import test from "node:test"
import pg from "pg"

const isolated = process.env.PRIMOS_TEST === "1" && /^\/verify_\w+$/.test(new URL(process.env.DATABASE_URL ?? "file:///").pathname)
const change = "202612220040_payment_methods"
const folder = new URL("../prisma/migrations/", import.meta.url)

// Everything lives in the connection's temporary schema, as when Dados reads an older copy, and goes with it.
test("the three fixed methods become rows without changing any recorded money", { skip: !isolated }, async () => {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL, options: "-c timezone=UTC -c client_min_messages=warning" })
  await client.connect()
  const rows = async (sql: string) => (await client.query(sql)).rows
  const apply = async (name: string) => {
    const sql = readFileSync(new URL(name + "/migration.sql", folder), "utf8")
    assert.doesNotMatch(sql, /\bpublic"?\s*\./i)
    await client.query(sql)
  }
  try {
    await client.query("SET search_path TO pg_temp")
    const names = readdirSync(folder, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name).sort()
    for (const name of names.slice(0, names.indexOf(change))) await apply(name)
    const order = (id: number, total: string, preferred: string | null = null) => client.query(
      `INSERT INTO "Order" (id, number, source, customer, "orderType", status, "createdAt", "promisedAt", total, "updatedAt", "preferredMethod")
       VALUES ($1, $1, 'Counter', 'Fictício', 'Pickup', 'completed', now(), now(), $2, now(), $3::"Method")`, [String(id), total, preferred])
    await client.query(`INSERT INTO "Staff" (login, "roleId", "secretHash") SELECT 'ana', min(id), 'x' FROM "Role"`)
    await order(1, "20.10"); await order(2, "35.55", "pix"); await order(3, "99.99", "card"); await order(4, "50.00"); await order(5, "12.34")
    // A closed shift with every method, a reversal, a corrected method and a partial refund, and an open one with a split payment.
    await client.query(`INSERT INTO "CashShift" (id, "openedAt", "openedBy", opening, "closedAt", "closedBy", counted, expected)
      VALUES (1, '2026-11-30 20:00Z', 'ana', 100, '2026-12-01 03:30Z', 'ana', 115, 115.10), (2, now(), 'ana', 80, NULL, NULL, NULL, NULL)`)
    // 02:59Z is still 30 November in São Paulo.
    await client.query(`INSERT INTO "Payment" (id, "orderId", "shiftId", method, amount, tendered, "paidAt", "deviceId", "recordedBy", "reversedAt", "reversedBy", "reversalReason", "reversalDevice", "replacesId") VALUES
      (1, '1', 1, 'cash', 20.10, 50, '2026-12-01 02:59Z', 'd', 'ana', NULL, NULL, NULL, NULL, NULL),
      (2, '2', 1, 'pix', 35.55, 35.55, '2026-12-01 03:00Z', 'd', 'ana', '2026-12-01 03:10Z', 'ana', 'Era cartão', 'd', NULL),
      (3, '2', 1, 'card', 35.55, 35.55, '2026-12-01 03:00Z', 'd', 'ana', NULL, NULL, NULL, NULL, 2),
      (4, '3', 1, 'card', 99.99, 99.99, '2026-12-01 03:05Z', 'd', NULL, NULL, NULL, NULL, NULL, NULL),
      (5, '4', 2, 'cash', 20, 20, now(), 'd', 'ana', NULL, NULL, NULL, NULL, NULL),
      (6, '4', 2, 'pix', 30, 30, now(), 'd', 'ana', NULL, NULL, NULL, NULL, NULL)`)
    await client.query(`INSERT INTO "OrderCorrection" ("orderId", revision, action, reason, actor, "deviceId", before, "beforeTotal", "afterTotal", refund, method, "paymentId", "shiftId")
      VALUES ('1', 1, 'refund', 'Teste', 'ana', 'd', '{}', 20.10, 20.10, 5, 'cash', 1, 1), ('3', 1, 'refund', 'Teste', 'ana', 'd', '{}', 99.99, 99.99, 10.01, 'card', 4, 1),
        ('5', 1, 'edit', 'Teste', 'ana', 'd', '{}', 12.34, 12.34, 0, NULL, NULL, NULL)`)
    for (const [id, collection, tendered] of [["4", "prepaid", null], ["5", "cash", "20"]]) await client.query(
      `INSERT INTO "Delivery" ("orderId", phone, address, reference, fee, arrival, collection, tendered) VALUES ($1, '21977770000', 'Rua Fictícia, 1', '', 5, now(), $2::"Collection", $3)`, [id, collection, tendered])

    const read = async () => ({
      payments: await rows(`SELECT id, "orderId", "shiftId", method::text, amount, tendered, "paidAt", "deviceId", "recordedBy", "reversedAt", "reversedBy", "reversalReason", "replacesId" FROM "Payment" ORDER BY id`),
      refunds: await rows(`SELECT id, "orderId", revision, refund, method::text, "paymentId", "shiftId" FROM "OrderCorrection" ORDER BY id`),
      shifts: await rows(`SELECT id, opening, counted, expected, "closedAt" FROM "CashShift" ORDER BY id`),
      orders: await rows(`SELECT id, total, "preferredMethod"::text FROM "Order" ORDER BY id`),
      deliveries: await rows(`SELECT "orderId", collection::text, tendered FROM "Delivery" ORDER BY 1`),
      days: await rows(`SELECT ("paidAt" AT TIME ZONE 'America/Sao_Paulo')::date::text AS day, method::text, sum(amount) AS total FROM "Payment" WHERE "reversedAt" IS NULL AND "shiftId" = 1 GROUP BY 1, 2 ORDER BY 1, 2`),
    })
    const before = await read()
    assert.equal(before.days.length, 2)
    await apply(change)
    assert.deepEqual(await read(), before)

    // Nothing is guessed: Cartão stays unspecified and earlier fees, terminals and due dates stay unknown.
    const payments = await rows(`SELECT method, category::text, "methodName", num_nonnulls(fee, net, "feePercent", "feeFixed", "settlesOn", "terminalId", "accountId") AS known FROM "Payment" ORDER BY id`)
    assert.deepEqual([...new Set(payments.map(p => [p.method, p.category, p.methodName, p.known].join()))].sort(),
      ["card,card,Cartão,0", "cash,cash,Dinheiro,0", "pix,pix,Pix,0"])
    const active = async () => (await rows(`SELECT id FROM "PaymentMethod" WHERE active ORDER BY position`)).map(m => m.id)
    assert.deepEqual(await active(), ["cash", "pix", "card"])
    // Credit and debit replace Cartão, unless a manager already decided. Recorded money does not move.
    const split = "202612220041_split_cards"
    await client.query(`UPDATE "PaymentMethod" SET active = true, version = 1 WHERE id = 'credit'`)
    await apply(split)
    assert.deepEqual(await active(), ["cash", "pix", "credit", "card"])
    await client.query(`UPDATE "PaymentMethod" SET active = false, version = 0 WHERE id = 'credit'`)
    await apply(split)
    assert.deepEqual(await active(), ["cash", "pix", "credit", "debit"])
    assert.deepEqual(await read(), before)
    assert.equal((await rows(`SELECT count(*)::int AS n FROM "PaymentFee"`))[0].n, 0)

    // The rules hold in the database, whatever the server sends.
    const refused = async (sql: string, constraint: string) =>
      assert.rejects(client.query(sql), (error: pg.DatabaseError) => error.constraint === constraint, sql)
    await refused(`INSERT INTO "PaymentMethod" (id, name, "receiptName", icon, category, position) VALUES ('pm-1', 'Caixinha', 'C', 'cash', 'cash', 9)`, "method_rules")
    await refused(`UPDATE "PaymentMethod" SET category = 'other' WHERE id = 'cash'`, "method_rules")
    await refused(`UPDATE "Payment" SET tendered = 100 WHERE id = 4`, "valid_payment")
    await refused(`UPDATE "Payment" SET "orderId" = NULL WHERE id = 4`, "payment_target")
    await refused(`UPDATE "Payment" SET fee = 1, net = 1 WHERE id = 4`, "payment_fee")
    await refused(`DELETE FROM "PaymentMethod" WHERE id = 'card'`, "Order_preferredMethod_fkey")
  } finally { await client.end() }
})
