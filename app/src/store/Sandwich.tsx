import { useId, type ReactNode } from "react"
import { baked, cream, deep, glow, Ground, isLight, mix, palette, random, shaded, specks, type Palette } from "./art.tsx"
import type { Look, Piece } from "./drawing.ts"
import { isBread, isLayer } from "./drawing.ts"
import { Drops } from "./Motion.tsx"

const heights: Record<string, number> = { thick: 22, links: 21, sheet: 11, melt: 10, wavy: 13, rounds: 14, strips: 11, egg: 14, crumbs: 10 }
const onionLike = (look: Look) => look.as === "rounds" && isLight(look.color)
const heightOf = (look: Look) => onionLike(look) ? 10 : heights[look.as]
const next = random(11), scatter = (count: number, w: number, h: number) => specks(Array.from({ length: count }, () => [next() * w - w / 2, next() * h - h / 2]))
const crumbsLight = scatter(26, 172, 14), crumbsDark = scatter(26, 172, 14)
const straws = Array.from({ length: 58 }, (_, i) => { const x = -94 + i * 3.25, tilt = next() * 16 - 8, y = next() * 6 - 3; return `M${(x - 6).toFixed(1)} ${(y + tilt / 2).toFixed(1)}L${(x + 6).toFixed(1)} ${(y - tilt / 2).toFixed(1)}` })
const seeds = Array.from({ length: 26 }, () => { const x = next() * 148 - 74; return { x, y: -10 - next() * (32 - x * x / 210), turn: Math.round(next() * 110 - 55) } })

/** Around the middle of the layer, from -100 to 100. `flip` turns every other repeat, so doubles are not copies. */
function layer(look: Look, flip: boolean, { paint }: Palette): ReactNode {
  const { as, color: c } = look
  if (as === "strips") return <><path d="M-98-4Q-83-12-62-5T-23-6T22-5T66-5T99-5L95 6Q78 1 62 6T20 6T-22 6T-65 6T-97 6Z" fill={c} stroke={deep(c, .35)} strokeWidth="1" /><path d="M-92 0Q-78-6-60 0T-22 0T21 0T62 0T95 0" fill="none" stroke={mix(c, "#ffb486", .8)} strokeWidth="3" /></>
  if (as === "crumbs") return <g fill="none"><path d={straws.join("")} stroke={mix(c, "#a8520c", .6)} strokeWidth="4.4" /><path d={straws.filter((_, i) => i % 3).join("")} stroke={c} strokeWidth="3" /><path d={straws.filter((_, i) => !(i % 3)).join("")} stroke={glow(c, .5)} strokeWidth="3" /></g>
  if (as === "egg") return <><path d="M-87 4Q-90-10-55-8H65Q107 1 72 8H-70Z" fill={mix(c, "#fff9dc", .5)} stroke="#e8dcae" strokeWidth="1" /><ellipse cx="32" cy="-2" rx="22" ry="11" fill={paint(["#ffd75e", "#ffae1f"])} /><path d="M20-6Q25-10 33-9" fill="none" stroke={cream} strokeWidth="3" /></>
  if (as === "melt") return <g transform={flip ? "scale(-1 1)" : undefined}><path d="M-97-6H91Q103-2 91 4L48 6Q37 8 32 15Q24 22 16 13L-2 5H-71Q-82 20-86 6Z" fill={paint(shaded(c))} /><path d="M-70-1H-18" fill="none" stroke={glow(c, .75)} strokeWidth="2.4" /></g>
  if (as === "wavy") return <><path d="M-92-8H94Q116-1 96 5Q89 17 72 6T43 7T12 6T-20 8T-54 6T-87 8Q-115 5-92-8" fill={mix(c, "#0a6a45", .55)} /><path d="M-95 3Q-84-5-70 2T-40 1T-9 2T19 1T49 1T80 1L96 0" fill="none" stroke={mix(c, "#c8f04e", .55)} strokeWidth="6" /></>
  if (onionLike(look)) return <g fill="none">{[-46, 40].map(x => <g key={x} transform={`translate(${x} 0) rotate(${x / 12})`}><ellipse rx="47" ry="6" stroke={mix(c, "#7c1f63", .72)} strokeWidth="6.5" /><ellipse rx="47" ry="6" stroke={mix(c, "#fff0fa", .6)} strokeWidth="3" /></g>)}</g>
  if (as === "rounds") return <>{[-46, 46].map(x => <g key={x} transform={`translate(${x} 0) rotate(${x / 18})`}><rect x="-47" y="-8" width="94" height="16" rx="7" fill={mix(c, "#c81c10", .25)} /><path d="M-38-2H36" stroke={mix(c, "#ff9a62", .55)} strokeWidth="4" /></g>)}</>
  if (as === "links") return <>{[-50, 50].map(x => <g key={x} transform={`translate(${x} 0)`}><rect x="-49" y="-11" width="98" height="22" rx="11" fill={paint(baked(c))} /><path d="M-34-4H30" stroke={mix(c, "#ffc09a", .6)} strokeWidth="3" /></g>)}</>
  if (as === "sheet") return <><path d="M-88-6H86C111-3 81 12 63 6S27 12 0 6S-47 12-72 7Q-101 7-88-6" fill={c} stroke={deep(c, .25)} strokeWidth=".8" /><path d="M-81 3Q-58-2-40 3T0 2T44 2T82 2" fill="none" stroke={mix(c, "#fff0d2", .6)} strokeWidth="2" /></>
  return <><path d="M-92 0Q-98-10-84-14H82Q97-13 94 0L91 6Q82 12 61 10H-69Q-93 12-92 0Z" fill={paint([mix(c, "#e08a4a", .45), c, deep(c, .5)])} /><path className="fine" d={crumbsLight} stroke={mix(c, "#ffb072", .6)} strokeWidth="2" /><path className="fine" d={crumbsDark} stroke={deep(c, .6)} strokeWidth="2.2" /><path d={Array.from({ length: 9 }, (_, i) => `M${-82 + i * 19}-5l6 10`).join("")} fill="none" stroke={deep(c, .7)} strokeWidth="4" /></>
}
/** Runs over the edge of what it lies on. */
const drips = ["M-88-2Q-44-5 0-3T88-2Q90 3 82 4Q76 11 70 4T56 3Q0 5-56 3Q-62 22-70 3Q-90 5-88-2", "M-86-2Q-40-5 0-3T86-2Q88 3 66 3Q58 23 48 3Q26 4 6 3Q-3 17-12 3Q-50 5-80 3Q-89 2-86-2", "M-84-2Q-44-5 0-3T86-2Q88 3 76 3Q50 4 32 3Q21 20 11 3Q-12 4-32 3Q-42 15-52 3Q-88 5-84-2"]

type Loaf = { tall: number; low: number; top: (c: string, p: Palette) => ReactNode; bottom: (c: string, p: Palette) => ReactNode }
const heel = (c: string, { paint }: Palette) => <path d="M-91-7H91Q96 22 72 25Q0 31-72 25Q-96 21-91-7" fill={paint(baked(c))} />
const dome = (c: string, { paint }: Palette) => <><path d="M-94-5C-91-74 88-75 94-5Q97 4 88 6Q0 10-88 6Q-98 5-94-5" fill={paint(baked(c))} /><path d="M-75-22Q-59-41-18-44" fill="none" stroke={glow(c, .75)} strokeWidth="4" /></>
const slab = (c: string, { paint }: Palette) => <><rect x="-99" y="-11" width="198" height="22" rx="8" fill={paint([c, mix(c, "#7a2f0c", .45)])} /><rect x="-93" y="-6.5" width="186" height="13" rx="5" fill={paint([glow(c, .85), glow(c, .5)])} /></>
const loaves: Record<string, Loaf> = {
  bread: { tall: 58, low: 27, bottom: heel, top: (c, p) => <>{dome(c, p)}<g fill={cream}>{seeds.map(({ x, y, turn }, i) => <ellipse key={i} rx="3.6" ry="1.5" transform={`translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${turn})`} />)}</g></> },
  smooth: { tall: 58, low: 27, bottom: heel, top: dome },
  sliced: { tall: 14, low: 11, bottom: (c, p) => <g transform="translate(0 4)">{slab(c, p)}</g>, top: slab },
  french: { tall: 50, low: 25, bottom: (c, { paint }) => <path d="M-108-7H108Q112 20 80 22Q0 26-80 22Q-112 20-108-7" fill={paint(baked(c))} />, top: (c, { paint }) => <><path d="M-110-4C-106-58 104-60 110-4Q112 5 100 6Q0 9-100 6Q-113 5-110-4" fill={paint(baked(c))} /><g fill={glow(c, .7)}>{[-66, -22, 22, 66].map(x => <ellipse key={x} rx="5" ry="14" transform={`translate(${x} ${-30 + Math.abs(x) / 9}) rotate(38)`} />)}</g></> },
}
const down = (y: number) => ({ transform: `translate(120px, ${y}px)` })
/** Bread below and above, and every layer between, touching each other. `room`: the least height kept, so sandwiches side by side share a scale. */
export function Stack({ pieces, color, room = 112 }: { pieces: readonly Piece[]; color: string; room?: number }) {
  const paints = palette(useId()), held = pieces.find(p => isBread(p.as)), bread = held?.color ?? color, loaf = loaves[held?.as ?? "bread"] ?? loaves.bread
  const inner = pieces.filter(p => isLayer(p.as) && !isBread(p.as)).slice(0, 18), sauces = pieces.filter((p, i, all) => p.as === "drop" && all.findIndex(x => x.as === "drop" && x.color === p.color) === i).slice(0, 3)
  const stacked = inner.reduce((sum, p) => sum + heightOf(p), 0), box = Math.max(room * 2, loaf.tall + loaf.low + stacked + 22), floor = box - loaf.low - 7
  // The middle of each layer, from the bottom up.
  const middles = inner.map((p, i) => floor - 5 - inner.slice(0, i).reduce((sum, x) => sum + heightOf(x), 0) - heightOf(p) / 2), roof = floor - 5 - stacked, above = (i: number) => (middles[i] ?? roof) - (inner[i] ? heightOf(inner[i]) / 2 : 0) + 4
  // The first sauce goes under the bread, the next on the lowest layer and the last in the middle.
  const rests = [roof + 3, above(0), above(Math.floor(inner.length / 2))], seen = new Map<string, number>()
  const body = inner.map((p, i) => { const kind = p.as + p.color, nth = seen.get(kind) ?? 0; seen.set(kind, nth + 1); return <g key={kind + nth} className="layer" fill={p.color} style={down(middles[i])}><Drops>{layer(p, nth % 2 > 0, paints)}</Drops></g> })
  const heelShape = loaf.bottom(bread, paints), topShape = loaf.top(bread, paints)
  return <svg className="drawing" viewBox={`0 0 240 ${box}`} preserveAspectRatio="xMidYMax meet" aria-hidden="true" strokeLinecap="round" strokeLinejoin="round">
    <g style={down(floor)}><Ground x={0} y={loaf.low} w={90} />{heelShape}</g>
    {body}
    <g className="sauces">{sauces.map((s, i) => <g key={s.color} className="layer" fill={s.color} style={down(rests[i])}><Drops><path d={drips[i]} /><path d="M-74-1Q-40-3-8-1" fill="none" stroke={mix(s.color, "#ffffff", .5)} strokeWidth="2" opacity=".7" /></Drops></g>)}</g>
    <g className="layer" style={down(roof - 1)}>{topShape}{paints.defs()}</g>
  </svg>
}
