import { useState } from "react"
import { ApiError, request } from "../api"
import { useLive } from "../live"

/** One change at a time, with the server's own words when it refuses. */
export function useStoreCall() {
  const { online } = useLive(), [busy, setBusy] = useState(false), [error, setError] = useState("")
  async function send<T>(path: string, body: object, done?: (reply: T) => void) {
    setBusy(true); setError("")
    try { const reply = await request<T>("/api/online/" + path, { method: "POST", body: JSON.stringify(body), signal: AbortSignal.timeout(20_000) }); done?.(reply) }
    catch (reason) { setError(reason instanceof ApiError ? reason.message : "Sem resposta do servidor. Confira a lista antes de repetir.") } finally { setBusy(false) }
  }
  return { busy, error, setError, send, blocked: busy || !online }
}
