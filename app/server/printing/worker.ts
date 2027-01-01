import { db } from "../db.ts"
import { ordersChanged } from "../live.ts"
import { monitorPaper, sendToPrinter, type Outcome } from "./adapters.ts"
import { closeAgents, openAgents } from "./agents.ts"
import { agentTarget, paperPrefix } from "../../src/printing.ts"
import type { PrintJob, Printer } from "../../generated/prisma/client.ts"

const waiting = ["pending", "retry"]
/** What tells the kitchen what to prepare, pack or stop. */
export const kitchenKinds = ["order", "kitchen", "addition", "correction", "cancel", "packing"]
/** Minutes a slip may wait, such as on a paused printer, before a person decides whether it is still needed. */
const patience = 30
const oldest = () => new Date(Date.now() - patience * 60_000)
// One outstanding write per printer. Other printers continue while one is offline or out of paper.
async function claim() {
  return db.$transaction(async tx => {
    const [next] = await tx.$queryRaw<{ id: number }[]>`
      SELECT j.id FROM "PrintJob" j JOIN "Printer" p ON p.id = j."printerId"
      WHERE p.enabled AND j.status IN ('pending','retry') AND j."availableAt" > ${oldest()}
        -- Nothing waits more than seconds. A time further ahead was written before this computer's clock was set back.
        AND (j."availableAt" <= now() OR j."availableAt" > now() + interval '1 minute')
        AND NOT EXISTS (SELECT FROM "PrintJob" prev WHERE prev."printerId" = p.id
          AND (prev.status = 'sending' OR (prev.status IN ('pending','retry') AND prev.id < j.id)))
      ORDER BY j.id LIMIT 1 FOR UPDATE OF p, j SKIP LOCKED`
    if (!next) return null
    return tx.printJob.update({ where: { id: next.id }, data: { status: "sending", attempts: { increment: 1 } },
      include: { printer: true } })
  })
}

// A crash after submitting bytes is indistinguishable from a crash just before submission.
// Keep those jobs for a person to check. Never retry an uncertain write.
// One from before this server started has nobody sending it any more, and it holds every other slip of its printer.
export async function recoverJobs() {
  const now = Date.now(), started = now - performance.now()
  return db.printJob.updateMany({ where: { status: "sending", OR: [{ updatedAt: { lt: new Date(Math.max(now - 90000, started)) } }, { updatedAt: { gt: new Date(now + 60000) } }] },
    data: { status: "uncertain", note: "Envio interrompido. Confira o papel." } })
}

/** Slips that waited too long become failures to check instead of coming out hours later. Trying again starts a new wait. */
export async function holdOldJobs() {
  return db.printJob.updateMany({ where: { status: { in: waiting }, availableAt: { lte: oldest() } },
    data: { status: "failed", note: `Mais de ${patience} minutos na fila. Confira se ainda precisa sair.` } })
}

/**
 * A correction or cancellation made while this slip was on its way. The newer slip already says what to prepare. The same
 * revision on another printer replaces nothing.
 */
async function replaced({ id, orderId, station, stations, revision, kind }: PrintJob) {
  if (!orderId) return false
  const newer = kind === "packing" ? ["packing", "correction", "cancel"] : ["correction", "cancel"]
  return !!await db.printJob.findFirst({ select: { id: true }, where: { orderId, ...(revision === null ? { id: { gt: id }, station, kind: { in: newer } }
    : { revision: { gt: revision }, OR: [{ kind: "cancel" }, kind === "order" ? { kind } : stations.length ? { kind: { in: newer }, stations: { equals: stations } }
      : { kind: { in: newer }, station }] }) } })
}

async function complete(job: PrintJob & { printer: Printer }, outcome: Outcome) {
  const where = { id: job.id, status: "sending", attempts: job.attempts }
  if (outcome.status !== "failed") {
    await db.printJob.updateMany({ where, data: outcome })
    // Pedidos warns about slips to check while the kitchen works on paper.
    if (outcome.status === "uncertain") ordersChanged()
    return
  }
  if (kitchenKinds.includes(job.kind) && await replaced(job)) {
    await db.printJob.updateMany({ where, data: { status: "obsolete", note: "Substituído por uma comanda mais nova" } })
    return
  }
  if (job.attempts < 3) {
    // Another computer needs some seconds to come back after this server restarts. With a backup printer nobody waits for it.
    const pause = agentTarget(job.target) && !job.printer.backupId ? 10_000 : 3000
    await db.printJob.updateMany({ where, data: { status: "retry", note: outcome.note,
      availableAt: new Date(Date.now() + job.attempts * pause) } })
    return
  }
  await db.$transaction(async tx => {
    const { printer, event, kind, label, content, qr, station, stations, revision, orderId } = job
    // A virtual printer has no paper: a slip sent there would look settled and never reach the kitchen.
    const backup = printer.backupId && !event.startsWith("backup:") ?
      await tx.printer.findFirst({ where: { id: printer.backupId, enabled: true, ...(printer.target === "virtual" ? {} : { target: { not: "virtual" } }) } }) : null
    const changed = await tx.printJob.updateMany({ where, data: backup ?
      { status: "redirected", note: outcome.note + " Reserva · " + backup.name } : outcome })
    if (changed.count && backup) await tx.printJob.create({ data: {
      event: "backup:" + job.id, kind, label, content, qr, station, stations, revision, orderId, printerId: backup.id, target: backup.target,
    } })
  })
  ordersChanged()
}

export async function processOne(send = sendToPrinter) {
  const job = await claim()
  if (!job) return false
  if (job.target !== job.printer.target) {
    await db.printJob.updateMany({ where: { id: job.id, status: "sending" },
      data: { status: "failed", note: "Destino alterado. Selecione a impressora novamente." } })
    ordersChanged()
    return true
  }
  let result: Outcome
  try { result = await send(job.printer, job.content, job.qr) }
  catch { result = { status: "uncertain", note: "Falha durante o envio. Confira o papel." } }
  await complete(job, result)
  return true
}

let timer: NodeJS.Timeout | undefined
let stopping = false
let active = 0
/** Not the time of day, which the computer can set back. */
let recovery = 0

export function startPrinting() {
  if (timer) return
  stopping = false
  openAgents()
  async function drain() {
    while (!stopping && await processOne()) { /* drain ready jobs without delaying the next ticket */ }
  }
  async function tick() {
    try {
      if (recovery < performance.now()) {
        recovery = performance.now() + 30000
        if ((await recoverJobs()).count + (await holdOldJobs()).count) ordersChanged()
        if (!stopping && process.env.PRIMOS_TEST !== "1") {
          const sensors = await db.printer.findMany({ where: { enabled: true, target: { startsWith: paperPrefix } }, select: { target: true } })
          if (!stopping) for (const printer of sensors) monitorPaper(printer.target)
        }
      }
      if (!stopping && active < 4) {
        active++
        void drain().catch(() => console.error("Print worker unavailable")).finally(() => { active-- })
      }
    } catch { console.error("Print queue unavailable") }
    if (!stopping) timer = setTimeout(tick, 500).unref()
  }
  timer = setTimeout(tick, 100).unref()
}

export function stopPrinting() {
  stopping = true
  closeAgents()
  clearTimeout(timer)
  timer = undefined
}

export const pendingStates = [...waiting, "sending"]
