import type { OrderLine, RestaurantOrder, Station } from "./domain.ts"

/** Keep the sale intact. Kitchen projections exclude units finished before the last edit. */
export function kitchenLines(lines: OrderLine[], station?: Station): OrderLine[] {
  return lines.flatMap(line => {
    if (station && !line.stations.includes(station)) return []
    if (!line.prepared) return [line]
    const done = station ? line.prepared[station] ?? 0
      : Math.min(...line.stations.map(s => line.prepared?.[s] ?? 0))
    if (done >= line.quantity) return []
    const prepared = station ? undefined : Object.fromEntries(line.stations.map(s => [s, (line.prepared?.[s] ?? 0) - done]))
    return [{ ...line, quantity: line.quantity - done, prepared }]
  })
}

export function dependencies(order: RestaurantOrder, station: Station) {
  return station === "Packing"
    ? order.stationTasks.filter(task => task.station !== station && task.status !== "ready").map(task => task.station)
    : []
}

export function kitchenQueue(orders: RestaurantOrder[]) {
  return orders.flatMap(order => order.heldUntil || order.status === "ready" || order.status === "completed" ? [] :
    order.stationTasks.filter(task => task.status !== "ready").map(task => ({
      order, ...task, blocked: dependencies(order, task.station).length > 0,
    })))
    .sort((a, b) => Number(a.blocked) - Number(b.blocked)
      || Date.parse(a.order.promisedAt) - Date.parse(b.order.promisedAt)
      || Date.parse(a.order.createdAt) - Date.parse(b.order.createdAt))
}
