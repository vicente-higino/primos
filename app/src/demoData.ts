import rawDemoOrders from "../shared/demo-orders.json"
import type { RestaurantOrder } from "./domain"

const now = Date.now()

export const demoOrders: RestaurantOrder[] = rawDemoOrders.map(({ ageMinutes, promiseInMinutes, ...order }) => ({
  ...order,
  createdAt: new Date(now - ageMinutes * 60_000).toISOString(),
  promisedAt: new Date(now + promiseInMinutes * 60_000).toISOString(),
}))
