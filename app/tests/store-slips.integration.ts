import assert from "node:assert/strict"
import test from "node:test"
import { isolated } from "./operations.ts"
import { store } from "./store-tools.ts"
import { db } from "../server/db.ts"
import { printableOrder } from "../server/orders.ts"
import { packingTicket } from "../server/printing/tickets.ts"
import { processOne } from "../server/printing/worker.ts"
import { closeStoreDoor, openStoreDoor, setStoreDomain } from "../server/store/door.ts"

test("slips end with a QR code of the store only when asked to", { skip: !isolated }, async t => {
  const s = await store(), { ok } = s
  await db.printer.update({ where: { id: 1 }, data: { enabled: true, target: "virtual", triggers: ["receipt", "packing"], stations: ["Packing"], copies: 2 } })
  const last = () => db.printJob.findFirstOrThrow({ orderBy: { id: "desc" } })
  const receipt = async () => { const o = await s.sold(); await s.settle(o); const job = await last(); assert.equal(job.kind, "receipt"); assert.equal(job.orderId, o.id); return job }
  const packing = async (part = {}) => { const o = await s.sold(); await db.$transaction(async tx => packingTicket(tx, { ...await printableOrder(tx, o.id), ...part })); const job = await last(); assert.equal(job.kind, "packing"); return job }
  const draft = async (slips: object) => ok("POST", "online/store/draft", { section: "slips", values: { slips }, draftVersion: (await s.admin()).draftVersion })
  try {
    setStoreDomain("loja.exemplo.test")
    const [{ code }] = await ok<{ code: string }[]>("POST", "online/links", { action: "save", code: null, name: "Comprovante", path: "/?tipo=retirada", campaignId: null })
    await t.test("off by default, and a draft prints nothing", async () => {
      assert.equal((await receipt()).qr, null)
      await draft({ receipt: true, packing: false, link: code }); assert.equal((await receipt()).qr, null)
    })
    await t.test("each kind of slip by itself, with the link that counts visits", async () => {
      await s.set({ slips: { receipt: true, packing: false, link: code } })
      const job = await receipt(); assert.equal(job.qr, `https://loja.exemplo.test/?tipo=retirada&m=${code}`); assert.match(job.content, /Peça online · loja\.exemplo\.test\nDEMO|Peça online · loja\.exemplo\.test\nSEM VALOR/)
      assert.equal((await packing()).qr, null)
      await s.set({ slips: { receipt: false, packing: true, link: "" } })
      assert.equal((await receipt()).qr, null); assert.equal((await packing()).qr, "https://loja.exemplo.test/")
    })
    await t.test("never on an iFood order", async () => {
      const job = await packing({ source: "iFood" }); assert.equal(job.qr, null); assert.doesNotMatch(job.content, /Peça online/)
    })
    await t.test("the printer gets it on every copy, and so does a second copy asked by hand", async () => {
      const job = await packing(); while (await processOne()) { /* the whole queue */ }
      const done = await db.printJob.findUniqueOrThrow({ where: { id: job.id } }); assert.equal(done.status, "captured"); assert.equal(done.output!.split("[QR code] https://loja.exemplo.test/").length, 3)
      await ok("POST", "printers", { action: "reprint", id: job.id, updatedAt: done.updatedAt.toISOString(), requestId: crypto.randomUUID(), reason: "Teste", printerId: 1 })
      assert.equal((await last()).qr, job.qr)
      await ok("POST", "printers", { action: "test", id: 1, version: (await db.printer.findUniqueOrThrow({ where: { id: 1 } })).version, requestId: crypto.randomUUID() })
      assert.equal((await last()).qr, job.qr, "a test slip shows it too")
    })
    await t.test("an archived link leads to the home page, and a store out of reach prints none", async () => {
      await s.set({ slips: { receipt: true, packing: false, link: code } }); await ok("POST", "online/links", { action: "archive", code, archived: true })
      assert.equal((await receipt()).qr, "https://loja.exemplo.test/")
      closeStoreDoor(); assert.equal((await receipt()).qr, null); await openStoreDoor(0)
      setStoreDomain(""); assert.equal((await receipt()).qr, null)
    })
    await t.test("only known shapes are saved, by whoever manages links", async () => {
      const { draftVersion } = await s.admin()
      assert.equal((await s.call("POST", "online/store/draft", s.boss, { section: "slips", values: { slips: { receipt: true, packing: true, link: "https://outro.test" } }, draftVersion })).status, 400)
      const clerk = await s.employee("atendente", ["orders.view", "store.content"])
      assert.equal((await s.call("POST", "online/store/draft", clerk, { section: "slips", values: { slips: { receipt: false, packing: false, link: "" } }, draftVersion })).status, 403)
    })
  } finally { setStoreDomain(""); await s.close() }
})
