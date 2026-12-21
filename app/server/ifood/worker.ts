import { db } from "../db.ts"
import { ordersChanged } from "../live.ts"
import type { UpdateKind } from "../../src/marketplace.ts"
import { answerRefused, cancelRefused, receive, releaseDue, report } from "./intake.ts"
import { ProviderRefused, type MarketplaceProvider } from "./provider.ts"

const pollEvery = 30_000
const labels: Record<UpdateKind, string> = { confirm: "a confirmação", ready: "o aviso de pronto", dispatch: "o aviso de saída", cancel: "o cancelamento",
  acceptDispute: "a resposta ao cliente", rejectDispute: "a resposta ao cliente" }
let online = true
export const isOnline = () => online

/** Read new events. An event is acknowledged only after its effect is saved. */
export async function poll(provider: MarketplaceProvider) {
  let events
  try { events = await provider.poll() } catch {
    const changed = online
    online = false
    return changed
  }
  let changed = !online
  if (!online) {
    online = true
    await db.marketplaceUpdate.updateMany({ where: { status: "pending" }, data: { availableAt: new Date() } })
  }
  const done: string[] = []
  // A failure keeps later events of the same order waiting, so a cancellation is never applied before its order.
  const stuck = new Set<string>()
  for (const event of events) {
    if (stuck.has(event.orderId)) continue
    try {
      if (await receive(event, provider)) changed = true
      done.push(event.id)
    } catch {
      stuck.add(event.orderId)
      console.error("iFood event not applied; it will be retried")
    }
  }
  // An unsent acknowledgment only means the same events come back and are ignored.
  if (done.length) await provider.acknowledge(done).catch(() => {})
  return changed
}

/** Send pending updates, oldest first. One that cannot go yet holds back only its own order. */
export async function flush(provider: MarketplaceProvider) {
  const pending = await db.marketplaceUpdate.findMany({ where: { status: "pending" }, orderBy: { id: "asc" }, take: 200 })
  const held = new Set<string>()
  let changed = false
  for (const { id, externalId, kind, reason, ref, attempts, availableAt } of pending) {
    if (held.has(externalId)) continue
    if (availableAt.getTime() > Date.now()) { held.add(externalId); continue }
    try {
      await provider.send({ orderId: externalId, kind, reason: reason ?? undefined, disputeId: ref || undefined })
      await db.marketplaceUpdate.update({ where: { id }, data: { status: "sent", sentAt: new Date(), attempts: { increment: 1 } } })
      changed = true
    } catch (error) {
      if (error instanceof ProviderRefused) {
        await db.marketplaceUpdate.update({ where: { id }, data: { status: "failed", attempts: { increment: 1 } } })
        if (kind === "cancel") await cancelRefused(externalId)
        else if (kind === "acceptDispute" || kind === "rejectDispute") await answerRefused(ref)
        if (kind !== "cancel") await report(externalId, "O iFood recusou " + labels[kind] + ". Confira no Gestor de Pedidos do iFood.")
        changed = true
        continue
      }
      held.add(externalId)
      const wait = Math.min(300, 5 * 2 ** Math.min(attempts, 6))
      await db.marketplaceUpdate.update({ where: { id }, data: { attempts: { increment: 1 }, availableAt: new Date(Date.now() + wait * 1000) } })
    }
  }
  return changed
}

let queue: Promise<unknown> = Promise.resolve()
/** One pass at a time in this process, so an update is never sent twice in parallel. */
export function sync(provider: MarketplaceProvider, read = true) {
  const run = queue.then(async () => {
    const received = read && await poll(provider)
    const sent = await flush(provider)
    if (received || sent) ordersChanged()
  })
  queue = run.catch(() => {})
  return run
}

let timer: NodeJS.Timeout | undefined
export function startMarketplace(provider: MarketplaceProvider) {
  if (timer) return
  let nextPoll = 0
  async function tick() {
    const read = Date.now() >= nextPoll
    if (read) nextPoll = Date.now() + pollEvery
    try { if (await releaseDue()) ordersChanged() } catch { console.error("Scheduled orders not released") }
    try { await sync(provider, read) } catch { console.error("iFood queue unavailable") }
    if (timer) timer = setTimeout(tick, 2_000).unref()
  }
  timer = setTimeout(tick, 100).unref()
}

export function stopMarketplace() {
  clearTimeout(timer)
  timer = undefined
}
