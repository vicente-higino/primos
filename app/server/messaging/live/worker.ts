import { ordersChanged } from "../../live.ts"
import { settingValues } from "../../settings.ts"
import { readState } from "../../store/state.ts"
import { buildLink } from "../../store/whatsapp.ts"
import { storeTunnelStatus } from "../../store/tunnel.ts"
import { goOn, turn, waitingChats, type Deps } from "./agent.ts"
import { callApart } from "./apart.ts"
import { keepDays, readConfig } from "./config.ts"
import { keepWebhook } from "./connect.ts"
import { forgetConversations } from "./inbox.ts"
import { tellOrders } from "./orderNotices.ts"
import { tellPayments } from "./payments.ts"
import { closeDays } from "./performance.ts"
import { askAbout, sendDue } from "./send.ts"
import { beginRun, endRun } from "./state.ts"
import { expireSessions } from "./storeSession.ts"

// Keep room in the eight-connection pool for the inbox, outbox, kitchen and cashier.
// The live loop polls again while earlier model calls are pending. A single pass can also be awaited.
const concurrentChats = 4
export async function answer(deps: Deps, settle?: number, active?: Set<number>) {
  if (deps.signal.aborted || active?.size === concurrentChats) return
  const config = await deps.read()
  if (!config) return
  const pending: Promise<unknown>[] = []
  for (const id of await waitingChats(config.account, deps.now(), settle)) {
    if (deps.signal.aborted || (active?.size ?? pending.length) >= concurrentChats) break
    if (active?.has(id)) continue
    active?.add(id)
    const job = turn(id, deps, settle)
    if (active) {
      void job.catch(error => {
        if (!deps.signal.aborted) console.error("WhatsApp:", error instanceof Error ? error.name : "erro")
      }).finally(() => active.delete(id))
    } else pending.push(job)
  }
  await Promise.all(pending)
}

/** The online store, only while customers can really open it. */
async function menuLink() {
  const { origin } = storeTunnelStatus()
  return origin && (await readState()).published !== null ? origin : null
}

/** Never in a demonstration: its data is fictional, and the people who write are not. */
export function startWhatsapp() {
  const begun = beginRun()
  if (!begun) return
  const signal: AbortSignal = begun
  const deps: Deps = { read: readConfig, fetch, ask: callApart(), signal, now: Date.now, menuLink, buildLink, second: true, noLookup: true }
  function loop(every: number, work: () => Promise<unknown>) {
    let failures = 0
    const step = async () => {
      if (signal.aborted) return
      try { if (await work() === true) ordersChanged(); failures = 0 } catch (error) {
        failures++
        if (!signal.aborted && failures === 1) console.error("WhatsApp:", error instanceof Error ? error.name : "erro")
      }
      if (!signal.aborted) setTimeout(step, Math.min(60_000, every * 2 ** Math.min(failures, 6))).unref()
    }
    setTimeout(step, every).unref()
  }
  const active = new Set<number>()
  loop(1_000, () => answer(deps, undefined, active))
  loop(1_000, () => goOn(deps))
  loop(1_000, () => sendDue(deps))
  loop(3_000, () => tellOrders(deps))
  loop(1_500, () => tellPayments(deps))
  loop(20_000, () => askAbout(deps))
  loop(5_000, async () => keepWebhook(await readConfig(), signal, fetch, Date.now()))
  loop(60_000, () => expireSessions())
  loop(3_600_000, async () => { await closeDays(); await forgetConversations(keepDays(await settingValues())) })
}
export function stopWhatsapp() {
  endRun()
}
