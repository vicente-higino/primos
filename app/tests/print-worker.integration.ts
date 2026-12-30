import assert from "node:assert/strict"
import test from "node:test"
import { spawnSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { db } from "../server/db.ts"
import { holdOldJobs, processOne, recoverJobs } from "../server/printing/worker.ts"
import { isolated } from "./operations.ts"

test("virtual captures, FIFO, competing workers, recovery and bounded fallback", { skip: !isolated }, async () => {
  try {
    const other = await db.printer.create({ data: { name: "Reserva", stations: [], triggers: [] } })
    const create = (printerId = 1) => db.printJob.create({ data: { printerId, kind: "test", target: "virtual",
      event: randomUUID(), label: "Teste", content: "Feijão" } })
    const read = (id: number) => db.printJob.findUniqueOrThrow({ where: { id } })
    const first = await create()
    let sends = 0
    await Promise.all(Array.from({ length: 6 }, () => processOne(async () => {
      sends++
      await new Promise(resolve => setTimeout(resolve, 50))
      return { status: "captured", note: "Teste", output: "Uma vez" }
    })))
    assert.equal(sends, 1)
    assert.equal((await read(first.id)).attempts, 1)
    await db.printer.update({ where: { id: 1 }, data: { simulation: "paper", backupId: other.id } })
    const jam = await create()
    const blocked = await create()
    const independent = await create(other.id)
    await processOne()
    assert.equal((await read(jam.id)).status, "retry")
    await processOne()
    assert.equal((await read(independent.id)).output, "Feijão")
    assert.equal((await read(blocked.id)).attempts, 0)
    for (let i = 0; i < 2; i++) {
      await db.printJob.update({ where: { id: jam.id }, data: { availableAt: new Date() } })
      await processOne()
    }
    assert.equal((await read(jam.id)).status, "redirected")
    await db.printer.update({ where: { id: 1 }, data: { simulation: "unknown" } })
    await processOne()
    await processOne()
    assert.equal((await read(blocked.id)).status, "uncertain")
    assert.equal((await db.printJob.findFirstOrThrow({ where: { event: "backup:" + jam.id } })).output, "Feijão")
    const crashed = await create()
    await db.printJob.update({ where: { id: crashed.id }, data: { status: "sending", updatedAt: new Date(0) } })
    await recoverJobs()
    assert.equal((await read(crashed.id)).status, "uncertain")
    assert.equal(await processOne(), false)
    assert.equal(await db.printJob.count(), 6)

    // Simulate process termination after the claim was committed but before acknowledgement.
    const interrupted = await create(other.id)
    const pending = await create(other.id)
    const run = (source: string) => spawnSync(process.execPath, ["--input-type=module", "-e",
      'import { processOne, recoverJobs } from "./server/printing/worker.ts";' + source],
      { windowsHide: true, timeout: 15000, encoding: "utf8" })
    const crashedWorker = run("await processOne(async () => process.exit(17))")
    assert.equal(crashedWorker.status, 17, crashedWorker.stderr)
    assert.equal((await read(interrupted.id)).status, "sending")
    await db.printJob.update({ where: { id: interrupted.id }, data: { updatedAt: new Date(0) } })
    const replacement = run("await recoverJobs(); await processOne(); process.exit(0)")
    assert.equal(replacement.status, 0, replacement.stderr)
    assert.equal((await read(interrupted.id)).status, "uncertain")
    assert.equal((await read(interrupted.id)).attempts, 1)
    assert.equal((await read(pending.id)).output, "Feijão")

    await db.printer.update({ where: { id: 1 }, data: { simulation: "offline", backupId: null } })
    const offline = await create()
    await processOne()
    assert.match((await read(offline.id)).note, /desconectada/)
    await db.printer.update({ where: { id: 1 }, data: { simulation: "normal" } })
    await db.printJob.update({ where: { id: offline.id }, data: { availableAt: new Date() } })
    await processOne()
    assert.equal((await read(offline.id)).output, "Feijão")
    assert.equal((await read(offline.id)).attempts, 2)

    // A slip that waited too long, as on a paused printer, never comes out by itself. One from a moment ago still does.
    const stale = await create()
    const recent = await create()
    const waited = (id: number, minutes: number) => db.printJob.update({ where: { id }, data: { availableAt: new Date(Date.now() - minutes * 60_000) } })
    await waited(stale.id, 31)
    await waited(recent.id, 29)
    assert.equal(await processOne(), false, "not even before the queue is reviewed")
    assert.equal((await holdOldJobs()).count, 1)
    await processOne()
    assert.equal((await read(stale.id)).status, "failed")
    assert.match((await read(stale.id)).note, /30 minutos/)
    assert.equal((await read(recent.id)).output, "Feijão")
    // Trying again starts a new wait, whatever its age.
    await db.printJob.update({ where: { id: stale.id }, data: { status: "pending", availableAt: new Date() } })
    assert.equal((await holdOldJobs()).count, 0)
    await processOne()
    assert.equal((await read(stale.id)).output, "Feijão")
  } finally { await db.$disconnect() }
})
