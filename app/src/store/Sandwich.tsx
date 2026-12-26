import type { ReactNode } from "react"
import type { Look, Piece } from "./drawing.ts"
import { isBread, isLayer } from "./drawing.ts"
import { Drops } from "./Motion.tsx"

const heights: Record<string, number> = { thick: 15, links: 11, sheet: 6, melt: 6, wavy: 7, rounds: 7, strips: 7, egg: 9, crumbs: 7 }
const gap = 1.6
const wave = "M9 3.5" + Array.from({ length: 8 }, (_, i) => `q6.4 ${i % 2 ? 5 : -5} 12.75 0`).join("")
const straw = "M10 6" + Array.from({ length: 17 }, (_, i) => `L${13 + i * 6} ${i % 2 ? 5.5 : .5}`).join("") + "L111 6.5L10 7Z"
const frill = "M7 2.5q0-2 2-2h102q2 0 2 2v2" + Array.from({ length: 9 }, (_, i) => `q-5.9 ${i % 2 ? 1 : 6} -11.780 0`).join("") + "z"

/** Drawn from y = 0, in the colour of its group. `fine` is left out of the smallest pictures by the page's style. */
function LayerShape({ look: { as, color } }: { look: Look }) {
  const h = heights[as]
  if (as === "strips") return <><path d={wave} fill="none" stroke={color} strokeWidth="6" strokeLinecap="round" /><path className="fine" d={wave} fill="none" stroke="#fff" strokeWidth="1.3" strokeLinecap="round" opacity=".4" /></>
  if (as === "crumbs") return <path d={straw} stroke={color} strokeWidth="1.5" strokeLinejoin="round" />
  if (as === "egg") return <><rect x="12" y="0" width="96" height={h} rx="4.5" stroke="#ccd4dc" strokeWidth="1" /><path d="M46 4a14 7 0 0 1 28 0z" fill="#ffb400" /></>
  // A slice hangs a little over the edges, so cheese does not look like one more meat. Melted, its corners fall over what is under it.
  if (as === "sheet") return <path d="M8 0h104v2q0 4 -6 4H14q-6 0 -6 -4z" />
  if (as === "melt") return <path d="M8 0h104v3q0 2-3 2h-9l-8 7q-2 1.5-4 0l-8-7H52l-9 8q-2 1.5-4 0l-9-8H11q-3 0-3-2z" />
  if (as === "wavy") return <><path d={frill} /><path className="fine" d="M12 2.8h96" stroke="#fff" strokeWidth="1.2" strokeLinecap="round" opacity=".35" /></>
  if (as === "rounds") return <>{[9, 43.5, 78].map(x => <g key={x}><rect x={x} y="0" width="33" height={h} rx="3" /><rect className="fine" x={x + 3} y="2" width="27" height="3" rx="1.5" fill="#fff" opacity=".32" /></g>)}</>
  if (as === "links") return <><rect x="11" y="0" width="48.5" height={h} rx="5.5" /><rect x="60.5" y="0" width="48.5" height={h} rx="5.5" /><path className="fine" d="M18 3h26M68 3h26" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" opacity=".35" /></>
  return <><rect x="13" y="0" width="94" height={h} rx="7" /><g className="fine" strokeLinecap="round"><path d="M22 3.5h50" stroke="#fff" strokeWidth="1.5" opacity=".22" /><path d="M27 11l5-4M45 11l5-4M63 11l5-4M81 11l5-4" stroke="#000" strokeWidth="2" opacity=".28" /></g></>
}
/** Sauce runs a little over the edge of what it lies on. */
const drip = (at: number) => { const xs = [[24, 58, 90], [38, 74, 98], [20, 50, 82]][at % 3]; return "M12 0h96q2 0 2 1.6t-2 1.6" + xs.toReversed().map((x, i) => `H${x + 3}v${3 + (i + at) % 3 * 2}a3 3 0 0 1-6 0v${-3 - (i + at) % 3 * 2}`).join("") + "H12q-2 0-2-1.6T12 0z" }

type Loaf = { tall: number; low: number; top: (color: string) => ReactNode; bottom: (color: string) => ReactNode }
const dome = "M14 28v-6C14 6 36 0 60 0s46 6 46 22v6z", half = (c: string) => <><path d="M14 0h92v4q0 10 -10 10H24q-10 0 -10 -10z" fill={c} /><path className="fine" d="M14 0h92v2.5H14z" fill="#fff" opacity=".3" /></>
const slab = (c: string) => <><rect x="10" y="0" width="100" height="10" rx="3.5" fill={c} /><rect x="13" y="2.2" width="94" height="5.6" rx="2" fill="#fff" opacity=".45" /></>
const loaves: Record<string, Loaf> = {
  bread: { tall: 28, low: 14, bottom: half, top: c => <><path d={dome} fill={c} />{[[38, 10], [58, 6], [79, 11], [48, 17], [69, 17]].map(([x, y]) => <ellipse key={x} cx={x} cy={y} rx="2.8" ry="1.7" fill="#fff" opacity=".72" />)}</> },
  smooth: { tall: 28, low: 14, bottom: half, top: c => <><path d={dome} fill={c} /><path d="M27 15C33 8 45 5.5 58 5" fill="none" stroke="#fff" strokeWidth="3.5" strokeLinecap="round" opacity=".45" /></> },
  sliced: { tall: 10, low: 10, bottom: slab, top: slab },
  french: { tall: 20, low: 12, bottom: c => <path d="M8 0h104v2q0 10-12 10H20Q8 12 8 2z" fill={c} />, top: c => <><path d="M8 20v-5C8 4 26 0 60 0s52 4 52 15v5z" fill={c} /><path d="M32 12l9-8M53 11l9-8M74 11l9-7" stroke="#fff" strokeWidth="3" strokeLinecap="round" opacity=".5" /></> },
}
const down = (y: number) => ({ transform: `translate(0px, ${y}px)` })
/** Bread below and above, and every layer between. `room`: the least height kept, so sandwiches side by side share a scale. */
export function Stack({ pieces, color, room = 112 }: { pieces: readonly Piece[]; color: string; room?: number }) {
  const held = pieces.find(p => isBread(p.as)), bread = held?.color ?? color, loaf = loaves[held?.as ?? "bread"] ?? loaves.bread
  const inner = pieces.filter(p => isLayer(p.as) && !isBread(p.as)).slice(0, 18), sauces = pieces.filter((p, i, all) => p.as === "drop" && all.findIndex(x => x.as === "drop" && x.color === p.color) === i).slice(0, 3)
  const stacked = inner.reduce((sum, p) => sum + heights[p.as] + gap, 0), box = Math.max(room, loaf.tall + loaf.low + stacked + gap * 2 + 2), bottom = box - loaf.low
  const tops = inner.map((_, i) => bottom - inner.slice(0, i + 1).reduce((sum, p) => sum + heights[p.as] + gap, 0)), top = tops.at(-1) ?? bottom, seen = new Map<string, number>()
  // The first sauce goes under the bread, the next on the lowest layer and the last in the middle.
  const rests = [top, tops[0] ?? bottom, tops[Math.floor(inner.length / 2)] ?? bottom]
  return <svg className="drawing" viewBox={`0 0 120 ${box}`} preserveAspectRatio="xMidYMax meet" aria-hidden="true">
    <g style={down(bottom)}>{loaf.bottom(bread)}</g>
    {inner.map((p, i) => { const kind = p.as + p.color, nth = seen.get(kind) ?? 0; seen.set(kind, nth + 1); return <g key={kind + nth} className="layer" fill={p.color} style={down(tops[i])}><Drops><LayerShape look={p} /></Drops></g> })}
    <g className="sauces">{sauces.map((s, i) => <g key={s.color} className="layer" fill={s.color} style={down(rests[i] - .8)}><Drops><path d={drip(i)} /></Drops></g>)}</g>
    <g className="layer" style={down(top - gap - loaf.tall)}>{loaf.top(bread)}</g>
  </svg>
}
