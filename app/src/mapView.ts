import type { Area } from "./areas"

const colors = ["#08755e", "#365eac", "#8952a0", "#a36210", "#13778d"]
export const areaColor = (area: Area, index: number) => area.active ? colors[index % colors.length] : "#707670"

type Pixel = { x: number; y: number }

// Insert on the closest segment within 12 CSS pixels, including the closing edge.
export function edgeAt(point: Pixel, dots: Pixel[]) {
  let index = -1, distance = 12
  for (let i = 0; i < (dots.length === 2 ? 1 : dots.length); i++) {
    const a = dots[i], b = dots[(i+1) % dots.length]
    const dx = b.x - a.x, dy = b.y - a.y
    const lengthSquared = dx*dx + dy*dy
    if (!lengthSquared) continue
    const t = ((point.x - a.x)*dx + (point.y - a.y)*dy) / lengthSquared
    if (t <= 0 || t >= 1) continue
    const d = Math.hypot(point.x - a.x - t*dx, point.y - a.y - t*dy)
    if (d <= distance) {
      distance = d
      index = i + 1
    }
  }
  return index
}
