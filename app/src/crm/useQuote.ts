import { useEffect, useState } from "react"
import { ApiError, request } from "../api"
import type { QuoteBody } from "./quoteBody"
import type { Quote } from "./model"

export type QuoteState = {
  quote?: Quote
  /** The server is still working out what is on screen. */
  pending: boolean
  error: string
}
/** Asks the server for the price with benefits whenever something that matters changes. With no body it asks nothing. */
export default function useQuote(body: QuoteBody | null, online: boolean): QuoteState {
  const key = body && JSON.stringify(body)
  const [found, setFound] = useState<{ key: string; quote?: Quote; error: string }>()
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!key || !online) return
    const controller = new AbortController()
    let again = 0
    const timer = window.setTimeout(() => {
      request<Quote>("/api/crm/quote", { method: "POST", signal: controller.signal, body: key })
        .then(quote => setFound({ key, quote, error: "" }), reason => {
          if (controller.signal.aborted) return
          if (reason instanceof ApiError && reason.status < 500) setFound({ key, error: reason.message })
          // No answer: the total stays unconfirmed, and the next try comes by itself.
          else again = window.setTimeout(() => setAttempt(n => n + 1), 2_000)
        })
    }, 120)
    return () => { clearTimeout(timer); clearTimeout(again); controller.abort() }
  }, [key, online, attempt])
  const current = found?.key === key ? found : undefined
  // The previous figures stay readable while the new ones arrive.
  return { quote: key ? current?.quote ?? (current ? undefined : found?.quote) : undefined, pending: !!key && !current, error: current?.error ?? "" }
}
