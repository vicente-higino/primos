import { useId, type ReactNode } from "react"
import { baked, deep, glow, Ground, isLight, mix, palette, random, toppingShape, type Palette } from "./art.tsx"
import { along, isBread, isMeat, topFor, type Piece } from "./drawing.ts"
import { Drops } from "./Motion.tsx"
import { isGreen, lyingKey, placesOn, sausages } from "./sausages.ts"

/*
 * A long bun from the side (owner decision, 2026-12-26: direction B proposed by Codex, with a loose pile of straw potatoes).
 * The salad stands behind the sausage, and the sauces run along it and over the edge of the bread. Everything lies around
 * the middle, from -130 to 130.
 */
type Spot = readonly [x: number, y: number, turn: number, size?: number]
/** One list for each place in the salad. They fill the row together, and each still looks well alone. */
const salad: readonly (readonly Spot[])[] = [
  [[-94, -3, -14], [-44, -5, -22], [-15, 7, 30], [15, -5, -20], [57, 5, 12], [89, -5, -30]],
  [[-89, 9, 0], [-62, -7, 0], [-19, -6, 0], [15, 8, 0], [58, -7, 0], [92, 9, 0]],
  [[-75, 3, -15], [-28, 3, 25], [25, -2, 20], [75, 4, -25]],
  [[-55, 5, -23], [43, 3, 26]],
  [[0, 2, -22], [108, 3, 20, .81], [-108, 4, 20, .81]],
  [[-82, -14, 10], [-34, -15, -20], [34, -15, 15], [82, -14, -10]],
  [[-102, -11, 0], [-8, -16, 25], [66, -13, -15]],
]
/** How long the sausages are together. The bread is 262, so both ends stick out of it (owner request, 2026-12-29). */
const reach = 286
const cheese: readonly Spot[] = [[-84, -43, 20], [-34, -47, -23], [18, -47, 15], [70, -45, -8]], rashers: readonly Spot[] = [[-98, -24, -23], [-48, -29, 17], [0, -26, -15], [50, -28, 15], [96, -25, -19]]
const run = (from: number, y: number, to: number) => { const steps = Math.round((to - from) / 28), step = (to - from) / steps; return `M${from} ${y}` + Array.from({ length: steps }, () => `q${(step / 2).toFixed(1)}-9 ${step.toFixed(1)} 0`).join("") }
const ripple = (from: number, y: number, to: number) => { const steps = 8, step = (to - from) / steps; return `M${from} ${y}` + Array.from({ length: steps }, (_, i) => `q${(step / 2).toFixed(1)} ${i % 2 ? 9 : -9} ${step.toFixed(1)} 0`).join("") }
/** The first two run over the edge of the bread, the next over the sausage, and one more between them. */
const sauces = [ripple(-113, 9, 113), ripple(-111, 20, 113), ripple(-115, -11, 115), ripple(-112, -1, 112)]
const straws = (() => {
  const next = random(5), one = (x: number, y: number) => { const a = next() * Math.PI, dx = Math.cos(a) * 9.5, dy = Math.sin(a) * 6; return `M${(x - dx).toFixed(1)} ${(y - dy).toFixed(1)}L${(x + dx).toFixed(1)} ${(y + dy).toFixed(1)}` }
  // Highest in the middle, as it falls.
  return Array.from({ length: 104 }, (_, i) => { const x = -107 + i * 2.07 + next() * 3; return one(x, -24 - next() * (36 - (x / 107) ** 2 * 11)) })
})()
const many = (href: string, spots: readonly Spot[], y = 0) => spots.map(([x, dy, turn, size = 1]) => <use key={x} href={href} transform={`translate(${x} ${y + dy}) rotate(${turn})${size === 1 ? "" : ` scale(${size})`}`} />)

function saladShape(p: Piece, paints: Palette): ReactNode {
  const c = p.color, { paint } = paints
  if (p.as === "grains" && !isGreen(c)) return <><path d="M-6-4Q0-9 6-5Q9 0 4 6H-4Q-8 0-6-4" fill={paint([glow(c), c, mix(c, "#7a3a08", .25)])} stroke={mix(c, "#7a3a08", .5)} strokeWidth="1.2" /><path d="M-3-3L1-4" stroke={mix(c, "#ffffff", .8)} strokeWidth="2" /></>
  if (p.as === "grains" || p.as === "dot") return <><circle r="6.3" fill={paint([glow(c, .4), c, deep(c, .55)])} stroke={deep(c)} /><path d="M-2-2h.6" stroke={mix(c, "#ffffff", .75)} strokeWidth="2.8" /></>
  if (p.as === "rounds" && !isLight(c)) return <><path d="M-8-6L3-9L9-4L7 7L-5 9L-9 4Z" fill={deep(c, .4)} /><path d="M-8-6L4-8L6 3L-6 6Z" fill={c} /><path d="M-5-4L1-5" stroke={glow(c, .6)} strokeWidth="2.6" /></>
  if (p.as === "rounds") return <g fill="none"><path d="M-14-1C-13 12 12 12 14-3Q14-10 1-9" stroke={mix(c, "#6a2a5e", .6)} strokeWidth="6" /><path d="M-14-1C-13 12 12 12 14-3Q14-10 1-9" stroke={mix(c, "#fff6fc", .35)} strokeWidth="3.8" /><path d="M-10 3Q-5 8 3 6" stroke="#fff" strokeWidth="1.5" opacity=".85" /></g>
  if (p.as === "ring" && isGreen(c)) return <g fill="none"><path d={loop} stroke={deep(c, .55)} strokeWidth="6.6" /><path d={loop} stroke={c} strokeWidth="4.3" /><path d="M-10-4Q-9-8-6-7M2-7Q6-10 9-6" stroke={glow(c, .53)} strokeWidth="2" /></g>
  const top = topFor[p.as] ?? "grains"
  return <g transform="scale(.8)">{toppingShape(top, c, paints)}</g>
}
const loop = "M0-8C9-13 16-3 10 2Q10 13 0 8Q-10 12-10 3Q-17-9-6-9Z"
/** Everything of one topping, in its place. */
function lying(p: Piece, at: number, paints: Palette): ReactNode {
  const c = p.color, key = "dog" + p.as + c
  if (p.as === "drop") { const d = sauces[at % sauces.length], w = at % 4 === 0 ? 7 : 6; return <g fill="none"><path d={d} transform="translate(0 1.1)" stroke={deep(c, .5)} strokeWidth={w + 1.6} /><path d={d} stroke={c} strokeWidth={w} /><path d={d} transform="translate(0 -1.5)" stroke={mix(c, "#ffffff", .5)} strokeWidth="1.5" /></g> }
  if (p.as === "melt") return <g transform={`translate(0 ${at * 7}) scale(${1 - at * .08} 1)`}><path d="M-118-15Q-60-27 0-23T118-17Q122-6 112-6Q104 10 95-5T70-4Q58 15 46-4H10Q0 9-10-4H-44Q-55 17-67-4T-104-5Q-122-4-118-15Z" fill={paints.paint([glow(c, .35), c, deep(c, .2)])} stroke={deep(c, .4)} strokeWidth="1.2" /><path d="M-104-15Q-50-23 6-19" fill="none" stroke={glow(c, .7)} strokeWidth="2" /></g>
  if (p.as === "sheet") return <g transform={`translate(0 ${-at * 6})`}><path d="M-120-14Q-112-34-96-28T-64-30T-32-28T0-31T32-28T64-31T96-28Q114-34 120-14Z" fill={c} stroke={deep(c, .35)} strokeWidth="1.2" /><path d="M-108-22q14-7 28-1t28 0 28 0 28 0 28 0 28 0 28 0" fill="none" stroke={mix(c, "#fff0d2", .6)} strokeWidth="2" /></g>
  if (p.as === "wavy") return <g fill="none" transform={`translate(0 ${-at * 6})`}><path d={run(-116, -28, 116)} stroke={mix(c, "#0a6a45", .55)} strokeWidth="19" /><path d={run(-114, -31, 114)} stroke={mix(c, "#c8f04e", .5)} strokeWidth="7" /></g>
  if (p.as === "crumbs") return <g fill="none" transform={`translate(0 ${-at * 7})`}><path d={straws.join("")} transform="translate(0 1)" stroke={mix(c, "#a04c08", .65)} strokeWidth="5" /><path d={straws.join("")} stroke={c} strokeWidth="3.2" /><path d={straws.filter((_, i) => i % 2).join("")} transform="translate(0 -.7)" stroke={glow(c, .6)} strokeWidth="1.2" /></g>
  if (p.as === "shreds") { const d = "M-14-3l6 3M-10 5l7-7M-3 5l8-3M2-5l7 4M7 6l6-7M-6-7l4 3M12 3l4 2"; return many(paints.share(key, () => <g fill="none"><path d={d} stroke={mix(c, "#8a4a10", .55)} strokeWidth="4.5" /><path d={d} stroke={glow(c, .6)} strokeWidth="2.9" /></g>), cheese, -at * 7) }
  if (p.as === "strips") return many(paints.share(key, () => <><path d="M-17-7Q-11-11-3-6T15-8L18 5Q7 11-1 6T-16 6Z" fill={c} stroke={deep(c)} strokeWidth="2" /><path d="M-13-2Q-8-4-1 0T13-2" fill="none" stroke={mix(c, "#ffd0b0", .65)} strokeWidth="4" /></>), rashers, -at * 9)
  return many(paints.share(key, () => saladShape(p, paints)), salad[at % salad.length], -26)
}
function sausage(x: number, w: number, c: string, grilled: boolean, { paint }: Palette) {
  const d = `M-1 0Q0-18 19-19Q${w / 2}-22 ${w - 17}-19q18 2 18 19t-19 19H19Q0 19-1 0Z`, fill = paint(grilled ? [mix(c, "#ffb08a", .22), mix(c, "#481115", .28), mix(c, "#481115", .58), mix(c, "#2a0a0c", .85)] : [mix(c, "#ffd9bd", .5), c, mix(c, "#481115", .12), mix(c, "#481115", .6)])
  const marks = Array.from({ length: Math.floor((w - 20) / 22) }, (_, i) => 19 + i * 22)
  return <g key={x} transform={`translate(${x} 2)`}><path d={d} fill={fill} stroke={mix(c, "#481115", .6)} strokeWidth="2.5" />
    {grilled ? <g fill="none"><path d={marks.map(m => `M${m + 4}-13L${m - 5} 5`).join("")} stroke={mix(c, "#1c0608", .85)} strokeWidth="5" /><path d={marks.map(m => `M${m + 8}-12L${m - 1} 4`).join("")} stroke={mix(c, "#ffb08a", .25)} strokeWidth="1.8" /></g>
      : <g fill="none"><path d={`M11-7Q14-13 28-13L${w - 45}-14M${w - 37}-14h11`} stroke={mix(c, "#ffe6d2", .6)} strokeWidth="3.4" /><path d={`M6 1l4 2M${w - 8}-3l-4 3 4 3`} stroke={mix(c, "#481115", .4)} strokeWidth="2.5" /></g>}</g>
}
/** A long bun, 20 cm as the restaurant's. `home`: the product as it comes, which keeps every topping in its place. */
export function HotDog({ pieces, home = pieces, color, room = 112, ordered }: { pieces: readonly Piece[]; home?: readonly Piece[]; color: string; room?: number; /** Keep the pieces in the order they come. */ ordered?: boolean }) {
  const paints = palette(useId()), bread = pieces.find(p => isBread(p.as))?.color ?? color, rows = sausages(pieces), crust = paints.paint(baked(bread)), crumb = paints.paint([mix(bread, "#7a2408", .45), glow(bread, .7), bread])
  const lies = (p: Piece) => !isBread(p.as) && !isMeat(p.as) && p.as !== "none", over = pieces.filter(lies).filter((p, i, all) => all.findIndex(x => lyingKey(x) === lyingKey(p)) === i).slice(0, 14), places = placesOn(home.filter(lies), over)
  const extra = Math.max(0, rows.length - 1) * 17, box = Math.max(Math.min(room * 2, 170), 152 + extra), short = new Set(pieces.filter(p => p.as === "links").map(p => p.color))
  const links = rows.toReversed().map((row, i) => <g key={i} transform={`translate(0 ${i * 17 - extra})`}>{row.map(s => sausage((s.x - 4) / 152 * reach - reach / 2 + 1, s.width / 152 * reach - 2, s.color, !short.has(s.color), paints))}</g>)
  // The sauces on the edge of the bread come after it, whatever the order.
  const onEdge = (p: Piece) => p.as === "drop" && places.get(lyingKey(p))! % sauces.length < 2, sorted = ordered ? over : over.toSorted((a, b) => along.indexOf(a.as) - along.indexOf(b.as))
  const draw = (p: Piece) => <Drops key={lyingKey(p)}><g transform={extra && !onEdge(p) ? `translate(0 ${-extra})` : undefined}>{lying(p, places.get(lyingKey(p)) ?? 0, paints)}</g></Drops>, inside = sorted.filter(p => !onEdge(p)).map(draw), edge = sorted.filter(onEdge).map(draw)
  return <svg className="drawing" viewBox={`0 0 300 ${box}`} preserveAspectRatio="xMidYMax meet" aria-hidden="true" strokeLinecap="round" strokeLinejoin="round">
    <Ground x={150} y={box - 11} w={114} /><g transform={`translate(150 ${box - 72}) rotate(-4)`}>
      <path d={`M-131 11Q-136 ${-47 - extra}-92 ${-49 - extra}Q-24 ${-54 - extra} 92 ${-49 - extra}Q136 ${-47 - extra} 131 10Z`} fill={crust} /><path d={`M-117 ${-22 - extra}Q-105 ${-36 - extra}-79 ${-36 - extra}H-20`} fill="none" stroke={glow(bread, .78)} strokeWidth="4" /><path d={`M-122 5Q-114 ${-28 - extra}-80 ${-28 - extra}H84Q118 ${-26 - extra} 123 5L110 24H-110Z`} fill={crumb} />
      {links}{inside}
      <path d="M-131 10Q-107 18-72 16H73Q111 17 131 9C138 34 122 50 91 51Q-4 55-93 51Q-136 49-131 10" fill={crust} /><path d="M-117 30Q-97 39-49 36H31M43 36H62" fill="none" stroke={glow(bread, .8)} strokeWidth="3" /><path className="fine" d="M-90 45h3M-34 46h1M26 45h2M72 45h4" stroke={mix(bread, "#7a2408", .5)} strokeWidth="2.6" />
      {edge}
    </g>{paints.defs()}</svg>
}
