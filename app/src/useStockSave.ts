import { useRef, useState } from "react"
import { ApiError, requestId, sendOnce } from "./api"

/** Sends one form of Estoque. The same content sent again after a lost answer keeps its ID, so it is never recorded twice. */
export function useStockSave(done: () => void, path = "/api/inventory") {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const attempt = useRef<{ id: string; body: string }>(undefined)
  async function send(body: object) {
    if (busy) return
    const text = JSON.stringify(body)
    if (attempt.current?.body !== text) attempt.current = { id: requestId(), body: text }
    setBusy(true); setError("")
    try {
      await sendOnce(path, attempt.current.id, body)
      attempt.current = undefined
      done()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Sem resposta do servidor. Salve de novo: o registro não será duplicado.")
    } finally { setBusy(false) }
  }
  return { busy, error, send }
}
