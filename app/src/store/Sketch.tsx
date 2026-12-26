import type { Drawing as Shape, Look, Piece } from "./drawing.ts"
import { Pizza } from "./Pizza.tsx"
import { Plain } from "./Plain.tsx"
import { Stack } from "./Sandwich.tsx"
import { sausages } from "./sausages.ts"
import { along, isBread, isMeat } from "./drawing.ts"

// The drawings themselves, for the store and for Gestão. They always say nothing to a screen reader: the words beside them do.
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
/** `pieces` and `halves` are what the customer chose; without them, the product as it comes. */
export function Drawing({ drawing, pieces = drawing.pieces, halves, room }: { drawing: Shape; pieces?: readonly Piece[]; halves?: readonly (readonly Look[] | undefined)[]; room?: number }) {
  if (drawing.figure === "stack") return <Stack pieces={pieces} color={drawing.color} room={room} />
  if (drawing.figure === "hotdog") return <HotDog pieces={pieces} color={drawing.color} room={room} ordered={drawing.ordered} />
  if (drawing.figure === "disc") return <Pizza halves={halves ?? (pieces.length ? [pieces, pieces] : [undefined, undefined])} color={drawing.color} scale={drawing.scale} />
  return <Plain drawing={drawing} pieces={pieces} />
}
/** The small picture of one ingredient, for a button or a list. A layer is shown as a piece of itself. */
export function Icon({ look }: { look: Look }) {
  const c = look.color, line = "#1b223033"
  const drawn = {
    bread: <path d="M3 13c0-6 4-8 9-8s9 2 9 8v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" fill={c} />, long: <><rect x="1.5" y="6" width="21" height="7" rx="3.5" fill={c} /><rect x="1.5" y="12" width="21" height="7.5" rx="3.7" fill={c} stroke={line} /></>, thick: <rect x="2" y="7.5" width="20" height="9" rx="4.5" fill={c} />, links: <g fill={c}><rect x="1" y="8.5" width="10.5" height="7" rx="3.5" /><rect x="12.5" y="8.5" width="10.5" height="7" rx="3.5" /></g>, sheet: <path d="M2 9h20l-3 7-4-2-4 3-4-3-3 1z" fill={c} stroke={line} />, melt: <path d="M2 8h20v3l-4 1-3 5-3-5H9l-3 4-2-4H2z" fill={c} stroke={line} strokeLinejoin="round" />,
    wavy: <path d="M2 9q0-2 2-2h16q2 0 2 2v3q-2.5 5-5 1-2.5 5-5 0-2.5 5-5 0-2.5 4-5-1z" fill={c} stroke={line} />, rounds: <><circle cx="12" cy="12" r="9" fill={c} stroke={line} /><circle cx="12" cy="12" r="5.5" fill="none" stroke="#fff" strokeWidth="1.8" opacity=".6" /></>,
    smooth: <><path d="M3 13c0-6 4-8 9-8s9 2 9 8v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" fill={c} /><path d="M6.5 10c1-2 3-2.5 5-2.5" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" fill="none" opacity=".6" /></>, sliced: <path d="M4 9a3.5 3.5 0 0 1 3-6h10a3.5 3.5 0 0 1 3 6v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z" fill={c} stroke={line} />,
    french: <><rect x="1.5" y="7" width="21" height="10" rx="5" fill={c} /><path d="M7 14l3-4M11.5 14l3-4M16 14l3-4" stroke="#fff" strokeWidth="1.4" strokeLinecap="round" opacity=".6" /></>,
    strips: <path d="M2 9q3.3-5 6.6 0t6.6 0T22 9M2 16q3.3-5 6.6 0t6.6 0 6.8 0" fill="none" stroke={c} strokeWidth="3.4" strokeLinecap="round" />, egg: <><path d="M12 3c6 0 9 4 9 9 0 6-4 9-10 9S3 17 3 12s3-9 9-9z" fill={c} stroke={line} /><circle cx="12" cy="12" r="4" fill="#ffb400" /></>,
    crumbs: <path d="M3 18 9 6m-2 13L18 8M5 10l14 8M11 5l4 14m-3-9 9-2" stroke={c} strokeWidth="2.4" strokeLinecap="round" />, drop: <path d="M12 2.5c4 5 6.5 8 6.5 12a6.5 6.5 0 0 1-13 0c0-4 2.5-7 6.5-12z" fill={c} stroke={line} />,
    grains: <g fill={c} stroke={line}>{[[7, 7], [15, 5.5], [11, 12.5], [18, 13], [6, 17], [14, 19]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="3.1" />)}</g>, ring: <g fill="none" stroke={c} strokeWidth="3.4"><circle cx="9" cy="9.5" r="5.4" /><circle cx="16" cy="16" r="4.4" /></g>,
    shreds: <path d="M4 7l6 3m2-5l5 4M3 14l7-1m4-1l7 2M5 20l6-3m4 4l4-5" stroke={c} strokeWidth="2.8" strokeLinecap="round" />, leaf: <path d="M4 20C3 9 9 4 20 4c0 11-5 17-16 16zm0 0L14 10" fill={c} stroke="#ffffffaa" strokeWidth="1.4" />, dot: <circle cx="12" cy="12" r="6.5" fill={c} />, none: null,
  }
  return <svg className="mark-icon" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">{drawn[look.as]}</svg>
}
