import { ordersChanged } from "../../live.ts"
import { settingValues } from "../../settings.ts"
import { readState } from "../../store/state.ts"
import { storeTunnelStatus } from "../../store/tunnel.ts"
import { turn, waitingChats, type Deps } from "./agent.ts"
import { keepDays, readConfig } from "./config.ts"
import { keepWebhook } from "./connect.ts"
import { forgetConversations } from "./inbox.ts"
import { tellOrders } from "./orderNotices.ts"
import { tellPayments } from "./payments.ts"
import { askAbout, sendDue } from "./send.ts"
import { beginRun, endRun } from "./state.ts"

export async function answer(deps: Deps, settle?: number) {
  const config = await deps.read()
  if (config) for (const id of await waitingChats(config.account)) if (!deps.signal.aborted) await turn(id, deps, settle)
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
  const deps: Deps = { read: readConfig, fetch, signal, now: Date.now, menuLink }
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
  loop(1_000, () => answer(deps))
  loop(1_000, () => sendDue(deps))
  loop(3_000, () => tellOrders(deps))
  loop(1_500, () => tellPayments(deps))
  loop(20_000, () => askAbout(deps))
  loop(5_000, async () => keepWebhook(await readConfig(), signal, fetch, Date.now()))
  loop(3_600_000, async () => forgetConversations(keepDays(await settingValues())))
}
export function stopWhatsapp() {
  endRun()
}
