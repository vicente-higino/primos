import { useRef, useState } from "react"
import { ApiError, requestId, sendOnce } from "./api"
import type { Approver } from "./crm/ApprovalFields"

/** Sends one form of Estoque. The same content sent again after a lost answer keeps its ID, so it is never recorded twice.
 * approval: who answers for it where nobody is signed in. `send` tells whether the server refused, so that a wrong PIN is cleared. */
export function useStockSave(done: () => void, path = "/api/inventory") {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const attempt = useRef<{ id: string; body: string }>(undefined)
  async function send(body: object, approval?: Approver) {
    if (busy) return
    const text = JSON.stringify(body)
    if (attempt.current?.body !== text) attempt.current = { id: requestId(), body: text }
    let refused = false
    setBusy(true); setError("")
    try {
      await sendOnce(path, attempt.current.id, approval ? { ...body, approval } : body)
      attempt.current = undefined
      done()
    } catch (e) {
      refused = e instanceof ApiError
      setError(e instanceof ApiError ? e.message : "Sem resposta do servidor. Salve de novo: o registro não será duplicado.")
    } finally { setBusy(false) }
    return refused
  }
  return { busy, error, send }
}
