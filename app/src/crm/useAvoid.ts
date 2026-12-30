import { useEffect, useState } from "react"
import { request } from "../api"
import type { Avoid } from "./suggest"

const nothing: Avoid = { all: false, products: [] }
/** What the linked customer's record rules out. Undefined until the server answers, and then nothing is suggested. Kept only while the order is open. */
export function useAvoid(customerId: number | undefined, enabled: boolean): Avoid | undefined {
  const [known, setKnown] = useState<{ id: number; avoid: Avoid }>()
  useEffect(() => {
    if (!enabled || customerId === undefined) return
    const controller = new AbortController()
    request<Avoid>("/api/crm/suggestions/avoid", { method: "POST", body: JSON.stringify({ customerId }), signal: controller.signal })
      .then(avoid => { if (!controller.signal.aborted) setKnown({ id: customerId, avoid }) }).catch(() => undefined)
    return () => controller.abort()
  }, [customerId, enabled])
  if (!enabled) return undefined
  return customerId === undefined ? nothing : known?.id === customerId ? known.avoid : undefined
}
