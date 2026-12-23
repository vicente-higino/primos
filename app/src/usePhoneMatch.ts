import { useEffect, useState } from "react"
import { request } from "./api"
import { fullPhone, phoneKey, type Customer } from "./customers"

const none: Customer[] = []

/**
 * Exact profile match for the phone typed in the order form.
 * undefined while unknown or not looked up, null when the phone has no profile.
 * others: more people registered at the same number, as in a household.
 */
export default function usePhoneMatch(phone: string, enabled: boolean) {
  const key = phoneKey(phone)
  const [found, setFound] = useState<{ key: string; customer: Customer | null; others: Customer[] }>()
  const lookup = enabled && fullPhone(key)
  useEffect(() => {
    if (!lookup) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      void request<{ customer: Customer | null; others?: Customer[] }>("/api/customers", { method: "POST", signal: controller.signal,
        body: JSON.stringify({ action: "phone", phone: key }) })
        .then(result => { if (!controller.signal.aborted) setFound({ key, customer: result.customer, others: result.others ?? [] }) })
        // A failed lookup leaves the match unknown: no offer to use or to create a profile.
        .catch(() => undefined)
    }, 250)
    return () => { clearTimeout(timer); controller.abort() }
  }, [lookup, key])
  const known = lookup && found?.key === key ? found : undefined
  return { match: known?.customer, others: known?.others ?? none }
}
