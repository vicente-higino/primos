import type { RestaurantOrder, Station } from "./domain.ts"

export function dependencies(order: RestaurantOrder, station: Station) {
  return station === "Packing"
    ? order.stationTasks.filter(task => task.station !== station && task.status !== "ready").map(task => task.station)
    : []
}

export function kitchenQueue(orders: RestaurantOrder[]) {
  return orders.flatMap(order => order.status === "ready" || order.status === "completed" ? [] :
    order.stationTasks.filter(task => task.status !== "ready").map(task => ({
      order, ...task, blocked: dependencies(order, task.station).length > 0,
    })))
    .sort((a, b) => Number(a.blocked) - Number(b.blocked)
      || Date.parse(a.order.promisedAt) - Date.parse(b.order.promisedAt)
      || Date.parse(a.order.createdAt) - Date.parse(b.order.createdAt))
}
