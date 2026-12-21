import { createReadStream } from "node:fs"
import { stat } from "node:fs/promises"
import { Readable } from "node:stream"
import type { ReadableStream } from "node:stream/web"
import { z } from "zod"
import { exportNames, exportsList, type BackupsView } from "../../src/backups.ts"
import { financialDate, validPeriod } from "../../src/finance.ts"
import { backupPath, createBackup, importBackup, listBackups } from "../backups.ts"
import { db } from "../db.ts"
import { exportCsv, importCustomers } from "../exports.ts"
import { dailyFailed, exclusive, previewRestore, restoreBackup, type Workers } from "../restore.ts"
import { InputError, loopbackHosts, operator, parse, peer, readBounded, readJson, type Api, type RequestContext } from "./context.ts"

const isLocal = (c: RequestContext) => loopbackHosts.has(peer(c))
// Whole-database files hold customer data and password hashes. The LAN may use plain HTTP.
function localOperator(c: RequestContext) {
  const { actor, deviceId } = operator(c, "data.manage", true)
  if (!isLocal(c)) throw new InputError("Use os dados no computador do servidor.", 403)
  return { actor, deviceId }
}
const copyName = z.strictObject({ name: z.string().min(1).max(200) })
const exportInput = z.strictObject({ name: z.enum(exportNames), from: z.iso.date(), to: z.iso.date() })
  .refine(({ name, from, to }) => !exportsList[name].period || validPeriod(from, to, financialDate(Date.now())))
const importInput = z.strictObject({ save: z.enum(["1"]).optional() })

export function registerData(app: Api, demo: boolean, workers: Workers) {
  const audit = (by: { actor: string; deviceId: string }, action: string, target: string, detail = "") =>
    db.managementEvent.create({ data: { ...by, action, target, detail } })
  const view = (c: RequestContext): BackupsView =>
    ({ local: isLocal(c), copies: listBackups(), daily: !demo, dailyFailed: dailyFailed() })

  app.get("/api/data", c => {
    operator(c, "data.manage", true)
    return c.json(view(c))
  })
  app.post("/api/data/backup", async c => {
    const by = localOperator(c)
    const { name } = await exclusive(() => createBackup())
    await audit(by, "Cópia de segurança salva", name)
    return c.json(view(c))
  })
  app.post("/api/data/backup/import", async c => {
    const by = localOperator(c)
    const { body } = c.req.raw
    if (!body) throw new InputError()
    const name = await exclusive(() => importBackup(Readable.fromWeb(body as ReadableStream)))
    await audit(by, "Cópia de segurança importada", name)
    return c.json({ name, ...view(c) })
  })
  app.get("/api/data/backup/file", async c => {
    const by = localOperator(c)
    const { name } = parse(copyName, c.req.query())
    const file = backupPath(name)
    const { size } = await stat(file)
    await audit(by, "Cópia de segurança baixada", name)
    return c.body(Readable.toWeb(createReadStream(file)) as globalThis.ReadableStream, 200,
      { "content-type": "application/octet-stream", "content-length": String(size) })
  })
  app.get("/api/data/restore", async c => {
    localOperator(c)
    return c.json(await previewRestore(parse(copyName, c.req.query()).name, demo))
  })
  app.post("/api/data/restore", async c => {
    const by = localOperator(c)
    const { name } = parse(copyName, await readJson(c))
    await exclusive(() => restoreBackup(name, by, demo, workers))
    return c.json({ ok: true })
  })
  app.get("/api/data/export", async c => {
    const by = localOperator(c)
    const { name, from, to } = parse(exportInput, c.req.query(), "Escolha até 366 dias, sem datas futuras.")
    const csv = await exportCsv(name, from, to)
    await audit(by, "Planilha exportada", exportsList[name].label, exportsList[name].period ? from + " a " + to : "")
    return c.body(csv, 200, { "content-type": "text/csv; charset=utf-8" })
  })
  // Without save it only reports what the file would add.
  app.post("/api/data/customers", async c => {
    const by = localOperator(c)
    const { save } = parse(importInput, c.req.query())
    const result = await importCustomers(await readBounded(c.req.raw.body, 10_000_000), by.actor, save === "1")
    if (save && result.added) await audit(by, "Clientes importados", String(result.added))
    return c.json(result)
  })
}
