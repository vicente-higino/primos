import { statfs } from "node:fs/promises"
import type { AgentHealth, HealthView, PrinterHealth } from "../../src/health.ts"
import { connection } from "../../src/health.ts"
import type { Access } from "../../src/permissions.ts"
import { agentTarget, equipmentWarnings } from "../../src/printing.ts"
import { paperReadings } from "../printing/adapters.ts"
import { backupHealth } from "../backupHealth.ts"
import { db } from "../db.ts"
import { openScreens } from "../live.ts"
import { dataDirectory, version } from "../paths.ts"
import { lastSeen } from "../presence.ts"
import { agentOnline, agentsSeen } from "../printing/agents.ts"
import { pendingStates } from "../printing/worker.ts"
import { interruptedAt } from "../lifetime.ts"
import { cardsReady, pixReady } from "../store/ahead.ts"
import { storeDoor } from "../store/door.ts"
import { storeTunnelStatus } from "../store/tunnel.ts"
import { updateView } from "../updates.ts"
import { health as whatsappHealth } from "../messaging/live/view.ts"
import { whatsappWarnings } from "../../src/whatsapp/model.ts"
import { operator, type Api } from "./context.ts"
import { printAgents } from "./printAgents.ts"

const iso = (at: number | null) => at === null ? null : new Date(at).toISOString()
const lowDisk = 5 * 1024 ** 3

async function devices(now: number): Promise<HealthView["devices"]> {
  const [rows, events] = await Promise.all([
    // A phone still waiting for approval is not one of the restaurant's screens.
    db.device.findMany({ where: { OR: [{ outside: null }, { outside: "approved" }] }, orderBy: { name: "asc" },
      select: { id: true, name: true, station: true, otherStations: true, terminal: true, outside: true, outsideLogin: true, lastSeenAt: true,
        logins: { where: { expiresAt: { gt: new Date(now) } }, take: 1, select: { id: true } } } }),
    // Revoking deletes the registration. Its audit entry is what remains.
    db.managementEvent.findMany({ where: { action: "Tela revogada" }, orderBy: { id: "desc" }, take: 10,
      select: { target: true, detail: true, createdAt: true } }),
  ])
  const open = openScreens()
  return {
    list: rows.map(({ id, name, station, otherStations, terminal, outside, outsideLogin, lastSeenAt, logins }) => {
      const seenAt = lastSeen(id, lastSeenAt)
      return { id, name, station, otherStations, terminal, outsideLogin, lastSeenAt: iso(seenAt),
        state: connection(open.has(id), seenAt, now, !!outside), signedOut: !station && terminal !== "Kiosk" && !logins.length }
    }),
    revoked: events.map(({ target, detail, createdAt }) => ({ id: detail, name: target, at: createdAt.toISOString() })),
  }
}

type LastJob = { printerId: number; status: string; note: string; updatedAt: Date }
async function printing(now: number): Promise<HealthView["printing"]> {
  const [printers, agents, saved, counts, jobs] = await Promise.all([
    db.printer.findMany({ orderBy: { id: "asc" }, select: { id: true, name: true, enabled: true, target: true } }),
    printAgents(),
    db.printAgent.findMany({ select: { id: true, lastSeenAt: true } }),
    db.printJob.groupBy({ by: ["status"], where: { status: { in: ["failed", "uncertain", ...pendingStates] } }, _count: true }),
    // What happened to each printer's newest attempt at its current destination. Only recent slips, so the table is never scanned.
    db.$queryRaw<LastJob[]>`
      SELECT DISTINCT ON (j."printerId") j."printerId", j.status, j.note, j."updatedAt"
      FROM "PrintJob" j JOIN "Printer" p ON p.id = j."printerId" AND p.target = j.target
      WHERE j.id > (SELECT max(id) FROM "PrintJob") - 2000 AND j.attempts > 0 AND j.status <> 'sending'
      ORDER BY j."printerId", j.id DESC`,
  ])
  const count = (...states: string[]) => counts.filter(row => states.includes(row.status)).reduce((sum, row) => sum + row._count, 0)
  const seen = agentsSeen()
  const paper = paperReadings(printers, now)
  const issues = equipmentWarnings(printers, agents, paper)
  return {
    issues,
    printers: printers.map(({ id, name, enabled, target }): PrinterHealth => {
      const job = jobs.find(row => row.printerId === id)
      const base = { id, name, virtual: target === "virtual", note: "", lastAt: job?.updatedAt.toISOString() ?? null, paper: paper[id] }
      if (!enabled) return { ...base, state: "paused" }
      if (base.paper && !["present", "low"].includes(base.paper.state)) return { ...base, state: "unavailable" }
      const remote = agentTarget(target)
      if (remote) {
        const agent = agents.find(row => row.id === remote.id)
        const note = !agent ? "Computador removido" : !agent.online ? agent.name + " desligado ou sem conexão"
          : agent.info?.spooler === false ? "Serviço de impressão indisponível em " + agent.name
          : !agent.queues.some(queue => queue.supported && queue.name === remote.queue) ? "Não encontrada em " + agent.name : ""
        if (note) return { ...base, state: "unavailable", note }
      }
      if (!job) return { ...base, state: "unknown" }
      // Redirected: this printer failed and the slip went to another one.
      if (["retry", "failed", "redirected"].includes(job.status)) {
        const note = job.status === "redirected" ? "Falha no último envio" : job.note
        issues.push(name + " · " + (note || "Indisponível"))
        return { ...base, state: "unavailable", note }
      }
      return { ...base, state: job.status === "uncertain" ? "check" : ["sent", "captured"].includes(job.status) ? "ok" : "unknown" }
    }),
    agents: agents.map(({ id, name, installed, info }): AgentHealth => {
      const seenAt = Math.max(seen.get(id) ?? 0, saved.find(row => row.id === id)?.lastSeenAt?.getTime() ?? 0) || null
      return { id, name, installed, info, lastSeenAt: iso(seenAt), state: installed && agentOnline(id) ? "active" : connection(false, seenAt, now) }
    }),
    failed: count("failed"), uncertain: count("uncertain"), retry: count("retry"), pending: count(...pendingStates),
  }
}

async function data(now: number, demo: boolean): Promise<HealthView["data"]> {
  // As seen from the server: whether this installation can update at all.
  const { ready, available, checkedAt, phase, last } = updateView(true)
  const ended = last && { from: last.from, to: last.to, at: last.at, outcome: last.outcome, cause: last.cause, kept: last.kept }
  const disk = await statfs(dataDirectory).then(({ bavail, blocks, bsize }) =>
    ({ free: bavail * bsize, total: blocks * bsize, low: bavail * bsize < lowDisk }), () => "unavailable" as const)
  return { backups: backupHealth(now, demo), interruptedAt: interruptedAt(now), disk, update: { supported: ready, available: available?.version ?? null, checkedAt, phase, last: ended } }
}

async function storeHealth(): Promise<HealthView["store"]> {
  try {
    const door = await storeDoor()
    return {
      local: !door.on ? "off" : door.problem || !door.local || !door.built ? "failed" : "running",
      tunnel: !door.origin ? "unset" : storeTunnelStatus().phase,
    }
  } catch {
    return "unavailable"
  }
}

export async function healthView(access: Access, demo: boolean): Promise<HealthView> {
  const now = Date.now()
  const [screens, print, stored, store] = await Promise.all([
    access["devices.manage"] ? devices(now) : null,
    access["printers.manage"] ? printing(now) : null,
    access["data.manage"] ? data(now, demo) : null,
    access["store.publish"] ? storeHealth() : null,
  ])
  const mercadoPago = access["settings.manage"] ? { credentials: cardsReady(), automaticPix: pixReady() } : null
  let whatsapp: HealthView["whatsapp"] = null
  if (access["settings.manage"] && !demo) {
    const state = await whatsappHealth(demo)
    if (state.mode !== "off") whatsapp = { stopped: !!state.stopped, warnings: whatsappWarnings(state), heardAt: state.heardAt }
  }
  return { store, mercadoPago, whatsapp, now: iso(now)!, startedAt: iso(now - Math.round(process.uptime() * 1000))!, version, devices: screens, printing: print, data: stored }
}

export function registerHealth(app: Api, demo: boolean) {
  app.get("/api/manager/health", async c => {
    const { access } = operator(c, ["devices.manage", "printers.manage", "data.manage"], true)
    return c.json(await healthView(access, demo))
  })
}
