import type { Point } from "./areas.ts"

// Local distances in metres. A fixed longitude scale is sufficient within the delivery area.
export function sequence(points: Point[], start: Point, end?: Point, late = 0) {
  const scale = Math.cos(start.lat * Math.PI / 180)
  const distance = (a: Point, b: Point) => Math.hypot(a.lat - b.lat, (a.lng - b.lng) * scale) * 111195
  const indexes = points.map((_, i) => i)
  // For large runs, insert each stop where it adds the least distance, including the leg home.
  if (points.length > 10) {
    const order: number[] = []
    for (const i of indexes) {
      let best = Infinity, slot = 0
      for (let j = order.length; j >= (i < late ? 0 : late); j--) {
        const a = j ? points[order[j - 1]] : start
        const b = j === order.length ? end : points[order[j]]
        const extra = distance(a, points[i]) + (b ? distance(points[i], b) - distance(a, b) : 0)
        if (extra < best) { best = extra; slot = j }
      }
      order.splice(slot, 0, i)
    }
    return order
  }

  // Exact shortest path for small runs. Input is due-time sorted, with overdue stops first.
  const memo = new Map<number, { cost: number; order: number[] }>()
  function visit(from: number, remaining: number): { cost: number; order: number[] } {
    const a = points[from] ?? start
    if (!remaining) return { cost: end ? distance(a, end) : 0, order: [] }
    const key = remaining * 16 + from
    const saved = memo.get(key)
    if (saved) return saved
    const eligible = (remaining & ((1 << late) - 1)) || remaining
    let best = { cost: Infinity, order: [] as number[] }
    for (const i of indexes) {
      if (!(eligible & (1 << i))) continue
      const rest = visit(i, remaining ^ (1 << i))
      const cost = distance(a, points[i]) + rest.cost
      if (cost < best.cost) best = { cost, order: [i, ...rest.order] }
    }
    memo.set(key, best)
    return best
  }
  return visit(points.length, (1 << points.length) - 1).order
}

/** A mobile browser accepts three intermediate points and one destination. */
export function mapLegs(points: Point[]) {
  const links: string[] = []
  for (let i = 0; i < points.length; i += 4) {
    const stops = points.slice(i, i + 4).map(p => p.lat + "," + p.lng)
    const destination = stops.pop()!
    const params = new URLSearchParams({ api: "1", destination, travelmode: "two-wheeler" })
    if (stops.length) params.set("waypoints", stops.join("|"))
    links.push("https://www.google.com/maps/dir/?" + params)
  }
  return links
}
