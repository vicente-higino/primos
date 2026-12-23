import { useEffect, useState } from "react"
import { ApiError, request } from "../api"
import { ledgerLine } from "../styles"
import { money } from "../ticketLabels"
import type { Priced } from "./engine"
import type { OrderBenefits } from "./model"
import type { QuoteBody } from "./quoteBody"

type Edit = { orderId: string; lines?: QuoteBody["lines"]; feeCents?: number; areaId?: string | null; method?: string | null }
export type EditPrice = { priced: Priced; itemsCents: number; feeCents: number }
/** The total a correction would reach, keeping the offers the customer already had. */
export function useEditPrice(edit: Edit | null, online: boolean) {
  const key = edit && JSON.stringify(edit)
  const [found, setFound] = useState<{ key: string; value?: EditPrice; error: string }>(), [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!key || !online) return
    const controller = new AbortController()
    let again = 0
    const timer = window.setTimeout(() => {
      request<EditPrice>("/api/crm/preview-edit", { method: "POST", body: key, signal: controller.signal }).then(value => setFound({ key, value, error: "" }), reason => {
        if (controller.signal.aborted) return
        if (reason instanceof ApiError && reason.status < 500) setFound({ key, error: reason.message })
        else again = window.setTimeout(() => setAttempt(n => n + 1), 2_000)
      })
    }, 150)
    return () => { clearTimeout(timer); clearTimeout(again); controller.abort() }
  }, [key, online, attempt])
  const current = found?.key === key ? found : undefined
  return { value: key ? current?.value ?? found?.value : undefined, pending: !!key && !current, error: current?.error ?? "" }
}

/** Offers that stay, change or go with the correction. */
export function PricedChanges({ before, after }: { before: OrderBenefits; after: EditPrice }) {
  const { priced } = after, kept = priced.applied.map(a => ({ name: a.name, amount: (a.itemCents + a.feeCents) / 100 }))
  if (priced.manualCents) kept.push({ name: "Desconto da equipe", amount: priced.manualCents / 100 })
  if (priced.cashbackCents) kept.push({ name: "Cashback", amount: priced.cashbackCents / 100 })
  const lost = before.items.filter(i => i.amount > 0 && !kept.some(k => k.name === i.name || (i.kind === "cashback" && k.name === "Cashback")))
  return <div>
    {kept.map(k => <div key={k.name} className={ledgerLine}><span>{k.name}</span><b className="text-ok">− {money(k.amount)}</b></div>)}
    {lost.map(l => <div key={l.name} className={ledgerLine + " text-danger"}><span>{l.name}<small className="block">Deixa de valer com esta alteração</small></span><b>{money(l.amount)}</b></div>)}
  </div>
}
