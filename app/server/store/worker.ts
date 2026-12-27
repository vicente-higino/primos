import { db } from "../db.ts"
import { release } from "../ifood/intake.ts"
import { ordersChanged } from "../live.ts"
import { startMachines, stopMachines } from "../payments/machines.ts"
import { defaultConfig } from "../../src/store/config.ts"
import { clearCodes } from "./emailCodes.ts"
import { forgetOld } from "./personal.ts"
import { clearToday, liveConfig, publishDue } from "./state.ts"
import { startStoreDoor } from "./door.ts"
import { pixSoon } from "./charges.ts"
import { clearPushes, startNotices, stopNotices } from "./notices.ts"
import { expireDue, machine } from "./orders.ts"

/** Sends booked orders to the kitchen when their time comes, also after the computer was off. */
export async function releaseBooked(now = new Date()) {
  let released = false
  for (const { id } of await db.order.findMany({ where: { heldUntil: { lte: now }, canceledAt: null, source: "Online", awaitingPix: false }, select: { id: true } })) released = await release(id, machine) || released
  return released
}
/** Pauses with an end stop by themselves; clearing them keeps the switches honest on screen. */
async function resume(now = new Date()) {
  const { count } = await db.storeState.updateMany({ where: { pausedUntil: { lte: now } }, data: { pause: null, pausedUntil: null, revision: { increment: 1 } } })
  return count > 0
}
let forgotten = 0
/** Once an hour is often enough for a rule counted in days. */
async function forget(now: Date) {
  if (+now - forgotten < 3_600_000) return
  forgotten = +now
  await clearCodes(db, now)
  await clearPushes(now)
  await forgetOld((await liveConfig())?.config.keepDays ?? defaultConfig.keepDays, now)
}
export async function storeStep(now = new Date()) {
  await forget(now)
  const results = [await publishDue(now), await expireDue(now), await releaseBooked(now), await resume(now), await clearToday(now)]
  return results.some(Boolean)
}
let timer: NodeJS.Timeout | undefined, busy = false
const step = () => {
  if (busy) return
  busy = true
  void storeStep().then(changed => { if (changed) ordersChanged() }).catch(error => console.error("Store step:", error instanceof Error ? error.name : "")).finally(() => { busy = false })
}
// Apart from the rest, since a slow provider must not hold a booked order.
let pix: NodeJS.Timeout | undefined
export function startStoreWorker() { timer ??= setInterval(step, 5_000).unref(); pix ??= setInterval(pixSoon, 5_000).unref(); step(); pixSoon(); startMachines(); startNotices() }
export function stopStoreWorker() { clearInterval(timer); clearInterval(pix); stopMachines(); stopNotices(); timer = pix = undefined }
export const startStore = () => { startStoreWorker(); startStoreDoor() }
