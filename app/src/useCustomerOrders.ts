import { useEffect, useState } from "react"
import { customerOrders } from "./api"
import type { RestaurantOrder } from "./domain"

/** The linked or recognised customer's orders, newest first. Empty until loaded; without them the operator just picks items. */
export default function useCustomerOrders(id: number | undefined, enabled: boolean): RestaurantOrder[] {
  const [loaded, setLoaded] = useState<{ id: number; orders: RestaurantOrder[] }>()
  useEffect(() => {
    if (!enabled || id === undefined) return
    const controller = new AbortController()
    void customerOrders(id, controller.signal)
      .then(orders => { if (!controller.signal.aborted) setLoaded({ id, orders }) })
      .catch(() => undefined)
    return () => controller.abort()
  }, [enabled, id])
  return enabled && loaded?.id === id && loaded ? loaded.orders : []
}
