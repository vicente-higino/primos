import assert from "node:assert/strict"
import test from "node:test"
import { audit, isolated } from "./operations.ts"
import { store } from "./store-tools.ts"
import { createBackup } from "../server/backups.ts"
import { db } from "../server/db.ts"
import { restoreBackup } from "../server/restore.ts"
import { publishDue } from "../server/store/state.ts"

test("a publication waits for its time", { skip: !isolated }, async t => {
  const s = await store(), { ok, admin, call, boss } = s, soon = (hours = 1) => new Date(Date.now() + hours * 3_600_000)
  const draft = async (values: object, section = "identity") => ok("POST", "online/store/draft", { section, values, draftVersion: (await admin()).draftVersion })
  const plan = async (at = soon(), headers = boss) => call("POST", "online/store/schedule", headers, { draftVersion: (await admin()).draftVersion, note: "Natal", at: at.toISOString() })
  const shown = async () => { await new Promise(r => setTimeout(r, 1_050)); return (await s.menu()).name }
  try {
    await t.test("nothing changes before, and the draft of that moment is what comes out", async () => {
      await draft({ name: "Natal" }); assert.equal((await plan()).status, 200)
      await draft({ name: "Ainda em edição" })
      assert.equal(await publishDue(), false); assert.equal((await admin()).published!.config.name, "Primos Teste")
      const { published } = await admin()
      // Both screens of the worker at once publish one version.
      await Promise.all([publishDue(soon(2)), publishDue(soon(2))])
      const now = await admin(); assert.equal(now.published!.version, published!.version + 1); assert.equal(now.published!.config.name, "Natal"); assert.equal(now.draft.name, "Ainda em edição", "work in progress stays"); assert.equal(now.due, null)
      assert.equal(await shown(), "Natal"); assert.deepEqual([now.versions[0].note, now.versions[0].actor], ["Natal", audit.actor])
      assert.equal(await publishDue(soon(3)), false)
    })
    await t.test("a draft without changes of its own follows the store", async () => {
      await draft({ name: "Ano novo" }); await plan(); await ok("POST", "online/store/discard", { draftVersion: (await admin()).draftVersion })
      assert.equal((await admin()).draft.name, "Natal"); await publishDue(soon(2)); const now = await admin(); assert.deepEqual([now.published!.config.name, now.draft.name], ["Ano novo", "Ano novo"])
    })
    await t.test("canceling, publishing now or going back gives it up", async () => {
      await draft({ name: "Descartado" }); await plan(); await ok("POST", "online/store/unschedule", {}); assert.equal(await publishDue(soon(2)), false); assert.equal((await call("POST", "online/store/unschedule", boss, {})).status, 409)
      await plan(); await s.set({ name: "Direto" }); assert.equal((await admin()).due, null); assert.equal(await publishDue(soon(2)), false)
      await plan(); const { draftVersion, published } = await admin(); await ok("POST", "online/store/rollback", { version: published!.version - 1, draftVersion }); assert.equal((await admin()).due, null)
    })
    await t.test("what an open store could not open with is not published, and says why", async () => {
      await draft({ name: "Sem contato" }); await plan()
      const row = await db.storeState.findUniqueOrThrow({ where: { id: 1 } }); await db.storeState.update({ where: { id: 1 }, data: { due: { ...row.due as object, phone: "", whatsapp: "" } } })
      const { published } = await admin(); await publishDue(soon(2)); const now = await admin()
      assert.equal(now.published!.version, published!.version); assert.match(now.dueProblem, /telefone/); assert.equal(now.due, null)
      await ok("POST", "online/store/unschedule", {}); assert.equal((await admin()).dueProblem, "")
    })
    await t.test("past times, old drafts and other roles are refused", async () => {
      assert.equal((await plan(new Date(Date.now() - 1_000))).status, 409); assert.equal((await plan(soon(24 * 400))).status, 409)
      assert.equal((await call("POST", "online/store/schedule", boss, { draftVersion: 0, note: "", at: soon().toISOString() })).status, 409)
      assert.equal((await plan(soon(), await s.employee("conteudo", ["store.content"]))).status, 403)
    })
    await t.test("a restored copy publishes nothing by itself", async () => {
      await plan(); const copy = await createBackup("programada"); await restoreBackup(copy.name, audit, true, { start() {}, stop() {} })
      const row = await db.storeState.findUniqueOrThrow({ where: { id: 1 } }); assert.deepEqual([row.due, row.dueAt], [null, null]); assert.equal(await publishDue(soon(2)), false)
    })
  } finally { await s.close() }
})
