import { db } from "../../db.ts"
import { packet, status } from "../../http/actionConnect.ts"
import { decodeJson, parse, readBounded } from "../../http/context.ts"
import { ordersChanged } from "../../live.ts"
import { settingValues } from "../../settings.ts"
import { openSigned } from "../packets.ts"
import { turn, waitingChats, type Deps } from "./agent.ts"
import { keepDays, readConfig, type LiveConfig } from "./config.ts"
import { eventAge, liveEvent } from "./events.ts"
import { forgetConversations, record } from "./inbox.ts"
import { askAbout, sendDue } from "./send.ts"

async function call(config: LiveConfig, deps: Deps, method: "next" | "ack" | "status", body?: string) {
  const response = await deps.fetch(new URL("/queue/" + method, config.url), { method: "POST", redirect: "error", signal: AbortSignal.any([deps.signal, AbortSignal.timeout(5_000)]),
    headers: { authorization: "Bearer " + config.WA_RELAY_TOKEN, "content-type": "application/json" }, body })
  if (!response.ok) throw new Error(response.status === 403 ? "O relay recusou o token" : "O relay não respondeu")
  return response
}
/**
 * Takes the oldest event from the relay, saves it here and only then lets the relay forget it. A lost answer brings the
 * same event again, which changes nothing.
 */
export async function pullOne(config: LiveConfig, deps: Deps) {
  const response = await call(config, deps, "next")
  if (response.status === 204) return "empty"
  const { key, receipt, payload } = parse(packet, decodeJson(await readBounded(response.body, 101_000)))
  const { body, signature } = openSigned(config, key, Buffer.from(payload, "base64"))
  // The relay already refused old events. Time spent waiting there while this computer was off is no reason to lose one.
  const event = liveEvent(config, body, signature, deps.now()) ?? liveEvent(config, body, signature, deps.now() - eventAge)
  if (event && event.key !== key) throw new Error("O relay enviou um evento trocado")
  const added = !!event && await record(config, event, deps.now())
  await call(config, deps, "ack", JSON.stringify({ key, receipt }))
  return added ? "added" : "seen"
}

let nextStatus = 0
export async function pull(deps: Deps, limit = 100) {
  const config = await deps.read()
  if (!config) return false
  let changed = false
  try {
    for (let i = 0; i < limit && !deps.signal.aborted; i++) {
      const result = await pullOne(config, deps)
      if (result === "empty") break
      changed = result === "added" || changed
    }
    const now = deps.now()
    if (now >= nextStatus) {
      nextStatus = now + 30_000
      const { pending, stalled } = parse(status, decodeJson(await readBounded((await call(config, deps, "status")).body, 512)))
      await db.waState.update({ where: { id: 1 }, data: { pending, stalled } })
    }
    await db.waState.update({ where: { id: 1 }, data: { pulledAt: new Date(now), pullProblem: "" } })
  } catch (error) {
    if (deps.signal.aborted) return changed
    // Own sentences only. Anything else could carry part of a message.
    const known = error instanceof Error && error.message.startsWith("O relay") ? error.message : "Não foi possível ler as mensagens do relay"
    await db.waState.update({ where: { id: 1 }, data: { pullProblem: known } })
    throw error
  }
  return changed
}

export async function answer(deps: Deps, settle?: number) {
  const config = await deps.read()
  if (config) for (const id of await waitingChats(config.account)) if (!deps.signal.aborted) await turn(id, deps, settle)
}

let running: AbortController | undefined
/** Never in a demonstration: its data is fictional, and the people who write are not. */
export function startWhatsapp() {
  if (running) return
  const controller = running = new AbortController(), { signal } = controller
  const deps: Deps = { read: readConfig, fetch, signal, now: Date.now }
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
  loop(2_000, () => pull(deps))
  loop(1_000, () => answer(deps))
  loop(1_000, () => sendDue(deps))
  loop(20_000, () => askAbout(deps))
  loop(3_600_000, async () => forgetConversations(keepDays(await settingValues())))
}
export function stopWhatsapp() {
  running?.abort()
  running = undefined
}
