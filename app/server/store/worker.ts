import { db } from "../db.ts"
import { release } from "../ifood/intake.ts"
import { ordersChanged } from "../live.ts"
import { startStoreDoor } from "./door.ts"
import { expireDue, machine } from "./orders.ts"

/** Sends booked orders to the kitchen when their time comes, also after the computer was off. */
export async function releaseBooked(now = new Date()) {
  let released = false
  for (const { id } of await db.order.findMany({ where: { heldUntil: { lte: now }, canceledAt: null, source: "Online" }, select: { id: true } })) released = await release(id, machine) || released
  return released
}
/** Pauses with an end stop by themselves; clearing them keeps the switches honest on screen. */
async function resume(now = new Date()) {
  const { count } = await db.storeState.updateMany({ where: { pausedUntil: { lte: now } }, data: { pause: null, pausedUntil: null, revision: { increment: 1 } } })
  return count > 0
}
export async function storeStep(now = new Date()) {
  const results = [await expireDue(now), await releaseBooked(now), await resume(now)]
  return results.some(Boolean)
}
let timer: NodeJS.Timeout | undefined, busy = false
const step = () => {
  if (busy) return
  busy = true
  void storeStep().then(changed => { if (changed) ordersChanged() }).catch(error => console.error("Store step:", error instanceof Error ? error.name : "")).finally(() => { busy = false })
}
export function startStoreWorker() { timer ??= setInterval(step, 5_000).unref(); step() }
export function stopStoreWorker() { clearInterval(timer); timer = undefined }
export const startStore = () => { startStoreWorker(); startStoreDoor() }
