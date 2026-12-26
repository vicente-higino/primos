import type { Look, Top } from "./drawing.ts"

/*
 * Where everything lies on one half of a pizza (owner request, 2026-12-26). Pure numbers, from the centre: the left half has
 * x below zero, and the right one is the same turned around. A half shows every topping it has, however many there are.
 */
export type Topped = Look & { top: Top }
export type Bit = { top: Top; color: string; x: number; y: number; turn: number }
export type HalfPlan = { cover: string; sauce?: string; /** Lines poured over it, already cut at the middle. */ streams: { color: string; path: string }[]; bits: Bit[] }
/** From the edge of the dough inwards. */
export const radius = { dough: 56, sauce: 49, cheese: 46 } as const
/** The drawing is this much larger than the numbers here. */
export const unit = 1.893

const big: readonly Top[] = ["slices", "tomato", "squares", "egg", "dollops"], medium: readonly Top[] = ["strips", "arcs", "rings", "olives", "leaves"]
const shown = { big: 7, medium: 6 }
const amounts: Partial<Record<Top, number>> = { grains: 20, shreds: 52, grated: 34, powder: 34 }
const polar = (r: number, degrees: number): [number, number] => [r * Math.cos(degrees * Math.PI / 180), r * Math.sin(degrees * Math.PI / 180)]
// Far enough from the middle to stay in their half, and from each other. The first five are spread out by themselves.
const bigPlaces = [polar(33, 108), polar(33, 180), polar(33, 252), polar(15, 140), polar(15, 220), polar(33, 144), polar(33, 216)]
/** Only for a topping asked for twice, over the others. */
const morePlaces = [polar(24, 180), polar(38, 126), polar(38, 234)]
const mediumPlaces = [polar(25, 162), polar(38, 234), polar(38, 126), polar(25, 214), polar(39, 198), polar(39, 162), polar(23, 112), polar(23, 248)]

/** Five long waves across the pizza, each a little uphill. */
const waves = [-2, -1, 0, 1, 2].map(row => { const y = row * 16.4, wide = Math.sqrt(41 ** 2 - y ** 2); return Array.from({ length: 41 }, (_, i): [number, number] => { const x = -wide + i * wide / 20; return [x, y - x * .21 + 3 * Math.sin(x / 7)] }) })
/** Spoonfuls from the middle outwards, none of them on the line between the halves. */
const rays = [112.5, 157.5, 202.5, 247.5]
/** The part of a line that lies on this side, lifted where it leaves it. */
function cut(points: readonly [number, number][], side: 1 | -1) {
  let on = false, path = ""
  for (const [x, y] of points) { const inside = x * side >= -.4; if (inside) path += (on ? "L" : "M") + (x * unit).toFixed(1) + " " + (y * unit).toFixed(1); on = inside }
  return path
}
/** `side`: -1 is the left half. A topping listed twice, as when more of it was asked for, takes twice the places. */
export function halfPlan(looks: readonly Topped[], side: 1 | -1): HalfPlan {
  const covers = looks.filter(l => l.top === "cover"), cover = covers[0]?.color ?? "#ffcf58"
  // A second cheese melts over the first in spoonfuls.
  const rest = looks.filter(l => l.top !== "cover" && l.top !== "sauce").concat(covers.filter(l => l.color !== cover).map(l => ({ ...l, top: "dollops" as const })))
  const bits: Bit[] = [], put = (l: Topped, [x, y]: readonly [number, number], turn: number) => bits.push({ top: l.top, color: l.color, x: x * -side, y: y * -side, turn: (turn + (side > 0 ? 180 : 0)) % 360 })
  const spread = (kinds: readonly Top[], places: readonly [number, number][], alone: number) => { const these = rest.filter(l => kinds.includes(l.top)); const twice = these.some((l, i) => these.findIndex(x => x.top === l.top && x.color === l.color) !== i); if (these.length) places.slice(0, these.length > 1 ? places.length : alone).concat(twice ? morePlaces : []).forEach((p, i) => put(these[i % these.length], p, i * 77 + 20)) }
  const small = rest.filter(l => amounts[l.top]), under = small.filter(l => l.top === "shreds"), sow = (l: Topped, k: number) => { const n = Math.max(9, Math.round(amounts[l.top]! / (1 + .3 * (small.length - 1)))); for (let i = 0; i < n; i++) { const p = polar(41 * Math.sqrt((i + .6) / n), 20 + k * 47 + i * 137.5); if (p[0] < -2.5) put(l, p, i * 67) } }
  under.forEach(sow); for (const l of rest.filter((l, i) => l.top === "swirl" && rest.findIndex(x => x.top === l.top && x.color === l.color) === i)) for (const a of rays) put(l, [-.01, 0], a); spread(big, bigPlaces, shown.big); spread(medium, mediumPlaces, shown.medium); small.filter(l => l.top !== "shreds").forEach((l, k) => sow(l, k + under.length))
  const lines = rest.filter((l, i) => l.top === "zigzag" && rest.findIndex(x => x.top === l.top && x.color === l.color) === i)
  return { cover, sauce: looks.find(l => l.top === "sauce")?.color, streams: lines.map(l => ({ color: l.color, path: waves.map(w => cut(w, side)).join("") })), bits }
}
/** Melted cheese never ends in a perfect circle. */
export function melted(side: 1 | -1) {
  const start = side < 0 ? 90 : -90
  return "M0 " + (side < 0 ? radius.cheese : -radius.cheese) * unit + Array.from({ length: 35 }, (_, i) => { const a = start + (i + 1) * 5, r = radius.cheese + 1.5 * Math.sin((a + 90) * .122) + Math.cos((a + 90) * .28), [x, y] = polar(r * unit, a); return `L${x.toFixed(1)} ${y.toFixed(1)}` }).join("") + "L0 " + (side < 0 ? -radius.cheese : radius.cheese) * unit
}
