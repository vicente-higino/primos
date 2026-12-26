import { useId } from "react"
import type { Look } from "./drawing.ts"
import { baked, glow, Ground, mix, palette, random, rough, specks, toppingShape, type Palette } from "./art.tsx"
import { Drops } from "./Motion.tsx"
import { halfPlan, melted, radius, unit, type Bit, type HalfPlan, type Topped } from "./toppings.ts"

const crust = rough(106, 2, 81), next = random(5)
const around = (count: number, r: number, by: number) => Array.from({ length: count }, (_, i): [number, number] => { const a = (i + next() * .6) * Math.PI * 2 / count, d = r + (next() - .5) * by; return [Math.cos(a) * d, Math.sin(a) * d] })
const inside = (count: number, r: number) => Array.from({ length: count }, (_, i): [number, number] => { const a = i * 2.4 + .23, d = Math.sqrt((i + .5) / count) * r; return [Math.cos(a) * d, Math.sin(a) * d] })
// Written once: the same dough and the same cheese for every pizza.
const burnt = specks(around(20, 98, 6)), burntSmall = specks(around(46, 100, 8)), flour = specks(around(13, 98, 7)), pale = specks(inside(46, 78)), toasted = specks(inside(21, 74).map(([x, y]) => [y, x]))

const Topping = ({ bit: { top, color, x, y, turn }, paints }: { bit: Bit; paints: Palette }) => <g transform={`translate(${(x * unit).toFixed(1)} ${(y * unit).toFixed(1)}) rotate(${Math.round(turn)})`}><Drops><use href={paints.share(top + color, () => toppingShape(top, color, paints))} /></Drops></g>
const disc = (r: number, side: 1 | -1) => `M0 ${-r}A${r} ${r} 0 0 ${side > 0 ? 1 : 0} 0 ${r}z`

/** A pizza by its halves; one still to be chosen is grey. `scale` keeps the sizes of the menu against each other. */
export function Pizza({ halves, color, scale }: { halves: readonly (readonly Look[] | undefined)[]; color: string; scale: number }) {
  const paints = palette(useId()), dough = paints.paint(baked(color)), under = paints.paint([color, mix(color, "#7a1c08", .6), mix(color, "#5a1208", .8)])
  const sides = ([-1, 1] as const).map((side, i) => { const looks = halves[i]; return { side, plan: looks && halfPlan(looks.filter((l): l is Topped => !!l.top && l.as !== "none"), side) } }), divided = halves[0] !== halves[1]
  // Drawn before the shapes they share, which are only known after them.
  const toppings = sides.map(({ side, plan }) => plan && <g key={side}>{plan.streams.map(s => <g key={s.color} fill="none"><path d={s.path} stroke={mix(s.color, "#5a2408", .55)} strokeWidth="6.4" opacity=".45" /><path d={s.path} stroke={s.color} strokeWidth="4.8" /></g>)}
    {plan.bits.map((bit, i) => <Topping key={bit.top + bit.color + plan.bits.slice(0, i).filter(b => b.top === bit.top && b.color === bit.color).length} bit={bit} paints={paints} />)}</g>)
  for (const { plan } of sides) for (const { top, color: c } of plan?.bits ?? []) paints.share(top + c, () => toppingShape(top, c, paints))
  const melt = (plan: HalfPlan, key: string, sauce: string, cheese: string) => <g key={key}><path d={sauce} fill={plan.sauce ?? mix(color, "#8a3a10", .55)} /><path d={cheese} fill={paints.paint([glow(plan.cover, .5), plan.cover, mix(plan.cover, "#ff8a10", .5)])} stroke={mix(plan.cover, "#ff7a1a", .5)} strokeWidth="1.4" /></g>
  return <svg className="drawing" viewBox="0 0 240 236" preserveAspectRatio="xMidYMax meet" aria-hidden="true" strokeLinecap="round" strokeLinejoin="round"><g transform={`translate(120 ${230 - 118 * scale}) scale(${scale})`}>
    <Ground x={0} y={106} w={66} /><path d={crust} fill={under} transform="translate(0 5)" /><path d={crust} fill={dough} stroke={mix(color, "#8a2f0a", .6)} strokeWidth="1" />
    <g className="fine" fill="none"><path d={burnt} stroke={mix(color, "#7a2008", .75)} strokeWidth="6" opacity=".75" /><path d={burntSmall} stroke={mix(color, "#5a1808", .75)} strokeWidth="2.2" opacity=".8" /><path d={flour} stroke={glow(color, .75)} strokeWidth="4.5" opacity=".8" /></g>
    {/* One flavour all over has one cheese, without a seam in the middle. */}
    {!divided && sides[0].plan ? melt(sides[0].plan, "both", disc(radius.sauce * unit, -1) + disc(radius.sauce * unit, 1), melted(-1) + melted(1)) : sides.map(({ side, plan }) => plan ? melt(plan, String(side), disc(radius.sauce * unit, side), melted(side)) : <path key={side} d={disc(radius.sauce * unit, side)} fill="#e9edf1" />)}
    {sides.every(s => s.plan) && <g className="fine" fill="none"><path d={toasted} stroke="#d9650f" strokeWidth="7" opacity=".32" /><path d={pale} stroke="#fff6c0" strokeWidth="6" opacity=".55" /></g>}
    {/* The two halves mirror each other, so a pizza of one flavour is turned a little to look less arranged. */}
    <g transform={divided ? undefined : "rotate(24)"}>{toppings}</g>
    {divided && <path d="M0-91V91" stroke={cut} strokeWidth="3" />}
  </g>{paints.defs()}</svg>
}
const cut = "#fffaf0"
