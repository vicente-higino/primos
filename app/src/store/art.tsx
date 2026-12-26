import type { ReactNode } from "react"
import type { Top } from "./drawing.ts"

/*
 * The look of the drawings (owner decision, 2026-12-26: direction A, "Forno", proposed by Codex): volume and baked colours.
 * Every shade is worked out from the ingredient's own colour, so what a manager chooses in Desenhos still decides.
 */
const parts = (c: string) => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16))
export const mix = (a: string, b: string, t: number) => { const to = parts(b); return "#" + parts(a).map((v, i) => Math.round(v + (to[i] - v) * t).toString(16).padStart(2, "0")).join("") }
export const isLight = (c: string) => { const [r, g, b] = parts(c); return r * .3 + g * .59 + b * .11 > 170 }
export const glow = (c: string, t = .5) => mix(c, "#fff1b4", t)
/** Yellows and oranges brown as they do in the oven, creams turn golden and the others only darken. */
export const deep = (c: string, t = .45) => { const [r, g, b] = parts(c); if (r > 215 && g > 200) return mix(c, "#c98f45", t); return r > 200 && g > 110 && r > b + 60 ? mix(c, "#d9480f", t) : mix(c, "#2a0c14", t) }
export const shaded = (c: string) => [glow(c, .45), c, deep(c)]
export const baked = (c: string) => [glow(c, .65), c, mix(c, "#cf4a0c", .55), mix(c, "#7a1c08", .7)]
export const cream = "#fff6cf"

/** Gradients and shapes used more than once are written once for each drawing. `defs` goes after what uses them. */
export function palette(name: string) {
  const id = "d" + name.replace(/\W/g, ""), made = new Map<string, ReactNode>()
  return {
    paint(stops: readonly string[], across = false) {
      const key = id + stops.join("").replaceAll("#", "") + (across ? "h" : "")
      if (!made.has(key)) made.set(key, <linearGradient key={key} id={key} x2={across ? 1 : 0} y2={across ? 0 : 1}>{stops.map((c, i) => <stop key={i} offset={i / (stops.length - 1)} stopColor={c} />)}</linearGradient>)
      return `url(#${key})`
    },
    share(shape: string, draw: () => ReactNode) { const key = id + shape.replace(/\W/g, ""); if (!made.has(key)) made.set(key, <g key={key} id={key}>{draw()}</g>); return "#" + key },
    defs: () => <defs>{[...made.values()]}</defs>,
  }
}
export type Palette = ReturnType<typeof palette>
export function random(seed: number) { let s = seed; return () => (s = s * 16807 % 2147483647) / 2147483647 }
const n = (v: number) => String(Math.round(v * 10) / 10)
/** Many round specks as one line of no length each, so they cost one element. */
export const specks = (points: readonly (readonly [number, number])[]) => points.map(([x, y]) => `M${n(x)} ${n(y)}h0`).join("")
/** An outline that is never a perfect circle. */
export function rough(r: number, by: number, seed: number, points = 64) { const next = random(seed); return "M" + Array.from({ length: points }, (_, i) => { const a = i * Math.PI * 2 / points, d = r + (next() - .5) * by; return (i ? "L" : "") + n(Math.cos(a) * d) + " " + n(Math.sin(a) * d) }).join("") + "z" }
export const Ground = ({ x = 120, y, w }: { x?: number; y: number; w: number }) => <ellipse cx={x} cy={y} rx={w} ry="8" fill="#779cb8" opacity=".3" />

const splash = rough(15, 8, 7, 32), blob = rough(17, 6, 19, 24)
/** One piece of each topping, about 28 wide around its own centre. */
export function toppingShape(top: Top, c: string, { paint }: Palette): ReactNode {
  const dark = deep(c), bright = glow(c)
  switch (top) {
    case "slices": { const pale = isLight(c); return <><ellipse cy="1" rx="14" ry="14" fill={dark} /><circle cy="-.5" r="12.8" fill={paint(shaded(c))} />{pale ? <><circle cy="-.5" r="8.5" fill={mix(c, "#ffffff", .45)} /><path d="M0-4.5v1M4 2l-1-.5M-4 2l1-.5" stroke={mix(c, "#a4581c", .75)} strokeWidth="2.4" /></> : <><path d={specks([[-6, -5], [3, -8], [8, -1], [-2, 1], [4, 7], [-7, 5]])} stroke={mix(c, "#ffc27a", .65)} strokeWidth="3" /><path d={specks([[-1, -5], [6, 4], [-8, 0], [0, 8]])} stroke={dark} strokeWidth="2.4" /></>}</> }
    case "tomato": return <><circle r="17" fill={c} stroke={dark} strokeWidth="2" />{[90, 210, 330].map(a => <g key={a} transform={`rotate(${a}) translate(8.5 0)`}><ellipse rx="4.6" ry="6.4" fill={mix(c, "#8f120c", .5)} /><circle r="1.8" fill={cream} /></g>)}<circle r="3.4" fill={mix(c, "#ffb27a", .6)} /></>
    case "squares": return <><rect x="-12" y="-8" width="25" height="16" rx="3" fill={mix(c, "#f2664f", .3)} stroke={mix(c, "#b5382c", .5)} strokeWidth="1.2" /><path d="M-8-4H8" stroke={mix(c, "#ffe0b8", .65)} strokeWidth="2" /></>
    case "egg": return <><ellipse rx="17.5" ry="14.5" fill={mix(c, "#fff9dc", .5)} stroke="#e8d9a8" strokeWidth="1" /><circle cx="-1" r="8.6" fill="#ffbe25" stroke="#e3831d" strokeWidth="1.3" /><path d="M-5-3q2-2.5 5-2.5" fill="none" stroke="#ffeaa0" strokeWidth="1.8" /></>
    case "dollops": return <path d={blob} fill={paint([glow(c, .12), deep(c, .12)])} stroke={deep(c, .3)} strokeWidth="1.3" />
    case "cover": case "sauce": return <path d={splash} fill={c} stroke={deep(c, .3)} strokeWidth="1.3" />
    case "strips": return <g transform="scale(1.2)"><path d="M-11-5Q-6-8 0-5T11-5L10 4Q5 7 0 4T-11 5Z" fill={c} stroke={deep(c, .4)} strokeWidth="1.4" /><path d="M-9-1Q-5-3 0 0T9-1" fill="none" stroke={mix(c, "#ffb486", .8)} strokeWidth="2.6" /></g>
    case "arcs": return <g fill="none"><ellipse rx="14" ry="10" stroke={mix(c, "#7c1f63", .72)} strokeWidth="4.2" /><ellipse rx="14" ry="10" stroke={mix(c, "#fff0fa", .6)} strokeWidth="2" /></g>
    case "rings": return <g fill="none"><path d="M0-11c8-4 14 4 10 10 2 8-6 14-10 9-6 4-14-2-10-9-4-8 2-14 10-10z" stroke={dark} strokeWidth="5.4" /><path d="M0-11c8-4 14 4 10 10 2 8-6 14-10 9-6 4-14-2-10-9-4-8 2-14 10-10z" stroke={mix(c, "#9be05a", .3)} strokeWidth="3" /></g>
    case "olives": return <><ellipse rx="5.4" ry="6.2" fill="none" stroke={mix(c, "#1c1a20", .62)} strokeWidth="5.2" /><path d="M-5-4q2-3 5-3" fill="none" stroke={glow(c, .3)} strokeWidth="1.4" /></>
    case "leaves": return <><path d="M-14 1Q-4-19 14-3Q4 16-14 1" fill={mix(c, "#0f7a45", .35)} stroke={deep(c, .45)} strokeWidth="1.6" /><path d="M-11 1L8-2M-2 0L2-5M-1 0L3 5" fill="none" stroke={mix(c, "#d6f27a", .7)} strokeWidth="1.6" /></>
    case "grains": return <><circle r="4.2" fill={c} stroke={deep(c, .35)} strokeWidth="1" /><path d="M-1.5-1.5h0" stroke={mix(c, "#ffffff", .7)} strokeWidth="2.2" /></>
    case "shreds": return <><path d="M-14 0L-6-6L14-2L7 5L-10 4Z" fill={mix(c, "#e0701f", .4)} stroke={mix(c, "#9a3f12", .7)} strokeWidth="1.2" /><path d="M-8-2L8 0" stroke={glow(c, .55)} strokeWidth="2" /></>
    case "swirl": return <><path d="M8 0Q38-8 60-10C84-10 84 14 60 11Q32 6 8 0Z" fill={mix(c, "#ffffff", .45)} stroke={mix(c, "#d07a30", .6)} strokeWidth="1.7" /><path d="M42-3Q68-8 69 0" fill="none" stroke="#fff" strokeWidth="3" /></>
    case "grated": return <><path d="M-6 0H6" stroke={mix(c, "#a4581c", .5)} strokeWidth="4.2" opacity=".5" /><path d="M-6 0H6" stroke={bright} strokeWidth="2.8" /></>
    default: return <path d="M-2.4 0h4.8" stroke={c} strokeWidth="2.4" />
  }
}
