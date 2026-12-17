import type { Area, Point } from "./areas"

export type MapData = {
  streets: [string, number, [number, number][]][]
  places: [string, number, number][]
  bounds: [number, number, number, number]
}
export type View = { center: Point; span: number }
export type Size = { width: number; height: number }
export type Pixel = { x: number; y: number }
const latitudeScale = Math.cos(22.81 * Math.PI / 180)
const origin = { lat: -22.81, lng: -43.323 }
export const home = { center: origin, span: .03 }
export const clampSpan = (span: number) => Math.min(.24, Math.max(.00075, span))

export function frame(points: Point[], size: Size): View {
  if (!points.length) return home
  const xs = points.map(p => p.lng), ys = points.map(p => p.lat)
  const left = Math.min(...xs), right = Math.max(...xs), bottom = Math.min(...ys), top = Math.max(...ys)
  return {
    center: { lat: (bottom + top) / 2, lng: (left + right) / 2 },
    span: points.length === 1 ? .009 : clampSpan(Math.max(right - left, (top - bottom) * size.width / size.height / latitudeScale) * 1.35),
  }
}

export function projection({ center, span }: View, { width, height }: Size) {
  const dx = span / width, dy = dx * latitudeScale
  return {
    project: ({lat, lng}: Point) => ({ x: width/2 + (lng - center.lng)/dx, y: height/2 - (lat - center.lat)/dy }),
    location: ({x, y}: Pixel) => ({ lat: center.lat - (y - height/2)*dy, lng: center.lng + (x - width/2)*dx }),
  }
}

const colors = ["#08755e", "#365eac", "#8952a0", "#a36210", "#13778d"]
export const areaColor = (area: Area, index: number) => area.active ? colors[index % colors.length] : "#707670"
