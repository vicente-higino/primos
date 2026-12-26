import { useId, type ReactNode } from "react"
import { baked, cream, deep, glow, Ground, isLight, mix, palette, toppingShape, type Palette } from "./art.tsx"
import { along, isBread, isMeat, topFor, type Look, type Piece } from "./drawing.ts"
import { Drops } from "./Motion.tsx"
import { sausages } from "./sausages.ts"

const wave = (from: number, to: number, step: number, tall: number) => `M${from} 0` + Array.from({ length: Math.round((to - from) / step) }, (_, i) => `q${step / 2} ${i % 2 ? tall : -tall} ${step} 0`).join("")
const long = wave(-115, 115, 21, 15), short = wave(-114, 114, 28, 12)
/** What lies along it, over the sausage. Each kind keeps places of its own, so leaving one out moves nothing else. */
function lying(look: Look, at: number, paints: Palette): ReactNode {
  const c = look.color, up = -(at % 3) * 5
  if (look.as === "drop") return <g fill="none" transform={`translate(${at % 2 * 9} ${4 - at % 3 * 6})`}><path d={long} stroke={deep(c, .35)} strokeWidth="6.5" opacity=".5" /><path d={long} stroke={c} strokeWidth="5" /></g>
  if (look.as === "melt" || look.as === "wavy") return <g fill="none" transform={`translate(0 ${look.as === "melt" ? -3 : -13})`}><path d={short} stroke={look.as === "wavy" ? mix(c, "#0a6a45", .55) : deep(c, .3)} strokeWidth="15" /><path d={short} stroke={look.as === "wavy" ? mix(c, "#c8f04e", .45) : c} strokeWidth={look.as === "wavy" ? 7 : 11} /></g>
  if (look.as === "crumbs") { const d = Array.from({ length: 34 }, (_, i) => `M${-114 + i * 6.9} ${-14 + i * 7 % 9}l${i % 2 ? 11 : -8} ${i % 3 ? -9 : -14}`); return <g fill="none"><path d={d.join("")} stroke={mix(c, "#a8520c", .6)} strokeWidth="4.6" /><path d={d.join("")} stroke={c} strokeWidth="3" /></g> }
  const top = look.as === "rounds" && isLight(c) ? "arcs" : look.as === "ring" && !isLight(c) ? "rings" : topFor[look.as] ?? "grains", many = top === "grains" || top === "grated" || top === "powder", href = paints.share("over" + top + c, () => toppingShape(top, c, paints))
  return <>{Array.from({ length: many ? 15 : 8 }, (_, i) => <use key={i} href={href} transform={`translate(${-118 + (at * 17 + i * (many ? 17 : 32)) % 240} ${up - 6 + i * 5 % 9}) rotate(${i * 67 % 90 - 45}) scale(${many ? 1 : .62})`} />)}</>
}
/** A long bun open at the top, 20 cm as the restaurant's. The sausages reach the ends of it. */
export function HotDog({ pieces, color, room = 112, ordered }: { pieces: readonly Piece[]; color: string; room?: number; /** Keep the pieces in the order they come. */ ordered?: boolean }) {
  const paints = palette(useId()), bread = pieces.find(p => isBread(p.as))?.color ?? color, rows = sausages(pieces), crust = paints.paint(baked(bread)), inside = paints.paint([mix(bread, "#a8430f", .45), mix(bread, "#7a2408", .75)])
  const over = pieces.filter(p => !isBread(p.as) && !isMeat(p.as) && p.as !== "none").filter((p, i, all) => all.findIndex(x => x.as === p.as && x.color === p.color) === i).slice(0, 12), extra = Math.max(0, rows.length - 1) * 15
  const box = Math.max(Math.min(room * 2, 170), 150 + extra), middle = box - 76
  const links = rows.toReversed().map((row, i) => <g key={i} transform={`translate(0 ${-extra + i * 15})`}>{row.map(s => { const x = (s.x - 80) * 1.75 + (s.x > 60 ? 2 : 0), w = s.width * 1.75 - 2, grilled = !isShort(pieces, s.color); return <g key={s.x}><rect x={x} y="-25" width={w} height="42" rx="19" fill={paints.paint(grilled ? [s.color, mix(s.color, "#5a1c0c", .5), mix(s.color, "#3a0e0a", .75)] : [mix(s.color, "#ffa27a", .55), s.color, mix(s.color, "#7a0c12", .6)])} />{grilled ? <path d={Array.from({ length: Math.floor((w - 24) / 24) }, (_, k) => `M${x + 24 + k * 24}-19l-8 17`).join("")} fill="none" stroke={deep(s.color, .65)} strokeWidth="4.5" /> : <path d={`M${x + 18}-15H${x + w - 24}`} fill="none" stroke={mix(s.color, "#ffc09a", .65)} strokeWidth="3.5" />}</g> })}</g>)
  const things = (ordered ? over : over.toSorted((a, b) => along.indexOf(a.as) - along.indexOf(b.as))).map((p, i) => <Drops key={p.as + p.color}><g transform={`translate(0 ${-extra})`}>{lying(p, i, paints)}</g></Drops>)
  return <svg className="drawing" viewBox={`0 0 300 ${box}`} preserveAspectRatio="xMidYMax meet" aria-hidden="true" strokeLinecap="round" strokeLinejoin="round">
    <Ground x={150} y={box - 10} w={118} /><g transform={`translate(150 ${middle}) rotate(-5)`}>
      <rect x="-132" y={-46 - extra} width="264" height={92 + extra} rx="38" fill={crust} /><path d={`M-112 ${-22 - extra}Q-106 ${-36 - extra}-84 ${-36 - extra}H56`} fill="none" stroke={glow(bread, .8)} strokeWidth="4" /><rect x="-126" y={-24 - extra} width="252" height={60 + extra} rx="28" fill={inside} />
      {links}{things}
      <path d="M-128 10Q-112 19-80 17H80Q112 19 128 10Q144 48 98 52H-98Q-144 48-128 10" fill={crust} /><path d="M-116 25Q-92 32-66 28H78" fill="none" stroke={cream} strokeWidth="3" opacity=".8" />
    </g>{paints.defs()}</svg>
}
/** Short sausages are smooth and the long one comes from the grill. */
const isShort = (pieces: readonly Piece[], color: string) => pieces.some(p => p.as === "links" && p.color === color)
