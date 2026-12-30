import { createContext, useContext, useRef, useState } from "react"
import { ApiError, request, requestId } from "../api"
import { useLive } from "../live"
import type { Access } from "../permissions"
import { useReport } from "../useReport"
import type { Campaign, CrmConfig, OfferKind, Status, Tag } from "./shared"

/** Names and choices for every form, as GET /api/crm/lists sends them. */
export type Lists = {
  today: string; products: { id: string; name: string; category: string; options: string[] }[]; methods: { id: string; name: string; active: boolean }[]; areas: { id: string; name: string }[]
  tags: Tag[]; segments: { id: number; name: string; dynamic: boolean }[]; offers: { id: number; kind: OfferKind; name: string; status: Status; version: number; trigger: "auto" | "code" | "choice" | null }[]
  tiers: { id: string; name: string; tone: string }[]; campaigns: Campaign[]; config: CrmConfig & { version: number }; staff: string[]
}
export type CustomerSection = "overview" | "people" | "segments" | "insights" | "opportunities" | "loyalty" | "loyaltyResults" | "rewards" | "referrals" | "contact" | "tags" | "duplicates" | "reviews" | "sheets" | "history"
export type PromotionSection = "offers" | "coupons" | "campaigns" | "calendar" | "simulator" | "results" | "limits"
export type Focus = Record<string, string | number | undefined>
export type CrmValue = { access: Access; lists: Lists; refresh: number; focus: Focus; changed: (message?: string) => void
  /** Opens a section of this board with a filter, or of the other board. */
  open: (section: CustomerSection | PromotionSection, focus?: Focus) => void
  /** Opens Cardápio, for whoever may publish it on this computer. */
  menu?: () => void }
export const CrmContext = createContext<CrmValue | null>(null)
export function useCrm() {
  const value = useContext(CrmContext)
  if (!value) throw new Error("Outside Clientes and Promoções")
  return value
}

/** A CRM report, reloaded after every change made on these screens. */
export function useData<T>(path: string | null) {
  const { refresh } = useCrm(), { online } = useLive()
  return useReport<T>("/api/crm/" + (path ?? ""), online && path !== null, refresh)
}

type Reply = { ok: boolean; id?: number | string }
/** One change. The same content sent again after a lost answer keeps its ID, so it is never recorded twice. */
export function useCommand() {
  const { changed } = useCrm(), { online } = useLive()
  const [busy, setBusy] = useState(false), [error, setError] = useState("")
  const attempt = useRef<{ id: string; body: string }>(undefined)
  async function send(action: string, body: object, done?: (reply: Reply) => void, message = "Registro salvo.") {
    const text = JSON.stringify({ action, ...body })
    if (attempt.current?.body !== text) attempt.current = { id: requestId(), body: text }
    setBusy(true)
    setError("")
    try {
      const reply = await request<Reply>("/api/crm", { method: "POST", body: JSON.stringify({ action, ...body, requestId: attempt.current.id }) })
      attempt.current = undefined
      changed(message)
      done?.(reply)
    } catch (reason) { setError(reason instanceof ApiError ? reason.message : "Sem resposta do servidor. Tente de novo: o registro não será duplicado.") } finally { setBusy(false) }
  }
  return { busy, error, send, setError, blocked: busy || !online }
}
export const query = (values: Record<string, string | number | undefined | null>) => new URLSearchParams(Object.entries(values).flatMap(([k, v]) => v === undefined || v === null || v === "" ? [] : [[k, String(v)]])).toString()
