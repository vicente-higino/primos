import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import test from "node:test"
import pg from "pg"

const isolated = process.env.PRIMOS_TEST === "1" && /^\/verify_\w+$/.test(new URL(process.env.DATABASE_URL ?? "file:///").pathname)
const change = "202612220050_financial", folder = new URL("../prisma/migrations/", import.meta.url)

// In the connection's temporary schema, as when Dados reads an older copy, and gone with it.
test("the financial system arrives without touching what was recorded or inventing what was not", { skip: !isolated }, async () => {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL, options: "-c timezone=UTC -c client_min_messages=warning" })
  await client.connect()
  const rows = async (sql: string) => (await client.query(sql)).rows, apply = (name: string) => client.query(readFileSync(new URL(name + "/migration.sql", folder), "utf8"))
  const refused = async (sql: string, constraint: string) => { await client.query("SAVEPOINT s"); await assert.rejects(client.query(sql), (e: { constraint?: string }) => e.constraint === constraint, sql); await client.query("ROLLBACK TO s") }
  try {
    await client.query("SET search_path TO pg_temp")
    assert.doesNotMatch(readFileSync(new URL(change + "/migration.sql", folder), "utf8"), /\bpublic"?\s*\.|CREATE (OR REPLACE )?(FUNCTION|TRIGGER|VIEW)/i)
    for (const entry of readdirSync(folder, { withFileTypes: true }).filter(e => e.isDirectory() && e.name < change).map(e => e.name).sort()) await apply(entry)
    await client.query(`INSERT INTO "Staff" (login, "roleId", "secretHash") SELECT 'ana', min(id), 'x' FROM "Role"`)
    await client.query(`INSERT INTO "Role" (name, "nameKey", permissions) VALUES ('Caixa antigo', 'caixa antigo', '{cash.operate,reports.view}')`)
    await client.query(`INSERT INTO "PaymentAccount" (id, name, institution, position) VALUES ('pa-1', 'Conta Stone', 'Stone', 1)`)
    await client.query(`INSERT INTO "CashShift" (id, "openedBy", opening, "closedAt", "closedBy", counted, expected) VALUES (1, 'ana', 100, now(), 'ana', 90, 100), (2, 'ana', 30, NULL, NULL, NULL, NULL)`)
    await client.query(`INSERT INTO "CashMovement" ("shiftId", kind, amount, reason, actor, "deviceId") VALUES (2, 'withdrawal', 10, 'Gás', 'ana', 'd')`)
    await client.query(`INSERT INTO "Supplier" (id, name, contact) VALUES (1, 'Fornecedor antigo', 'Ana')`)
    await client.query(`INSERT INTO "Ingredient" (id, name, key, unit, "onHand", minimum, "unitCost", tracked) VALUES (1, 'Pão', 'un:pao', 'un', -3, 0, 0.5, true), (2, 'Sal', 'g:sal', 'g', 0, 0, 0, false)`)
    await client.query(`INSERT INTO "Purchase" (id, "ingredientId", "supplierId", quantity, received, total, reference, actor, closed) VALUES (1, 1, 1, 10, 10, 9999999999.99, '', 'ana', true), (2, 1, 1, 10, 4, 5, '', 'ana', false)`)
    await client.query(`INSERT INTO "StockMovement" ("ingredientId", "purchaseId", kind, delta, "reservedDelta", before, "unitCost", reason, "deviceId") VALUES (1, 1, 'receipt', 10, 0, 0, 0.5, '', 'd')`)
    const tables = ["Staff", "Role", "CashShift", "CashMovement", "Ingredient", "Purchase", "StockMovement", "Supplier", "PaymentMethod", "PaymentTerminal", "PaymentFee"]
    const columns = new Map<string, string>()
    for (const t of tables) columns.set(t, (await client.query(`SELECT * FROM "${t}" LIMIT 0`)).fields.map(f => `"${f.name}"`).join(", "))
    const read = async () => Object.fromEntries(await Promise.all([...columns].map(async ([t, list]) => [t, await rows(`SELECT ${list} FROM "${t}" ORDER BY 1`)])))
    const before = await read()
    await apply(change)
    assert.deepEqual(await read(), before)
    // The old account has no balance until someone informs it, and nothing recorded before becomes a debt or an entry.
    assert.deepEqual(await rows(`SELECT id, kind::text, opening, "openingOn" IS NOT NULL AS started FROM "PaymentAccount" ORDER BY position`), [{ id: "drawer", kind: "drawer", opening: null, started: true }, { id: "pa-1", kind: "other", opening: null, started: false }])
    assert.deepEqual(await rows(`SELECT bool_and(billed) AS billed, (SELECT count(*)::int FROM "Bill") AS bills, (SELECT count(*)::int FROM "FinanceEntry") AS entries, (SELECT count(*)::int FROM "BankStatement") AS statements FROM "Purchase"`), [{ billed: true, bills: 0, entries: 0, statements: 0 }])
    assert.equal((await rows(`SELECT 1 FROM "FinanceCategory" WHERE "parentId" IS NOT NULL`)).length, 51)

    // The database refuses what the ledger can never mean.
    await client.query("BEGIN")
    const entry = (values: string) => `INSERT INTO "FinanceEntry" (kind, "on", amount, "fromId", "toId", description, actor, "deviceId") VALUES (${values}, 'x', 'ana', 'd')`
    for (const bad of [`'transfer', now(), 5, 'pa-1', NULL`, `'transfer', now(), 5, 'pa-1', 'pa-1'`, `'bill', now(), 5, NULL, NULL`, `'bill', now(), 0, 'pa-1', NULL`, `'bill', now(), -5, 'pa-1', NULL`, `'bill', now(), 5, 'drawer', NULL`, `'owner', now(), 5, 'pa-1', NULL`, `'adjustment', now(), 5, 'pa-1', NULL`]) await refused(entry(bad), "valid_entry_sides")
    await client.query(entry(`'bill', now(), 5, 'pa-1', NULL`))
    await refused(`INSERT INTO "FinanceEntry" (kind, "on", amount, "toId", description, actor, "deviceId", "reversesId") SELECT 'bill', now(), 5, 'pa-1', 'x', 'ana', 'd', id FROM "FinanceEntry", generate_series(1, 2)`, "FinanceEntry_reversesId_key")
    await refused(`INSERT INTO "PaymentAccount" (id, name, position, opening) VALUES ('x', 'x', 9, 5)`, "account_opening")
    await refused(`INSERT INTO "PaymentAccount" (id, name, kind, position, "openingOn") VALUES ('second', 'x', 'drawer', 9, now())`, "account_opening")
    await refused(`INSERT INTO "Bill" (description, "issuedOn", "competenceOn", total, actor, "deviceId") VALUES ('x', now(), now(), 0, 'ana', 'd')`, "valid_bill")
    await client.query("ROLLBACK")
  } finally { await client.end() }
})
