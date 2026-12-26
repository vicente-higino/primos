import type { Drawing as Shape, Look, Piece } from "./drawing.ts"
import { sausages } from "./sausages.ts"
import { along, isBread, isLayer, isMeat } from "./drawing.ts"

// The drawings themselves, for the store and for Gestão. They always say nothing to a screen reader: the words beside them do.
const heights: Record<string, number> = { thick: 15, links: 11, sheet: 6, strips: 7, egg: 9, crumbs: 7 }
const gap = 1.6
const wave = (y: number) => "M9 " + (y + 3.5) + Array.from({ length: 8 }, (_, i) => `q6.4 ${i % 2 ? 5 : -5} 12.75 0`).join("")
const straw = (y: number) => `M10 ${y + 6}` + Array.from({ length: 17 }, (_, i) => `L${13 + i * 6} ${y + (i % 2 ? 5.5 : .5)}`).join("") + `L111 ${y + 6.5}L10 ${y + 7}Z`

function LayerShape({ look, y }: { look: Look; y: number }) {
  const h = heights[look.as]
  if (look.as === "strips") return <path d={wave(y)} fill="none" stroke={look.color} strokeWidth="6" strokeLinecap="round" />
  if (look.as === "crumbs") return <path d={straw(y)} fill={look.color} stroke={look.color} strokeWidth="1.5" strokeLinejoin="round" />
  if (look.as === "egg") return <g><rect x="12" y={y} width="96" height={h} rx="4.5" fill={look.color} stroke="#ccd4dc" strokeWidth="1" /><path d={`M46 ${y + 4}a14 7 0 0 1 28 0z`} fill="#ffb400" /></g>
  // A slice hangs a little over the edges, so cheese does not look like one more meat.
  if (look.as === "sheet") return <path d={`M8 ${y}h104v2q0 4 -6 4H14q-6 0 -6 -4z`} fill={look.color} />
  if (look.as === "links") return <g fill={look.color}><rect x="11" y={y} width="48.5" height={h} rx="5.5" /><rect x="60.5" y={y} width="48.5" height={h} rx="5.5" /></g>
  return <rect x="13" y={y} width="94" height={h} rx="7" fill={look.color} />
}
/** Bread below and above, and every layer between. `room`: the least height kept, so sandwiches side by side share a scale. */
export function Stack({ pieces, color, room = 112 }: { pieces: readonly Piece[]; color: string; room?: number }) {
  const bread = pieces.find(p => isBread(p.as))?.color ?? color, inner = pieces.filter(p => isLayer(p.as) && !isBread(p.as)).slice(0, 18)
  const tall = 42 + inner.reduce((sum, p) => sum + heights[p.as] + gap, 0) + gap, box = Math.max(room, tall + 2)
  const bottom = box - 14, tops = inner.map((_, i) => bottom - inner.slice(0, i + 1).reduce((sum, p) => sum + heights[p.as] + gap, 0)), top = tops.at(-1) ?? bottom
  return <svg className="drawing" viewBox={`0 0 120 ${box}`} preserveAspectRatio="xMidYMax meet" aria-hidden="true">
    <path d={`M14 ${bottom}h92v4q0 10 -10 10H24q-10 0 -10 -10z`} fill={bread} />
    {inner.map((p, i) => <LayerShape key={i} look={p} y={tops[i]} />)}
    <g transform={`translate(0 ${top - gap - 28})`}><path d="M14 28v-6C14 6 36 0 60 0s46 6 46 22v6z" fill={bread} />{[[38, 10], [58, 6], [79, 11], [48, 17], [69, 17]].map(([x, top]) => <ellipse key={x} cx={x} cy={top} rx="2.8" ry="1.7" fill="#fff" opacity=".72" />)}</g>
  </svg>
}
/** What lies along a hot dog, over the sausage. Each kind keeps places of its own, so leaving one out moves nothing else. */
function Along({ look, at, y }: { look: Look; at: number; y: number }) {
  const c = look.color, xs = [0, 1, 2, 3, 4, 5, 6].map(k => 18 + (at * 11 + k * 18) % 126), up = y - (at % 3) * 2.5
  if (look.as === "drop") return <path d={`M12 ${y + 5 - at % 3 * 2.6}` + Array.from({ length: 11 }, (_, i) => `q6 ${(i + at) % 2 ? 6.5 : -6.5} 12 0`).join("")} fill="none" stroke={c} strokeWidth="3.6" strokeLinecap="round" />
  if (look.as === "crumbs") return <g stroke={c} strokeWidth="2.2" strokeLinecap="round">{Array.from({ length: 18 }, (_, i) => <path key={i} d={`M${14 + i * 7.4} ${up - 1 + i % 3}l${i % 2 ? 7 : -5} ${i % 3 ? -5 : -8}`} />)}</g>
  if (look.as === "grains" || look.as === "dot") return <g fill={c}>{xs.map(x => <circle key={x} cx={x} cy={up} r="2.9" />)}</g>
  if (look.as === "ring") return <g fill="none" stroke={c} strokeWidth="2.2">{xs.slice(0, 6).map(x => <circle key={x} cx={x} cy={up} r="3.4" />)}</g>
  if (look.as === "egg") return <g>{xs.slice(0, 4).map(x => <g key={x}><circle cx={x} cy={up} r="5" fill="#fff" stroke="#ccd4dc" /><circle cx={x} cy={up} r="2.2" fill="#ffb400" /></g>)}</g>
  if (look.as === "shreds" || look.as === "strips") return <g stroke={c} strokeWidth={look.as === "strips" ? 4 : 2.2} strokeLinecap="round">{xs.map((x, i) => <path key={x} d={`M${x - 4} ${up + (i % 2 ? 2 : -2)}l8 ${i % 2 ? -4 : 4}`} />)}</g>
  return <g fill={c}>{xs.map((x, i) => <rect key={x} x={x - 4} y={up - 3} width="8" height="6" rx="1.6" transform={`rotate(${i % 2 ? 16 : -14} ${x} ${up})`} />)}</g>
}
/** A long bun open at the top, twice the length of a common one. The sausages reach a little past it. */
export function HotDog({ pieces, color, room = 112, ordered }: { pieces: readonly Piece[]; color: string; room?: number; /** Keep the pieces in the order they come. */ ordered?: boolean }) {
  const bread = pieces.find(p => isBread(p.as))?.color ?? color, rows = sausages(pieces)
  const over = pieces.filter(p => !isBread(p.as) && !isMeat(p.as) && p.as !== "none").filter((p, i, all) => all.findIndex(x => x.as === p.as && x.color === p.color) === i).slice(0, 12)
  const box = Math.max(Math.min(room, 82), 70 + rows.length * 9), bun = box - 36, first = bun - 5, top = first - Math.max(0, rows.length - 1) * 9
  return <svg className="drawing" viewBox={`0 0 160 ${box}`} preserveAspectRatio="xMidYMax meet" aria-hidden="true">
    <rect x="12" y={top - 8} width="136" height={box - top} rx="17" fill={bread} /><rect x="12" y={top - 8} width="136" height={box - top} rx="17" fill="#000" opacity=".12" />
    {rows.toReversed().map((row, i) => <g key={i}>{row.map(s => <rect key={s.x} x={s.x} y={top + i * 9} width={s.width} height="15" rx="7.5" fill={s.color} />)}</g>)}
    {(ordered ? over : over.toSorted((a, b) => along.indexOf(a.as) - along.indexOf(b.as))).map((p, i) => <Along key={p.as + p.color} look={p} at={i} y={top + 2} />)}
    <rect x="9" y={bun + 4} width="142" height="32" rx="15" fill={bread} /><path d={`M24 ${bun + 12}h80`} stroke="#fff" strokeWidth="3" strokeLinecap="round" opacity=".35" />
  </svg>
}
const spots = [[-24, -26], [-34, 4], [-15, 12], [-28, 28], [-12, -8], [-10, 35]]
/** One half of a pizza: what covers it, and a few pieces of what goes on top. */
function Half({ looks, side }: { looks: readonly Look[] | undefined; side: 1 | -1 }) {
  const base = looks?.find(l => l.as === "sheet")?.color ?? "#f4c95d", seen = new Set([base]), tops = (looks ?? []).filter(l => l.as !== "none" && !isBread(l.as) && !seen.has(l.color) && seen.add(l.color)).slice(0, 4)
  return <g transform={side < 0 ? undefined : "matrix(-1 0 0 1 120 0)"}><path d="M60 11a49 49 0 0 0 0 98z" fill={looks ? base : "#e9edf1"} />{tops.length > 0 && spots.map(([x, y], i) => { const look = tops[i % tops.length], wideOne = isMeat(look.as) || look.as === "strips" || look.as === "sheet"; return look.as === "egg" ? <g key={i}><circle cx={60 + x} cy={60 + y} r="8" fill="#fff" /><circle cx={60 + x} cy={60 + y} r="3.6" fill="#ffb400" /></g> : <circle key={i} cx={60 + x} cy={60 + y} r={wideOne ? 7.5 : 4} fill={look.color} /> })}</g>
}
export function Disc({ halves, color, scale }: { halves: readonly (readonly Look[] | undefined)[]; color: string; scale: number }) {
  return <svg className="drawing" viewBox="0 0 120 120" preserveAspectRatio="xMidYMax meet" aria-hidden="true"><g transform={`translate(${60 - 60 * scale} ${114 - 114 * scale}) scale(${scale})`}><circle cx="60" cy="60" r="56" fill={color} /><Half looks={halves[0]} side={-1} /><Half looks={halves[1]} side={1} />{halves[0] !== halves[1] && <path d="M60 11v98" stroke="#fff" strokeWidth="1.5" />}</g></svg>
}
const plain = {
  box: (c: string) => <><g fill="#ffc629">{[34, 42, 50, 58, 66, 74].map((x, i) => <rect key={x} x={x} y={22 + (i * 7) % 16} width="7" height="50" rx="2" transform={`rotate(${(i * 5) % 11 - 5} ${x} 70)`} />)}</g><path d="M28 56q32 12 64 0l-8 58H36z" fill={c} /></>,
  can: (c: string) => <><path d="M43 20h34l6 9H37z" fill="#aeb9c4" /><rect x="36" y="28" width="48" height="86" rx="7" fill={c} /><path d="M36 58c18 12 30-10 48 2v18c-18-12-30 10-48-2z" fill="#fff" /></>,
  bottle: (c: string) => <><rect x="50" y="8" width="20" height="11" rx="2" fill="#aeb9c4" /><path d="M52 19h16v14l13 18v57a6 6 0 0 1-6 6H45a6 6 0 0 1-6-6V51l13-18z" fill={c} /><path d="M39 64h42v24H39z" fill="#fff" /></>,
  cup: (c: string) => <><path d="M34 30h52l-7 84H41z" fill={c} /><path d="M31 23h58v9H31z" fill="#aeb9c4" /><path d="M37 60h46l-2 24H39z" fill="#fff" /></>,
  sweet: (c: string) => <><path d="M36 74 14 60v36zM84 74l22-14v36z" fill={c} opacity=".65" /><rect x="33" y="54" width="54" height="42" rx="14" fill={c} /><path d="M50 54l-9 42M66 54l-9 42M82 56l-8 40" stroke="#fff" strokeWidth="5" /></>,
  plate: (c: string) => <><ellipse cx="60" cy="104" rx="50" ry="9" fill="#fff" stroke={c} strokeWidth="2" /><path d="M24 98a36 34 0 0 1 72 0z" fill={c} /><circle cx="60" cy="60" r="5" fill={c} /></>,
}
/** `pieces` and `halves` are what the customer chose; without them, the product as it comes. */
export function Drawing({ drawing, pieces = drawing.pieces, halves = [undefined, undefined], room }: { drawing: Shape; pieces?: readonly Piece[]; halves?: readonly (readonly Look[] | undefined)[]; room?: number }) {
  if (drawing.figure === "stack") return <Stack pieces={pieces} color={drawing.color} room={room} />
  if (drawing.figure === "hotdog") return <HotDog pieces={pieces} color={drawing.color} room={room} ordered={drawing.ordered} />
  if (drawing.figure === "disc") return <Disc halves={halves} color={drawing.color} scale={drawing.scale} />
  return <svg className="drawing" viewBox="0 0 120 116" preserveAspectRatio="xMidYMax meet" aria-hidden="true">{plain[drawing.figure](drawing.color)}</svg>
}
/** The small picture of one ingredient, for a button or a list. A layer is shown as a piece of itself. */
export function Icon({ look }: { look: Look }) {
  const c = look.color, line = "#1b223033"
  const drawn = {
    bread: <path d="M3 13c0-6 4-8 9-8s9 2 9 8v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" fill={c} />, long: <><rect x="1.5" y="6" width="21" height="7" rx="3.5" fill={c} /><rect x="1.5" y="12" width="21" height="7.5" rx="3.7" fill={c} stroke={line} /></>, thick: <rect x="2" y="7.5" width="20" height="9" rx="4.5" fill={c} />, links: <g fill={c}><rect x="1" y="8.5" width="10.5" height="7" rx="3.5" /><rect x="12.5" y="8.5" width="10.5" height="7" rx="3.5" /></g>, sheet: <path d="M2 9h20l-3 7-4-2-4 3-4-3-3 1z" fill={c} stroke={line} />,
    strips: <path d="M2 9q3.3-5 6.6 0t6.6 0T22 9M2 16q3.3-5 6.6 0t6.6 0 6.8 0" fill="none" stroke={c} strokeWidth="3.4" strokeLinecap="round" />, egg: <><path d="M12 3c6 0 9 4 9 9 0 6-4 9-10 9S3 17 3 12s3-9 9-9z" fill={c} stroke={line} /><circle cx="12" cy="12" r="4" fill="#ffb400" /></>,
    crumbs: <path d="M3 18 9 6m-2 13L18 8M5 10l14 8M11 5l4 14m-3-9 9-2" stroke={c} strokeWidth="2.4" strokeLinecap="round" />, drop: <path d="M12 2.5c4 5 6.5 8 6.5 12a6.5 6.5 0 0 1-13 0c0-4 2.5-7 6.5-12z" fill={c} stroke={line} />,
    grains: <g fill={c} stroke={line}>{[[7, 7], [15, 5.5], [11, 12.5], [18, 13], [6, 17], [14, 19]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="3.1" />)}</g>, ring: <g fill="none" stroke={c} strokeWidth="3.4"><circle cx="9" cy="9.5" r="5.4" /><circle cx="16" cy="16" r="4.4" /></g>,
    shreds: <path d="M4 7l6 3m2-5l5 4M3 14l7-1m4-1l7 2M5 20l6-3m4 4l4-5" stroke={c} strokeWidth="2.8" strokeLinecap="round" />, leaf: <path d="M4 20C3 9 9 4 20 4c0 11-5 17-16 16zm0 0L14 10" fill={c} stroke="#ffffffaa" strokeWidth="1.4" />, dot: <circle cx="12" cy="12" r="6.5" fill={c} />, none: null,
  }
  return <svg className="mark-icon" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">{drawn[look.as]}</svg>
}
