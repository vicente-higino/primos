import type { Look } from "./drawing.ts"
import { Drops } from "./Motion.tsx"
import { halfPlan, melted, radius, type Bit, type Topped } from "./toppings.ts"

// `fine` is left out of the smallest pictures by the page's style.
const light = (color: string) => { const [r, g, b] = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16)); return r * .3 + g * .59 + b * .11 > 170 }
function Topping({ bit: { top, color: c, x, y, turn } }: { bit: Bit }) {
  const speck = light(c) ? "#7a4a1f" : "#fff", shape = () => {
    if (top === "slices") return <><circle r="8.4" fill={c} /><circle r="7" fill="#fff" opacity=".14" /><g className="fine" fill={speck} opacity=".5"><circle cx="-3" cy="-2" r="1.1" /><circle cx="2.6" cy="-3" r=".9" /><circle cx="1" cy="3" r="1.2" /><circle cx="-3.4" cy="3" r=".7" /></g></>
    if (top === "tomato") return <><circle r="8.6" fill={c} /><circle r="6.9" fill="#fff" opacity=".22" /><path d="M0-1.5c3-1 4-4 2.5-5.3h-5C-4-5.5-3-2.5 0-1.5zM1.3.7c.6 3.1 2.7 4.9 4.5 3.9l2-3.5C7.1-.7 3.7-1.1 1.3.7zM-1.3.7c-.6 3.1-2.7 4.9-4.5 3.9l-2-3.5C-7.1-.7-3.7-1.1-1.3.7z" fill={c} /><g className="fine" fill="#ffe3a6"><circle cy="-4.5" r=".8" /><circle cx="4.6" cy="2.3" r=".8" /><circle cx="-4.6" cy="2.3" r=".8" /></g></>
    if (top === "squares") return <><rect x="-7" y="-5.5" width="14" height="11" rx="2" fill={c} /><path className="fine" d="M-4-2.2h7" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" opacity=".5" /></>
    if (top === "egg") return <><path d="M0-8c5-1 9 3 8 8s-5 8-9 7-8-3-7-8 4-6 8-7z" fill={c} /><circle r="3.8" fill="#ffb400" /><circle className="fine" cx="-1.2" cy="-1.3" r="1" fill="#ffe08a" /></>
    if (top === "dollops") return <><path d="M-8 .5c0-5.5 5.5-7 9-4.7s7.5 2.3 6.5 6.5-6.5 4.6-9 3.5-6.5 0-6.5-5.3z" fill={c} /><path className="fine" d="M-4.5-1c1-2 3-2.5 4.5-2" fill="none" stroke="#fff" strokeWidth="1.3" strokeLinecap="round" opacity=".6" /></>
    if (top === "strips") return <><path d="M-8 1.5q2.7-4 5.4 0t5.4 0 5.4 0" fill="none" stroke={c} strokeWidth="4.2" strokeLinecap="round" /><path className="fine" d="M-8 1.5q2.7-4 5.4 0t5.4 0 5.4 0" fill="none" stroke="#fff" strokeWidth="1" strokeLinecap="round" opacity=".45" /></>
    if (top === "arcs") return <g fill="none" strokeLinecap="round"><path d="M-6 3a6.2 6.2 0 0 1 12 0" stroke="#5a2e66" strokeWidth="3.4" opacity=".45" /><path d="M-6 3a6.2 6.2 0 0 1 12 0" stroke={c} strokeWidth="2.2" /><path className="fine" d="M-2.7 3.4a3 3 0 0 1 5.4 0" stroke={c} strokeWidth="1.5" /></g>
    if (top === "rings") return <path d="M0-5.5c4-2 7 2 5 5 1 4-3 7-5 4.5-3 2-7-1-5-4.5-2-4 1-7 5-5z" fill="none" stroke={c} strokeWidth="2.3" />
    if (top === "olives") return <><circle r="3.2" fill="none" stroke={c} strokeWidth="2.8" /><path className="fine" d="M-2.7-2.7a3.9 3.9 0 0 1 2.7-1.1" stroke="#fff" strokeWidth=".8" fill="none" opacity=".55" /></>
    if (top === "leaves") return <><path d="M-8 0C-5-6 4-6 8 0 4 6-5 6-8 0z" fill={c} /><path className="fine" d="M-7 0H6M-2 0l2-3M-2 0l2 3M2 0l1.5-2" stroke="#fff" strokeWidth=".8" fill="none" opacity=".5" /></>
    if (top === "grains") return <><circle r="2.1" fill={c} stroke="#3b2508" strokeOpacity=".25" strokeWidth=".5" /><circle className="fine" cx="-.6" cy="-.6" r=".6" fill="#fff" opacity=".6" /></>
    if (top === "shreds") return <><path d="M-5 1.5C-2-2 2 2.5 5-1.5" stroke="#5a3410" strokeWidth="4" strokeLinecap="round" fill="none" opacity=".35" /><path d="M-5 1.5C-2-2 2 2.5 5-1.5" stroke={c} strokeWidth="3" strokeLinecap="round" fill="none" /></>
    if (top === "grated") return <g strokeLinecap="round"><path d="M-2.4 0h4.8" stroke="#6b3f00" strokeWidth="2.3" opacity=".3" /><path d="M-2.4 0h4.8" stroke={c} strokeWidth="1.5" /></g>
    return <path d="M-1.1 0h2.2" stroke={c} strokeWidth="1.2" strokeLinecap="round" />
  }
  return <g className={top === "powder" ? "fine" : undefined} transform={`translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${turn})`}><Drops>{shape()}</Drops></g>
}
const disc = (r: number, side: 1 | -1) => `M0 ${-r}A${r} ${r} 0 0 ${side > 0 ? 1 : 0} 0 ${r}z`
const blisters = [[12, 2], [57, 3], [104, 2.4], [148, 3.4], [197, 2], [236, 3], [283, 2.4], [326, 3.2]]

/** A pizza by its halves; one still to be chosen is grey. `scale` keeps the sizes of the menu against each other. */
export function Pizza({ halves, color, scale }: { halves: readonly (readonly Look[] | undefined)[]; color: string; scale: number }) {
  const sides = ([-1, 1] as const).map((side, i) => { const looks = halves[i]; return { side, plan: looks && halfPlan(looks.filter((l): l is Topped => !!l.top && l.as !== "none"), side) } }), divided = halves[0] !== halves[1]
  return <svg className="drawing" viewBox="0 0 120 120" preserveAspectRatio="xMidYMax meet" aria-hidden="true"><g transform={`translate(60 ${114 - 54 * scale}) scale(${scale})`}>
    <circle r={radius.dough} fill={color} /><circle r={radius.dough - 1} fill="none" stroke="#5a2c00" strokeWidth="2" opacity=".2" /><g className="fine" fill="#5a2c00" opacity=".2">{blisters.map(([a, r]) => <ellipse key={a} cx="0" cy="-52.8" rx={r} ry="1.4" transform={`rotate(${a})`} />)}</g>
    {sides.map(({ side, plan }) => plan ? <g key={side}><path d={disc(radius.sauce, side)} fill={plan.sauce ?? "#fff"} opacity={plan.sauce ? 1 : .25} /><path d={melted(side)} fill={plan.cover} /><g className="fine" fill="#a85a00" opacity=".12">{[[11, 12, 4], [24, -8, 5], [15, -31, 4.5], [31, 16, 3.5], [12, 36, 4]].map(([x, y, r]) => <circle key={y} cx={x * side} cy={y * side} r={r} />)}</g></g>
      : <path key={side} d={disc(radius.sauce, side)} fill="#e9edf1" />)}
    {/* The two halves mirror each other, so a pizza of one flavour is turned a little to look less arranged. */}
    <g transform={divided ? undefined : "rotate(24)"}>{sides.map(({ side, plan }) => plan && <g key={side}>{plan.streams.map(s => <g key={s.wide + s.color} fill="none" strokeLinecap="round" strokeLinejoin="round"><path d={s.path} stroke="#6b3f00" strokeWidth={s.wide ? 6 : 3} opacity=".16" /><path d={s.path} stroke={s.color} strokeWidth={s.wide ? 4.6 : 2} /></g>)}{plan.bits.map((bit, i) => <Topping key={bit.top + bit.color + plan.bits.slice(0, i).filter(b => b.top === bit.top && b.color === bit.color).length} bit={bit} />)}</g>)}</g>
    {sides.some(s => s.plan) && <g className="fine" stroke="#6b3f00" strokeWidth="1" opacity=".3">{[0, 45, 90, 135].map(a => <path key={a} d="M0-54V54" transform={`rotate(${a})`} />)}</g>}
    {divided && <path d="M0-49V49" stroke="#fff" strokeWidth="1.8" />}
  </g></svg>
}
