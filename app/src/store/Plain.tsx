import type { ReactNode } from "react"
import { unknown, type Drawing, type Piece } from "./drawing.ts"
import { Drops } from "./Motion.tsx"

const label = (d: string) => <path d={d} fill="#fff" />
const packet = (c: string) => <path d="M28 56q32 12 64 0l-8 58H36z" fill={c} />
/** What is poured or thrown over a portion, in the colours of what was chosen. */
function Loaded({ over }: { over: readonly Piece[] }) {
  const poured = over.filter(p => ["melt", "sheet", "drop", "wavy"].includes(p.as)).slice(0, 3), bits = over.filter(p => !["melt", "sheet", "drop", "wavy", "none", "bread"].includes(p.as) && p.color !== unknown).slice(0, 3)
  return <>{poured.map((p, i) => <Drops key={p.color + p.as}><path d={["M34 34q8-9 17-5t18-2 17 6v12a3 3 0 0 1-6 0v-5q-4-3-7 1v13a3 3 0 0 1-6 0V44q-5-4-10 0v6a3 3 0 0 1-6 0v-7q-4-3-7 1v5a3 3 0 0 1-6 0z", "M40 26q9-7 18-2t20 2v13a3 3 0 0 1-6 0v-6q-5-3-9 1v9a3 3 0 0 1-6 0v-9q-5-4-9 0v6a3 3 0 0 1-6 0z", "M46 40q14-6 28 0v8a3 3 0 0 1-6 0q-8-5-16 0a3 3 0 0 1-6 0z"][i]} fill={p.color} /></Drops>)}
    {bits.map((p, k) => <Drops key={p.color + p.as}><g fill={p.color}>{[[40, 30], [54, 24], [66, 34], [78, 28], [48, 42], [72, 46], [60, 48]].map(([x, y], i) => <rect key={x} x={x + k * 3 - 3} y={y + k * 4 - 2} width="7" height="4" rx="1.3" transform={`rotate(${i * 47 + k * 30} ${x + k * 3} ${y + k * 4})`} />)}</g></Drops>)}</>
}
const plain: Record<string, (c: string, over: readonly Piece[]) => ReactNode> = {
  box: (c, over) => <><g fill="#ffc629" stroke="#b87a00" strokeOpacity=".35" strokeWidth=".8">{[34, 42, 50, 58, 66, 74].map((x, i) => <rect key={x} x={x} y={22 + (i * 7) % 16} width="7" height="50" rx="2" transform={`rotate(${(i * 5) % 11 - 5} ${x} 70)`} />)}</g><Loaded over={over} />{packet(c)}</>,
  nuggets: c => <><g fill="#dc962f" stroke="#8a5410" strokeOpacity=".4" strokeWidth="1">{[[42, 46, -14], [62, 40, 8], [80, 48, 20], [52, 34, 12], [70, 28, -10]].map(([x, y, a]) => <path key={x} transform={`translate(${x} ${y}) rotate(${a})`} d="M-10-3c2-7 9-8 14-6s8 7 6 12-7 6-12 5-10-4-8-11z" />)}</g><g className="fine" fill="#fff" opacity=".4">{[[40, 42], [60, 36], [78, 45], [50, 30], [69, 25]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="1.5" />)}</g>{packet(c)}</>,
  onions: c => <><g fill="none"><g stroke="#8a5410" strokeWidth="8.5" opacity=".35">{[[44, 44], [74, 42], [59, 30]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="11" />)}</g><g stroke="#e0a03a" strokeWidth="7">{[[44, 44], [74, 42], [59, 30]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="11" />)}</g></g>{packet(c)}</>,
  can: c => <><path d="M43 20h34l6 9H37z" fill="#aeb9c4" /><rect x="36" y="28" width="48" height="86" rx="7" fill={c} />{label("M36 58c18 12 30-10 48 2v18c-18-12-30 10-48-2z")}<path className="fine" d="M43 36v14M43 92v12" stroke="#fff" strokeWidth="3" strokeLinecap="round" opacity=".35" /></>,
  bottle: c => <><rect x="50" y="8" width="20" height="11" rx="2" fill="#aeb9c4" /><path d="M52 19h16v14l13 18v57a6 6 0 0 1-6 6H45a6 6 0 0 1-6-6V51l13-18z" fill={c} />{label("M39 64h42v24H39z")}<path className="fine" d="M46 54l8-11M46 95v11" stroke="#fff" strokeWidth="3" strokeLinecap="round" opacity=".35" /></>,
  cup: c => <><path d="M34 30h52l-7 84H41z" fill={c} /><path d="M31 23h58v9H31z" fill="#aeb9c4" />{label("M37 60h46l-2 24H39z")}</>,
  juice: c => <><path d="M66 42 76 8l13-4" fill="none" stroke="#d8343f" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" /><path d="M33 26h54l-7 88H40z" fill="#fff" opacity=".75" /><path d="M35.3 44h49.4L79 110.5H41z" fill={c} /><g className="fine" fill="#fff" opacity=".4"><rect x="44" y="50" width="13" height="13" rx="2.5" transform="rotate(-12 50 56)" /><rect x="62" y="58" width="13" height="13" rx="2.5" transform="rotate(14 68 64)" /></g><path d="M33 26h54l-7 88H40z" fill="none" stroke="#aeb9c4" strokeWidth="2.5" strokeLinejoin="round" /></>,
  coffee: c => <><path d="M46 40q-6-7 0-14t0-14M62 40q-6-7 0-14t0-14" fill="none" stroke="#aeb9c4" strokeWidth="3.5" strokeLinecap="round" /><path d="M82 62h8a11 11 0 0 1 0 22h-10" fill="none" stroke="#fff" strokeWidth="7" /><path d="M24 52h62v24a25 25 0 0 1-25 25H49a25 25 0 0 1-25-25z" fill="#fff" /><ellipse cx="55" cy="53" rx="31" ry="6" fill="#dfe5eb" /><ellipse cx="55" cy="53.5" rx="27" ry="4.3" fill={c} /><ellipse cx="55" cy="108" rx="44" ry="5" fill="#fff" stroke="#cdd6de" /></>,
  bowl: (c, over) => <><path d="M20 62C22 40 40 32 60 32s38 8 40 30z" fill={c} /><path className="fine" d="M34 52c4-8 12-12 21-13" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" opacity=".35" />{over.filter(p => p.as !== "none" && p.color !== unknown).slice(0, 5).map((p, k, all) => <Drops key={p.color + p.as}><g fill={p.color}>{[0, 1, 2].map(i => <circle key={i} cx={31 + (k + i * all.length) * 58 / (all.length * 3 - 1)} cy={[53, 43, 49, 40][(k + i * all.length) % 4]} r="4" stroke="#0003" strokeWidth=".6" />)}</g></Drops>)}<path d="M14 60h92c0 28-16 50-34 50H48c-18 0-34-22-34-50z" fill="#fff" stroke="#cdd6de" strokeWidth="1.5" /></>,
  sweet: c => <><path d="M36 74 14 60v36zM84 74l22-14v36z" fill={c} opacity=".65" /><rect x="33" y="54" width="54" height="42" rx="14" fill={c} /><path d="M50 54l-9 42M66 54l-9 42M82 56l-8 40" stroke="#fff" strokeWidth="5" /></>,
  plate: c => <><ellipse cx="60" cy="104" rx="50" ry="9" fill="#fff" stroke={c} strokeWidth="2" /><path d="M24 98a36 34 0 0 1 72 0z" fill={c} /><circle cx="60" cy="60" r="5" fill={c} /></>,
}
/** What has a figure of its own, standing on the ground whatever its size. */
export function Plain({ drawing, pieces }: { drawing: Drawing; pieces: readonly Piece[] }) {
  const draw = plain[drawing.shape ?? drawing.figure] ?? plain[drawing.figure] ?? plain.plate, s = drawing.scale
  return <svg className="drawing" viewBox="0 0 120 116" preserveAspectRatio="xMidYMax meet" aria-hidden="true"><g transform={s === 1 ? undefined : `translate(${60 - 60 * s} ${114 - 114 * s}) scale(${s})`}>{draw(drawing.color, pieces)}</g></svg>
}
