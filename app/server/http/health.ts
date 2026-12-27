import { statfs } from "node:fs/promises"
import type { AgentHealth, BackupHealth, HealthView, PrinterHealth } from "../../src/health.ts"
import { connection } from "../../src/health.ts"
import type { Access } from "../../src/permissions.ts"
import { agentTarget } from "../../src/printing.ts"
import { listBackups } from "../backups.ts"
import { db } from "../db.ts"
import { openScreens } from "../live.ts"
import { outsideStatus } from "../outside.ts"
import { dataDirectory, version } from "../paths.ts"
import { lastSeen } from "../presence.ts"
import { agentOnline, agentsSeen } from "../printing/agents.ts"
import { pendingStates } from "../printing/worker.ts"
import { rehearsalStatus } from "../rehearsal.ts"
import { dailyFailed } from "../restore.ts"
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
  return {
    printers: printers.map(({ id, name, enabled, target }): PrinterHealth => {
      const job = jobs.find(row => row.printerId === id)
      const base = { id, name, virtual: target === "virtual", note: "", lastAt: job?.updatedAt.toISOString() ?? null }
      if (!enabled) return { ...base, state: "paused" }
      const remote = agentTarget(target)
      if (remote) {
        const agent = agents.find(row => row.id === remote.id)
        const note = !agent ? "Computador removido" : !agent.online ? agent.name + " desligado ou sem conexão"
          : !agent.queues.some(queue => queue.supported && queue.name === remote.queue) ? "Não encontrada em " + agent.name : ""
        if (note) return { ...base, state: "unavailable", note }
      }
      if (!job) return { ...base, state: "unknown" }
      // Redirected: this printer failed and the slip went to another one.
      if (["retry", "failed", "redirected"].includes(job.status))
        return { ...base, state: "unavailable", note: job.status === "redirected" ? "Falha no último envio" : job.note }
      return { ...base, state: job.status === "uncertain" ? "check" : ["sent", "captured"].includes(job.status) ? "ok" : "unknown" }
    }),
    agents: agents.map(({ id, name, installed }): AgentHealth => {
      const seenAt = Math.max(seen.get(id) ?? 0, saved.find(row => row.id === id)?.lastSeenAt?.getTime() ?? 0) || null
      return { id, name, installed, lastSeenAt: iso(seenAt), state: installed && agentOnline(id) ? "active" : connection(false, seenAt, now) }
    }),
    failed: count("failed"), uncertain: count("uncertain"), retry: count("retry"), pending: count(...pendingStates),
  }
}

function backups(now: number, demo: boolean): BackupHealth | "unavailable" {
  try {
    const copies = listBackups()
    const automatic = copies.find(copy => copy.kind === "automatic")
    // The first check runs a minute after starting, then every half hour.
    const overdue = !demo && process.uptime() > 600 && (!automatic || now - Date.parse(automatic.createdAt) > 25 * 3600_000)
    return { rehearsal: rehearsalStatus(), latest: copies.find(copy => copy.kind !== "imported")?.createdAt ?? null, daily: !demo, dailyFailed: dailyFailed(), overdue, outside: outsideStatus(now) }
  } catch { return "unavailable" }
}

async function data(now: number, demo: boolean): Promise<HealthView["data"]> {
  // As seen from the server: whether this installation can update at all.
  const { ready, available, checkedAt, phase, problem, last } = updateView(true)
  const disk = await statfs(dataDirectory).then(({ bavail, blocks, bsize }) =>
    ({ free: bavail * bsize, total: blocks * bsize, low: bavail * bsize < lowDisk }), () => "unavailable" as const)
  return { backups: backups(now, demo), disk, update: { supported: ready, available: available?.version ?? null, checkedAt, phase,
    problem: phase === "idle" ? problem || (last?.from === version ? last.problem : "") : "" } }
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
    if (state.mode !== "off") whatsapp = { stopped: !!state.stopped, warnings: whatsappWarnings(state, now), pulledAt: state.pulledAt }
  }
  return { store, mercadoPago, whatsapp, now: iso(now)!, startedAt: iso(now - Math.round(process.uptime() * 1000))!, version, devices: screens, printing: print, data: stored }
}

export function registerHealth(app: Api, demo: boolean) {
  app.get("/api/manager/health", async c => {
    const { access } = operator(c, ["devices.manage", "printers.manage", "data.manage"], true)
    return c.json(await healthView(access, demo))
  })
}
