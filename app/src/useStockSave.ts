import { useState } from "react"
import { ApiError, sendOnce } from "./api"
import { attemptDone, attemptId } from "./attempts"
import type { Approver } from "./crm/ApprovalFields"

/** Sends one form of Estoque. The same content sent again after a lost answer keeps its ID, so it is never recorded twice.
 * approval: who answers for it where nobody is signed in. `send` tells whether the server refused, so that a wrong PIN is cleared. */
export function useStockSave(done: () => void, path = "/api/inventory") {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  async function send(body: object, approval?: Approver) {
    if (busy) return
    const content = path + (approval?.login ?? "") + JSON.stringify(body)
    let refused = false
    setBusy(true); setError("")
    try {
      await sendOnce(path, attemptId(content), approval ? { ...body, approval } : body)
      attemptDone(content)
      done()
    } catch (e) {
      refused = e instanceof ApiError
      setError(e instanceof ApiError ? e.message : "Sem resposta do servidor. Salve de novo: o registro não será duplicado.")
    } finally { setBusy(false) }
    return refused
  }
  return { busy, error, send }
}
