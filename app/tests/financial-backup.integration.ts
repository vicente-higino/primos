import assert from "node:assert/strict"
import test from "node:test"
import { audit, isolated } from "./operations.ts"
import { finance, today } from "./financial-tools.ts"
import { db } from "../server/db.ts"
import { createBackup } from "../server/backups.ts"
import { restoreBackup } from "../server/restore.ts"
import { extendAll } from "../server/financial/series.ts"
import { readFile } from "../server/financial/files.ts"
import { systemOperator } from "../server/financial/common.ts"
import { balances } from "../server/financial/movements.ts"

test("a restored copy brings the whole financial system back, documents included", { skip: !isolated, timeout: 110_000 }, async () => {
  const f = await finance()
  try {
    const bank = await f.account("Banco Teste", 100_000), id = await f.bill(12_345, "aluguel")
    await f.pay(id, bank)
    await f.run("series", { bill: f.input(9_900, "internet"), rule: { frequency: "month", interval: 1, startsOn: today, endsOn: null, count: null, adjust: "none" }, competenceBack: 0 })
    const pdf = Buffer.from("%PDF-1.4 fictício"), sent = await f.app.request("/api/financial/files?name=recibo.pdf&billId=" + id, { method: "POST", headers: f.boss, body: new Uint8Array(pdf) }), file = (await sent.json()).id
    const totals = async () => ({ bills: await db.bill.count(), entries: await db.financeEntry.count(), events: await db.financeEvent.count(), categories: await db.financeCategory.count(), bank: (await balances(today)).get(bank)!.balance })
    const before = await totals(), copy = await createBackup("financeiro")
    // Everything after the copy goes away with the restore.
    await f.bill(1, "agua")
    await f.app.request("/api/financial/files/" + file, { method: "DELETE", headers: f.boss })
    assert.equal(await readFile(systemOperator(audit), file), null)
    await restoreBackup(copy.name, audit, true, { start() {}, stop() {} })
    assert.deepEqual(await totals(), before)
    assert.deepEqual((await readFile(systemOperator(audit), file))!.data, pdf)
    // Recurring bills continue from the restored ones without repeating any.
    await extendAll(true)
    assert.equal(await db.bill.count(), before.bills)
    await assert.rejects(db.$executeRaw`INSERT INTO "FinanceEntry" (kind, "on", amount, description, actor, "deviceId") VALUES ('bill', now(), 1, 'x', 'x', 'x')`, /valid_entry_sides/)
  } finally { await f.close() }
})
