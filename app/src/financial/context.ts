import { createContext, useContext, useRef, useState } from "react"
import { ApiError, request, requestId } from "../api"
import type { Access } from "../permissions"
import { useReport } from "../useReport"
import { useLive } from "../live"
import type { Lists } from "./model"

export type Section = "overview" | "pay" | "series" | "staff" | "loans" | "receive" | "deposits" | "credit" | "accounts" | "movements" | "flow" | "reconcile" | "orders" | "suppliers" | "result" | "cmv" | "margins" | "breakeven" | "budget" | "forecast" | "sales" | "closing" | "reports" | "setup" | "history"
export type Focus = Record<string, string | undefined>
export type FinanceValue = { access: Access; lists: Lists; refresh: number; changed: (message?: string) => void; open: (section: Section, focus?: Focus) => void; leave: (view: "cash" | "stock" | "delivery") => void; focus: Focus; /** Counts the times a section was opened, so what it keeps in the history belongs to one visit. */ visit: number; /** Opens a product in Cardápio, for whoever may change it. */ edit?: (product: string) => void }
export const FinanceContext = createContext<FinanceValue | null>(null)
export function useFinance() {
  const value = useContext(FinanceContext)
  if (!value) throw new Error("Outside Financeiro")
  return value
}
export const query = (values: Record<string, string | number | boolean | null | undefined>) => new URLSearchParams(Object.entries(values).flatMap(([k, v]) => v === undefined || v === null || v === "" || v === false ? [] : [[k, v === true ? "1" : String(v)]])).toString()

/** A financial report, reloaded after every change made in Financeiro. */
export function useData<T>(path: string | null) {
  const { refresh } = useFinance(), { online } = useLive()
  return useReport<T>("/api/financial/" + (path ?? ""), online && path !== null, refresh)
}

type Reply = { ok: boolean; id?: number | string; duplicates?: unknown }
/** One change. The same content sent again after a lost answer keeps its ID, so it is never recorded twice. */
export function useCommand() {
  const { changed } = useFinance(), { online } = useLive()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const attempt = useRef<{ id: string; body: string }>(undefined)
  async function send(action: string, body: object, done?: (reply: Reply) => void, message = "Registro salvo.") {
    const text = JSON.stringify({ action, ...body })
    if (attempt.current?.body !== text) attempt.current = { id: requestId(), body: text }
    setBusy(true)
    setError("")
    try {
      const reply = await request<Reply>("/api/financial", { method: "POST", body: JSON.stringify({ action, ...body, requestId: attempt.current.id }) })
      if (reply.ok) { attempt.current = undefined; changed(message) }
      done?.(reply)
    } catch (reason) { setError(reason instanceof ApiError ? reason.message : "Sem resposta do servidor. Tente de novo: o registro não será duplicado.") } finally { setBusy(false) }
  }
  return { busy, error, send, setError, blocked: busy || !online }
}
