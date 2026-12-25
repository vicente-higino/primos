import { createHash } from "node:crypto"
import type { Track } from "../../src/store/model.ts"
import { db } from "../db.ts"
import { changes } from "../live.ts"
import { encrypt, push, pushAddress, type Subscription } from "./push.ts"
import { check } from "./state.ts"
import { include, isOpen, project, type Row } from "./track.ts"

/*
 * Tells a customer's browser, with the page closed, that their order changed. Only about an order that browser followed and
 * asked about, never an offer. The text is what the order's page shows, without name, phone or address.
 */
const perOrder = 5, tries = 4, days = 30

/** The restaurant may reopen an order that was ready. That is not a second confirmation. */
const beforeConfirmed = ["", "pay", "late"]
/** The change worth interrupting someone for, or null. */
export function stageOf(track: Pick<Track, "state" | "steps" | "pix" | "kind">): string | null {
  const done = (key: string) => track.steps.some(s => s.key === key && s.done), { pix } = track
  if (track.state === "paying" || track.state === "submitted") return null
  if (track.state !== "accepted") return track.state
  if (pix) return pix.said || pix.preparing || pix.automatic ? null : pix.code ? "pay" : "late"
  // Handed over in person: they know.
  if (done("done")) return null
  if (done("dispatched")) return "dispatched"
  return done("ready") && track.kind !== "delivery" ? "ready" : "confirmed"
}

export async function keepPush(row: Row, { endpoint, p256dh, auth }: Subscription) {
  const address = pushAddress(endpoint)
  check(address, "Este navegador usa um serviço de avisos que a loja não conhece.")
  try { encrypt("", { p256dh, auth }) } catch { check(false, "Não foi possível ligar os avisos neste navegador.") }
  if (!isOpen(row)) return
  const keys = { p256dh, auth }
  // What is on the screen now is not news.
  await db.storePush.upsert({ where: { onlineId_endpoint: { onlineId: row.id, endpoint: address } }, update: keys, create: { ...keys, onlineId: row.id, endpoint: address, stage: stageOf(await project(row)) ?? "" } })
  const extra = await db.storePush.findMany({ where: { onlineId: row.id }, orderBy: { id: "desc" }, skip: perOrder, select: { id: true } })
  if (extra.length) await db.storePush.deleteMany({ where: { id: { in: extra.map(e => e.id) } } })
}
/** The browser wants no more notices, about any order. Its address is known only to itself. */
export const forgetPush = (endpoint: string) => db.storePush.deleteMany({ where: { endpoint: pushAddress(endpoint) ?? "" } })
export const clearPushes = (now: Date) => db.storePush.deleteMany({ where: { createdAt: { lt: new Date(+now - days * 86_400_000) } } })

async function tellAbout(row: Row, now: Date) {
  const track = await project(row, +now), stage = stageOf(track), over = !isOpen(row)
  const text = JSON.stringify({ title: track.title, body: [track.detail.slice(0, 400), "Pedido " + track.code].filter(Boolean).join(" "), code: track.code }), topic = createHash("sha256").update(row.id).digest("base64url").slice(0, 32)
  await Promise.all((await db.storePush.findMany({ where: { onlineId: row.id } })).map(async one => {
    const where = { id: one.id }
    if (stage && stage !== one.stage && !(stage === "confirmed" && !beforeConfirmed.includes(one.stage))) {
      if (one.retryAt && one.retryAt > now) return
      const sent = await push(one, text, topic, 3_600)
      if (sent === "gone") return void await db.storePush.deleteMany({ where })
      // Old news helps nobody: after a few tries it waits for the next change.
      if (sent === "later" && one.attempts + 1 < tries) return void await db.storePush.updateMany({ where, data: { attempts: one.attempts + 1, retryAt: new Date(+now + 15_000 * 4 ** one.attempts) } })
      await db.storePush.updateMany({ where, data: { stage, attempts: 0, retryAt: null } })
    }
    if (over) await db.storePush.deleteMany({ where })
  }))
}
export async function noticeStep(now = new Date()) {
  const rows = await db.onlineOrder.findMany({ where: { pushes: { some: {} } }, include })
  // A few at a time, so a slow push service neither holds everyone nor takes the counter's connections.
  for (let i = 0; i < rows.length; i += 4) await Promise.all(rows.slice(i, i + 4).map(row => tellAbout(row, now)))
}

let on = false, running = false, again = false, soon: NodeJS.Timeout | undefined, clock: NodeJS.Timeout | undefined
async function run() {
  soon = undefined
  if (running) { again = true; return }
  running = true
  try { await noticeStep() } catch (error) { console.error("Store notices:", error instanceof Error ? error.name : "") } finally {
    running = false
    if (again) { again = false; schedule() }
  }
}
/** Many changes in a row are read once. */
function schedule() { if (on) soon ??= setTimeout(() => void run(), 500).unref() }
changes.addEventListener("changed", schedule)
/** The clock is for repeats and for deadlines that pass without any change. */
export function startNotices() { on = true; clock ??= setInterval(schedule, 15_000).unref(); schedule() }
export function stopNotices() { on = false; clearInterval(clock); clearTimeout(soon); clock = soon = undefined }
