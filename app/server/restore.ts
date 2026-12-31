import { spawn } from "node:child_process"
import { existsSync, mkdtempSync, openSync, readFileSync, readSync, closeSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { MiddlewareHandler } from "hono"
import { dueBackup, readSchedule } from "./backupSchedule.ts"
import type { RestorePreview } from "../src/backups.ts"
import { connectionSettings } from "../src/settings.ts"
import { BackupError, backupFolder, backupPath, clearInterrupted, copyRecord, createBackup, inspectBackup, keyBeside, labels, listBackups, tool, type Inspection } from "./backups.ts"
import { includedMigrations } from "./copyData.ts"
import { db } from "./db.ts"
import { ordersChanged } from "./live.ts"
import { ensureMenu } from "./menu.ts"
import { clearRehearsals, rehearse, rehearsalDue } from "./rehearsal.ts"
import { sendOutside } from "./outside.ts"
import { appDirectory } from "./paths.ts"
import { adoptSettings, keepSettings } from "./settings.ts"
import { screenStations } from "../src/stations.ts"
import { activeStations } from "./stations.ts"
import { keepWithdrawals, withdrawals } from "./crm/privacy.ts"
import { keepRefusals, refusals as whatsappRefusals } from "./messaging/live/privacy.ts"
import { doors, keepClosed } from "./store/personal.ts"

let working = false
/** One copy, import or restore at a time. */
export async function exclusive<T>(work: () => Promise<T>) {
  if (working) throw new BackupError("Aguarde a operação em andamento.")
  working = true
  try { return await work() } finally { working = false }
}

let restoring = false
/** Neither the copy nor the previous data could be put in place. Only a new start gets out of it. */
let stuck = false
let requests = 0
/** Refuses every API request while the data is being replaced and counts the ones still running. */
export const pauseWhileRestoring: MiddlewareHandler = async (c, next) => {
  if (restoring) return c.json({ error: "Restaurando os dados. Aguarde." }, 503)
  requests++
  try { await next() } finally { requests-- }
}

async function othersFinished() {
  // The request that asked for the restore is still counted.
  for (const limit = Date.now() + 15_000; requests > 1;) {
    if (Date.now() > limit) throw new BackupError("Há operações em andamento. Tente novamente.")
    await new Promise(done => setTimeout(done, 50))
  }
}

export function checkCompatible(copy: Inspection, demo: boolean) {
  const included = includedMigrations()
  if (copy.migrations.some(name => !included.includes(name)))
    throw new BackupError("Esta cópia é de uma versão mais nova do Primos. Atualize este computador primeiro.")
  if (copy.demo !== demo)
    throw new BackupError(copy.demo ? "Esta cópia é de uma base de demonstração." : "Esta base é de demonstração e não recebe dados reais.")
}

export async function previewRestore(name: string, demo: boolean): Promise<RestorePreview> {
  const copy = await inspectBackup(backupPath(name))
  checkCompatible(copy, demo)
  const [orders, customers] = await Promise.all([db.order.count(), db.customer.count()])
  return { copy: { orders: copy.orders, customers: copy.customers, logins: copy.logins }, current: { orders, customers } }
}

const clear = `
SET LOCAL lock_timeout = '10s';
SET LOCAL client_min_messages = warning;
DO $$ DECLARE item record; BEGIN
  FOR item IN SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('DROP TABLE public.%I CASCADE', item.name);
  END LOOP;
  FOR item IN SELECT typname AS name FROM pg_type WHERE typnamespace = 'public'::regnamespace AND typtype = 'e' LOOP
    EXECUTE format('DROP TYPE public.%I CASCADE', item.name);
  END LOOP;
END $$;
`
// Access revoked after the copy was made must not come back, and old slips must not print again.
// Nor must this computer take the copy's address, even if a power cut comes before its own is put back.
// Older copies may lack some of these tables. Unfinished orders (OrderDraft) go with their devices.
const secure = `
DO $$ BEGIN
  IF to_regclass('public."StaffSession"') IS NOT NULL THEN DELETE FROM public."StaffSession"; END IF;
  IF to_regclass('public."Device"') IS NOT NULL THEN DELETE FROM public."Device"; END IF;
  IF to_regclass('public."PrintAgent"') IS NOT NULL THEN
    UPDATE public."PrintAgent" SET "tokenHash" = NULL, "codeHash" = NULL, "codeExpiresAt" = NULL; END IF;
  IF to_regclass('public."Setting"') IS NOT NULL THEN
    DELETE FROM public."Setting" WHERE name IN (${connectionSettings.map(name => `'${name}'`).join(", ")}); END IF;
  -- Customers sign in again, no code from the counter or by e-mail works, and the store opens only when someone opens it here.
  IF to_regclass('public."StoreSession"') IS NOT NULL THEN DELETE FROM public."StoreSession"; DELETE FROM public."StoreLinkCode"; END IF;
  IF to_regclass('public."StoreEmailCode"') IS NOT NULL THEN DELETE FROM public."StoreEmailCode"; END IF;
  -- Customers were already told, or the order ended long ago.
  IF to_regclass('public."StorePush"') IS NOT NULL THEN DELETE FROM public."StorePush"; END IF;
  IF to_regclass('public."TableVisit"') IS NOT NULL THEN UPDATE public."TableVisit" SET "closedAt" = now() WHERE "closedAt" IS NULL; END IF;
  IF to_regclass('public."StoreState"') IS NOT NULL THEN UPDATE public."StoreState" SET accepting = false, pause = NULL, "pausedUntil" = NULL, revision = revision + 1; END IF;
  -- Publications scheduled in the copy belong to another day. Older copies have no such column.
  IF EXISTS (SELECT FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'StoreState' AND column_name = 'dueAt') THEN
    UPDATE public."StoreState" SET due = NULL, "dueAt" = NULL, "dueProblem" = ''; END IF;
  IF EXISTS (SELECT FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'StoreState' AND column_name = 'today') THEN
    UPDATE public."StoreState" SET today = NULL; END IF;
  -- Money paid for a request still waiting in the copy may have been accepted or given back since. Someone looks first.
  IF EXISTS (SELECT FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'PixCharge' AND column_name = 'onlineId') THEN
    UPDATE public."PixCharge" c SET problem = 'Pago antes de restaurar uma cópia' FROM public."OnlineOrder" o WHERE o.id = c."onlineId" AND o.state::text = 'submitted' AND c.state = 'confirmed' AND c.problem IS NULL;
    UPDATE public."OnlineOrder" SET state = 'expired', message = 'O pagamento não foi concluído a tempo.', "decidedAt" = now(), "decidedBy" = 'restauração' WHERE state::text = 'paying'; END IF;
  -- Requests waiting in the copy were answered, or given up, long ago.
  IF to_regclass('public."OnlineOrder"') IS NOT NULL THEN
    UPDATE public."OnlineOrder" SET state = 'expired', issue = NULL, message = 'O restaurante não respondeu a tempo.', "decidedAt" = now() WHERE state = 'submitted'; END IF;
  -- Food booked for a time already past was served, or never will be. No slip comes out for it.
  IF to_regclass('public."OnlineOrder"') IS NOT NULL THEN
    UPDATE public."Order" o SET "heldUntil" = NULL FROM public."OnlineOrder" w WHERE w."orderId" = o.id AND o."heldUntil" <= now()
      -- One that waits for its Pix keeps waiting for the Caixa. Older copies have no such column.
      AND to_jsonb(o)->>'awaitingPix' IS DISTINCT FROM 'true'; END IF;
  -- A refund on its way in the copy may have arrived since. Someone looks before it is sent.
  IF to_regclass('public."PixRefund"') IS NOT NULL THEN UPDATE public."PixRefund" SET state = 'review', "checkAt" = NULL WHERE state = 'pending'; END IF;
  -- Nobody is answered from an old copy. What it was about to send is dropped, its summaries end, and every chat waits for the team.
  IF to_regclass('public."WaChat"') IS NOT NULL THEN
    UPDATE public."WaOutbound" SET state = 'canceled', problem = 'Dados restaurados', due = NULL WHERE state IN ('queued', 'approval', 'sending', 'uncertain');
    UPDATE public."WaOutbound" SET due = NULL WHERE due IS NOT NULL;
    UPDATE public."WaQuote" SET state = 'void' WHERE state IN ('open', 'paying', 'ending');
    UPDATE public."WaMessage" SET "handledAt" = now() WHERE "handledAt" IS NULL;
    UPDATE public."WaChat" SET state = 'waiting', reason = 'Dados restaurados', assignee = NULL, "leaseId" = NULL, "leaseUntil" = NULL, version = version + 1;
    UPDATE public."WaState" SET stopped = true, "stoppedBy" = 'restauração', "stoppedAt" = now(), "sendProblem" = '', "aiProblem" = ''; END IF;
  -- No link to the store works, nothing that was coming back from it goes on, and only which order came from which chat is kept.
  IF to_regclass('public."WaStoreSession"') IS NOT NULL THEN
    DELETE FROM public."WaStoreSession" WHERE "onlineId" IS NULL;
    UPDATE public."WaStoreSession" SET "browserHash" = NULL, cart = NULL; END IF;
  IF EXISTS (SELECT FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'WaOutbound' AND column_name = 'sealed') THEN
    UPDATE public."WaOutbound" SET sealed = NULL WHERE sealed IS NOT NULL; END IF;
  -- What was open on a card machine ended long ago. Nothing is asked or recorded for it now.
  IF to_regclass('public."MachineCharge"') IS NOT NULL THEN UPDATE public."MachineCharge" SET state = 'failed', "finishedAt" = now() WHERE state IN ('creating', 'waiting', 'check');
    UPDATE public."MachineCharge" SET "checkAt" = NULL; END IF;
  IF to_regclass('public."PrintJob"') IS NOT NULL THEN
    UPDATE public."PrintJob" SET status = 'uncertain', note = 'Dados restaurados. Confira o papel.'
      WHERE status IN ('pending', 'retry', 'sending'); END IF;
END $$;
`

/*
 * Replacing the data is one transaction, and putting back what belongs to this computer is another. A power cut between
 * them would open the restaurant on the copy without its screens, and with customers who had asked not to be contacted.
 * So the first one leaves a mark inside the database itself, which the second removes: it can never disagree with the data.
 * It is the comment of the schema, since a copy brings no other object back.
 */
const mark = "primos-restaurando:", usual = "standard public schema"
const comment = (text: string) => `
DO $$ BEGIN COMMENT ON SCHEMA public IS '${text}';
EXCEPTION WHEN insufficient_privilege THEN RAISE WARNING 'schema comment not changed'; END $$;
`

/** Replaces every table with the ones in the copy, in one transaction: it all happens or nothing does. safety: this is not finished until that mark is gone. */
export async function replaceData(file: string, securing: boolean, safety?: string) {
  if (safety && !/^[\w.-]+$/.test(safety)) throw new Error("Unexpected copy name")
  const folder = mkdtempSync(join(backupFolder, "restaurar-"))
  const [before, data, after] = ["before.sql", "data.sql", "after.sql"].map(name => join(folder, name))
  try {
    const script = await tool("pg_restore", ["-n", "public", "--no-owner", "--no-acl", "--no-comments", "-f", data, file])
    if (!script.ok) throw new Error(script.errors)
    // \restrict stops a crafted copy from running psql commands. PostgreSQL 17.6 and later write it.
    const start = Buffer.alloc(400), handle = openSync(data, "r")
    try { readSync(handle, start) } finally { closeSync(handle) }
    if (!/^\\restrict \w+\r?$/m.test(start.toString("latin1"))) throw new BackupError("Atualize as ferramentas do PostgreSQL para 17.6 ou mais nova.")
    writeFileSync(before, clear)
    writeFileSync(after, (securing ? secure : "") + comment(safety ? mark + safety : usual))
    // Idle pooled connections would keep prepared statements for the old tables.
    await db.$disconnect()
    const applied = await tool("psql", ["-X", "-q", "-1", "-v", "ON_ERROR_STOP=1", "-f", before, "-f", data, "-f", after], { connect: true })
    if (!applied.ok) throw new Error(applied.errors)
  } finally { rmSync(folder, { recursive: true, force: true }) }
}

async function migrate() {
  const child = spawn(process.execPath, [join(appDirectory, "node_modules", "prisma", "build", "index.js"), "migrate", "deploy"],
    { cwd: appDirectory, env: { ...process.env, CHECKPOINT_DISABLE: "1" }, windowsHide: true, stdio: "ignore" })
  const code = await new Promise((done, fail) => { child.once("error", fail); child.once("close", done) })
  if (code !== 0) throw new Error("Migrations failed after restoring")
}

/**
 * Before anyone connects: a restore cut in the middle is undone with the copy saved just before it, so it happened whole or
 * not at all. The next try starts from the beginning.
 */
export async function undoInterrupted() {
  const [{ text }] = await db.$queryRaw<{ text: string | null }[]>`SELECT obj_description('public'::regnamespace, 'pg_namespace') AS text`
  if (!text?.startsWith(mark)) return false
  const name = text.slice(mark.length), by = { actor: "Servidor", deviceId: "servidor" }
  const safety = listBackups().find(copy => copy.name === name)
  if (safety) {
    console.log("Uma restauração foi interrompida. Voltando aos dados de antes.")
    const file = backupPath(name), { migrations } = await inspectBackup(file)
    // Whatever is there now is kept too. Without room for that, Primos does not open instead of guessing.
    // Once: if going back fails at every start, repeated copies would push out the very one it needs.
    if (!listBackups().some(copy => copy.kind === "safety" && copy.createdAt > safety.createdAt)) await createBackup(labels.safety)
    await replaceData(file, false)
    if (includedMigrations().some(migration => !migrations.includes(migration))) await migrate()
  } else await db.$executeRawUnsafe(comment(usual))
  await db.managementEvent.create({ data: { ...by, action: "Restauração interrompida", target: name,
    detail: safety ? "Os dados de antes voltaram" : "A cópia de antes não foi encontrada. Confira os dados e registre as telas de novo" } })
  return true
}

export type Workers = { start: () => void; stop: () => void }

/**
 * Saves the current data, then replaces it with the copy. Screens registered now stay registered and those
 * only in the copy do not come back. This computer's address and integration keys stay too. Every employee signs
 * in again, with the accounts of the copy.
 */
export async function restoreBackup(name: string, by: { actor: string; deviceId: string }, demo: boolean, workers: Workers, singleServer = false) {
  const file = backupPath(name)
  const imported = name.endsWith(`-${labels.imported}.dump`)
  if (imported && !singleServer) throw new BackupError("Confirme que nenhum outro servidor vai receber pedidos deste restaurante.")
  const copy = await inspectBackup(file)
  checkCompatible(copy, demo)
  restoring = true
  workers.stop()
  try {
    await othersFinished()
    const safety = await createBackup(labels.safety)
    const [devices, agents, settings, refusals] = [await db.device.findMany(), await db.printAgent.findMany(), await db.setting.findMany(), await withdrawals()], closed = await doors(), silent = await whatsappRefusals()
    try { await replaceData(file, true, safety.name) } catch (error) {
      console.error("Restore not applied:", error instanceof Error ? error.message : error)
      throw error instanceof BackupError ? error : new BackupError("Não foi possível restaurar. Nada foi alterado.")
    }
    try {
      if (includedMigrations().some(migration => !copy.migrations.includes(migration))) await migrate()
      await db.$transaction(async tx => {
        // A kitchen screen keeps the stations the copy has in use. Without any of them it is set up again.
        const stations = await activeStations(tx)
        await tx.device.createMany({ data: devices.flatMap(d => {
          const [station = null, ...otherStations] = screenStations(d).filter(id => stations.has(id))
          return d.station && !station ? [] : [{ ...d, station, otherStations }]
        }) })
        for (const { id, name, tokenHash, codeHash, codeExpiresAt } of agents)
          await tx.printAgent.updateMany({ where: { id, name }, data: { tokenHash, codeHash, codeExpiresAt } })
        if (existsSync(keyBeside(file))) await adoptSettings(tx, readFileSync(keyBeside(file)))
        await keepSettings(tx, settings)
        await keepWithdrawals(tx, refusals, by)
        await keepClosed(tx, closed)
        await keepRefusals(tx, silent)
        await tx.managementEvent.create({ data: { ...by, action: "Dados restaurados", target: name,
          detail: "Cópia anterior: " + safety.name + (imported ? ". Servidor único confirmado pela equipe." : "") } })
        await tx.$executeRawUnsafe(comment(usual))
      })
      await ensureMenu()
    } catch (error) {
      console.error("Restored data not usable, returning to the previous data:", error instanceof Error ? error.message : error)
      try { await replaceData(safety.file, false) } catch (again) {
        // The copy's data is in place, marked as unfinished, and the next start goes back. Until then nobody may add an
        // order that going back would erase, so the server stays closed.
        console.error("Previous data not back yet:", again instanceof Error ? again.message : again)
        stuck = true
        if (!process.env.NODE_TEST_CONTEXT) setTimeout(() => process.exit(1), 1000)
        throw new BackupError("A restauração não terminou. O Primos vai abrir de novo e voltar aos dados de antes. Confira o espaço no disco.")
      }
      throw new BackupError("Não foi possível usar esta cópia. Os dados anteriores foram mantidos.")
    }
  } finally {
    if (!stuck) {
      restoring = false
      workers.start()
      ordersChanged()
    }
  }
}

let timer: NodeJS.Timeout | undefined
/** Kept on disk: a restart does not make a failed copy good. */
export const dailyFailed = () => !!copyRecord().daily?.problem

/** The first copy of each São Paulo day takes precedence, including at midnight during service. */
export async function dailyBackup(now = Date.now()) {
  if (working || restoring) return
  const label = dueBackup(listBackups(), readSchedule().schedule, now)
  if (!label) return
  try {
    await exclusive(async () => {
      const copy = await createBackup(label)
      if (label === labels.auto && rehearsalDue(now)) await rehearse(copy.file)
    })
    return true
  } catch (error) {
    console.error("Automatic backup failed:", error instanceof Error ? error.message : error)
  }
}

/** Check local slots every minute, but don't probe a disconnected drive every minute. */
let retryAt = 0
export async function checkBackups() {
  if (working || restoring) return
  const saved = await dailyBackup()
  if (!saved && Date.now() < retryAt) return
  retryAt = Date.now() + 30 * 60_000
  await sendOutside()
}

export function startBackups() {
  // Test databases share the project folder and are thrown away.
  if (timer || process.env.PRIMOS_TEST === "1") return
  clearInterrupted()
  void exclusive(clearRehearsals).catch(() => console.error("Rehearsal cleanup failed."))
  timer = setInterval(() => void checkBackups().catch(() => {}), 60_000).unref()
}
