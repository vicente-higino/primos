import { useEffect, useState } from "react"
import { request } from "./api"
import { fullPhone, phoneKey, type Customer } from "./customers"

/**
 * Exact profile match for the phone typed in the order form.
 * undefined while unknown or not looked up, null when the phone has no profile.
 */
export default function usePhoneMatch(phone: string, enabled: boolean) {
  const key = phoneKey(phone)
  const [found, setFound] = useState<{ key: string; customer: Customer | null }>()
  const lookup = enabled && fullPhone(key)
  useEffect(() => {
    if (!lookup) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      void request<{ customer: Customer | null }>("/api/customers", { method: "POST", signal: controller.signal,
        body: JSON.stringify({ action: "phone", phone: key }) })
        .then(result => { if (!controller.signal.aborted) setFound({ key, customer: result.customer }) })
        // A failed lookup leaves the match unknown: no offer to use or to create a profile.
        .catch(() => undefined)
    }, 250)
    return () => { clearTimeout(timer); controller.abort() }
  }, [lookup, key])
  return lookup && found?.key === key ? found.customer : undefined
}
