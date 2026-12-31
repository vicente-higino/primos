import { createReadStream } from "node:fs"
import { stat } from "node:fs/promises"
import { Readable } from "node:stream"
import type { ReadableStream } from "node:stream/web"
import { z } from "zod"
import { exportNames, exportsList, outsidePassword, partNames, type BackupsView } from "../../src/backups.ts"
import { activityText } from "../../src/updates.ts"
import { financialDate, validPeriod } from "../../src/finance.ts"
import { backupPath, createBackup, importBackup, latestCurrent, listBackups } from "../backups.ts"
import { db } from "../db.ts"
import { exportCsv, importCustomers } from "../exports.ts"
import { refuseWhileCounting } from "../cash.ts"
import { isEncrypted, outsideView, removeOutside, sendOutside, setOutside, testOutside, unlockUpload } from "../outside.ts"
import { backupHealth } from "../backupHealth.ts"
import { readSchedule, saveSchedule, scheduleInput } from "../backupSchedule.ts"
import { rehearse, rehearsalStatus } from "../rehearsal.ts"
import { dailyFailed, exclusive, previewRestore, restoreBackup, type Workers } from "../restore.ts"
import { importFrom, previewParts } from "../partial.ts"
import { checkUpdates, installNow, startUpdate, updateView } from "../updates.ts"
import { InputError, operator, outside, parse, readBounded, readJson, trusted, type Api, type RequestContext } from "./context.ts"

// Whole-database files hold customer data and password hashes. The LAN may use plain HTTP.
function localOperator(c: RequestContext) {
  const { actor, deviceId } = operator(c, "data.manage", true)
  if (!trusted(c)) throw new InputError("Use os dados no computador do servidor.", 403)
  return { actor, deviceId }
}
const copyName = z.strictObject({ name: z.string().min(1).max(200) })
const restoreInput = copyName.extend({ singleServer: z.boolean().optional() })
const partsInput = z.strictObject({ name: copyName.shape.name, parts: z.array(z.enum(partNames)).min(1).max(partNames.length) })
const exportInput = z.strictObject({ name: z.enum(exportNames), from: z.iso.date(), to: z.iso.date() })
  .refine(({ name, from, to }) => !exportsList[name].period || validPeriod(from, to, financialDate(Date.now())))
const outsideInput = z.strictObject({ folder: z.string().trim().min(3).max(240),
  password: z.string().min(outsidePassword.min).max(outsidePassword.max).optional() })
const updateInput = z.strictObject({ version: z.string().max(20), again: z.boolean().optional() })
const importInput = z.strictObject({ save: z.enum(["1"]).optional() })

export function registerData(app: Api, demo: boolean, workers: Workers) {
  const audit = (by: { actor: string; deviceId: string }, action: string, target: string, detail = "") =>
    db.managementEvent.create({ data: { ...by, action, target, detail } })
  const view = async (c: RequestContext): Promise<BackupsView> =>
    ({ health: backupHealth(Date.now(), demo), local: trusted(c), remote: !!outside(c), copies: listBackups(), rehearsal: rehearsalStatus(), daily: !demo,
      schedule: readSchedule().schedule, dailyFailed: dailyFailed(), outside: await outsideView() })

  app.get("/api/data", async c => {
    operator(c, "data.manage", true)
    return c.json(await view(c))
  })
  app.get("/api/data/update", async c => {
    operator(c, "data.manage", true)
    return c.json(updateView(trusted(c)))
  })
  app.post("/api/data/update/check", async c => {
    localOperator(c)
    await checkUpdates()
    return c.json(updateView(true))
  })
  app.post("/api/data/update", async c => {
    const by = localOperator(c)
    const { version, again } = parse(updateInput, await readJson(c))
    await startUpdate(version, again)
    await audit(by, "Atualização iniciada", version, again ? "De novo, depois de voltar" : "")
    return c.json(updateView(true))
  })
  app.post("/api/data/update/install", async c => {
    const by = localOperator(c)
    parse(z.strictObject({}), await readJson(c))
    const { activity } = updateView(true)
    installNow()
    await audit(by, "Instalação da atualização confirmada", "", activity ? activityText(activity) : "")
    return c.json(updateView(true))
  })
  app.post("/api/data/backup/schedule", async c => {
    const by = localOperator(c)
    const schedule = parse(scheduleInput, await readJson(c), "Escolha a frequência e informe horários diferentes para início e fim.")
    await exclusive(async () => {
      saveSchedule(schedule)
      await audit(by, "Horário das cópias alterado", schedule.mode === "window" ? `Das ${schedule.start} às ${schedule.end}`
        : schedule.mode === "hourly" ? "A cada hora" : "Só diária")
    })
    return c.json(await view(c))
  })
  app.post("/api/data/backup", async c => {
    const by = localOperator(c)
    const { name } = await exclusive(() => createBackup())
    await audit(by, "Cópia de segurança salva", name)
    // A failure outside shows in the view. The local copy is done either way.
    await sendOutside().catch(() => {})
    return c.json(await view(c))
  })
  app.post("/api/data/backup/rehearse", async c => {
    const by = localOperator(c)
    parse(z.strictObject({}), await readJson(c))
    const { name, result } = await exclusive(async () => {
      const copy = await createBackup()
      await rehearse(copy.file)
      return { name: copy.name, result: rehearsalStatus()?.result }
    })
    await audit(by, "Ensaio de restauração", name, result === "passed" ? "Concluído" : "Não concluído")
    await sendOutside().catch(() => {})
    return c.json(await view(c))
  })
  app.post("/api/data/outside", async c => {
    const by = localOperator(c)
    const { folder, password } = parse(outsideInput, await readJson(c), `Use uma senha de ${outsidePassword.min} a ${outsidePassword.max} caracteres.`)
    await setOutside(folder, password)
    await audit(by, "Cópia externa configurada", "", password ? "Senha nova" : "")
    if (!latestCurrent()) await exclusive(() => createBackup())
    await sendOutside().catch(() => {})
    return c.json(await view(c))
  })
  app.post("/api/data/outside/send", async c => {
    localOperator(c)
    if (!latestCurrent()) await exclusive(() => createBackup())
    await sendOutside()
    return c.json(await view(c))
  })
  app.post("/api/data/outside/test", async c => {
    const by = localOperator(c)
    const { password } = parse(z.strictObject({ password: z.string().min(1).max(outsidePassword.max) }), await readJson(c))
    const result = await exclusive(() => testOutside(password))
    await audit(by, "Teste da cópia externa", "", result === "passed" ? "Concluído" : "Não concluído")
    return c.json({ ...await view(c), test: { result } })
  })
  app.post("/api/data/outside/remove", async c => {
    const by = localOperator(c)
    removeOutside()
    await audit(by, "Cópia externa desligada", "")
    return c.json(await view(c))
  })
  app.post("/api/data/backup/import", async c => {
    const by = localOperator(c)
    const { body } = c.req.raw
    if (!body) throw new InputError()
    // Sent as a header because the body is the file. Encoded, since headers take only plain letters.
    let password = ""
    try { password = decodeURIComponent(c.req.header("x-copy-password") ?? "") } catch { throw new InputError() }
    if (password.length > outsidePassword.max) throw new InputError()
    const name = await exclusive(() => importBackup(Readable.fromWeb(body as ReadableStream), async file => {
      if (!await isEncrypted(file)) return null
      if (!password) throw new InputError("Informe a senha desta cópia.", 409)
      return unlockUpload(file, password)
    }))
    await audit(by, "Cópia de segurança importada", name)
    return c.json({ name, ...await view(c) })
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
    const { name, singleServer } = parse(restoreInput, await readJson(c))
    await exclusive(() => restoreBackup(name, by, demo, workers, singleServer))
    return c.json({ ok: true })
  })
  app.get("/api/data/parts", async c => {
    const by = localOperator(c)
    return c.json(await previewParts(parse(copyName, c.req.query()).name, demo, by))
  })
  app.post("/api/data/parts", async c => {
    const by = localOperator(c)
    const { name, parts } = parse(partsInput, await readJson(c), "Escolha o que importar.")
    await exclusive(() => importFrom(name, parts, by, demo))
    return c.json(await view(c))
  })
  app.get("/api/data/export", async c => {
    const by = localOperator(c)
    const { name, from, to } = parse(exportInput, c.req.query(), "Escolha até 366 dias, sem datas futuras.")
    if (name !== "customers" && name !== "menu" && name !== "stock") await refuseWhileCounting(c.var.staff!, to)
    const csv = await exportCsv(name, from, to, c.var.access!["payments.fees"])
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
