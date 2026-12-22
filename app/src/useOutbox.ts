import { useCallback, useEffect, useEffectEvent, useState } from "react"
import { deliverStep, isSending, readSteps, recordStep, sameOwner, stepId, syncSteps, watchSteps, type NewStep, type StoredStep } from "./outbox"

export type ShownStep = StoredStep & { sending: boolean; /** Recorded under an earlier registration of this phone; never sent under the new one. */ stranded: boolean }

/** This courier's steps on this phone, sent as soon as the server can be reached and then at growing intervals. */
export default function useOutbox(login: string | undefined, device: string | undefined, online: boolean, reconnect: () => void) {
  const [steps, setSteps] = useState<ShownStep[]>([])
  const [unavailable, setUnavailable] = useState(false)
  const waiting = steps.some(step => step.status === "pending" && !step.stranded)

  const refresh = useCallback(async () => {
    if (!login || !device) return
    try {
      const rows = await readSteps(login)
      setSteps(rows.map(row => ({ ...row, sending: isSending(row.id), stranded: row.status === "pending" && !sameOwner(row.owner, { login, device }) })))
      setUnavailable(false)
    } catch { setUnavailable(true) }
  }, [login, device])
  useEffect(() => {
    void refresh()
    return watchSteps(() => void refresh())
  }, [refresh])

  const send = useCallback(async (recorded = false) => {
    if (!login || !device) return
    const result = await syncSteps({ login, device }, recorded).catch(() => "waiting" as const)
    // The stream finds the expired session or the new state by itself only when it next reconnects.
    if (result === "signin" || (result === "done" && !online)) reconnect()
  }, [login, device, online, reconnect])

  /** Resolves once the step is safe on the phone. Sending goes on by itself. */
  async function record(step: NewStep) {
    if (!login || !device) throw new Error("Entre de novo para registrar.")
    const owner = { login, device }
    try { await recordStep(owner, step) } catch {
      setUnavailable(true)
      if (!online) throw new Error("Este telefone não conseguiu guardar o registro. Avise o restaurante.")
      // Nothing can be kept here, as in some private windows. With signal it still works as a direct request.
      return deliverStep({ ...step, id: stepId(), owner })
    }
    await refresh()
    if (navigator.onLine) void send(true)
  }

  // Airplane mode: the browser says when it ends.
  const attempt = useEffectEvent(async () => { if (navigator.onLine) await send() })
  useEffect(() => {
    if (!waiting) return
    let timer: number | undefined, delay = 5_000, stopped = false
    const run = async () => {
      window.clearTimeout(timer)
      await attempt()
      if (stopped) return
      window.clearTimeout(timer)
      timer = window.setTimeout(() => void run(), delay)
      delay = Math.min(delay * 2, 60_000)
    }
    const soon = () => { if (!document.hidden) { delay = 5_000; void run() } }
    void run()
    window.addEventListener("online", soon)
    document.addEventListener("visibilitychange", soon)
    return () => {
      stopped = true
      window.clearTimeout(timer)
      window.removeEventListener("online", soon)
      document.removeEventListener("visibilitychange", soon)
    }
    // online: a stream that came back proves the server can be reached.
  }, [waiting, online, login, device])

  return { steps, unavailable, send, record }
}
