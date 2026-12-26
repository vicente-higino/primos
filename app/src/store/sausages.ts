import { isMeat, type Piece } from "./drawing.ts"

/** What lies end to end in one row of the bread. A half fills its own half, and never the whole bread. */
export function sausages(pieces: readonly Piece[]): { color: string; x: number; width: number }[][] {
  const meats = pieces.filter(p => isMeat(p.as)), halves = meats.filter(p => p.short), whole = meats.filter(p => !p.short)
  // One short sausage beside half a long one is also half and half, however the recipe counts it.
  const other = halves.length === 1 && halves[0].as === "thick" ? whole.findIndex(p => p.as === "links") : -1
  if (other >= 0) halves.unshift(...whole.splice(other, 1))
  const row = (colors: string[], parts: number) => colors.map((color, i) => ({ color, x: 4 + 152 / parts * i, width: 152 / parts - (parts > 1 ? 2.5 : 0) }))
  return [...(halves.length ? [row(halves.map(p => p.color), Math.max(2, halves.length))] : []), ...whole.map(p => p.as === "links" ? row([p.color, p.color], 2) : row([p.color], 1))].slice(0, 3)
}

const channels = (c: string) => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16))
export const isGreen = (c: string) => { const [r, g, b] = channels(c); return g > r && g > b }
const isPale = (c: string) => { const [r, g, b] = channels(c); return r * .3 + g * .59 + b * .11 > 170 && b > 110 }
const isRed = (c: string) => { const [r, g] = channels(c); return r > g * 2 }
/** Toppings of one lane share it: `wants` is the place that suits this one best. */
function lane({ as, color }: Piece): { lane: string; wants: number } {
  if (as === "drop") return { lane: "sauce", wants: isPale(color) ? 2 : isRed(color) ? 0 : 1 }
  if (as === "grains" || as === "dot") return { lane: "salad", wants: isGreen(color) ? 1 : 0 }
  if (as === "rounds") return { lane: "salad", wants: isPale(color) ? 3 : 2 }
  if (as === "ring" || as === "leaf" || as === "egg") return { lane: "salad", wants: as === "ring" ? 4 : as === "leaf" ? 3 : 2 }
  return { lane: as, wants: 0 }
}
export const lyingKey = (p: Piece) => p.as + p.color
/**
 * The place of everything that lies on a hot dog. It is worked out from the product as it comes (`home`), so leaving one
 * topping out moves nothing else, and what the customer adds takes what is free.
 */
export function placesOn(home: readonly Piece[], pieces: readonly Piece[]): Map<string, number> {
  const places = new Map<string, number>(), taken = new Map<string, Set<number>>()
  for (const group of [home, pieces]) {
    const waiting = group.filter((p, i) => !places.has(lyingKey(p)) && group.findIndex(x => lyingKey(x) === lyingKey(p)) === i).map(p => ({ key: lyingKey(p), ...lane(p) }))
    const take = (key: string, name: string, at: number) => { taken.set(name, (taken.get(name) ?? new Set()).add(at)); places.set(key, at) }
    for (const w of waiting) if (!taken.get(w.lane)?.has(w.wants)) take(w.key, w.lane, w.wants)
    for (const w of waiting) if (!places.has(w.key)) { let at = 0; while (taken.get(w.lane)?.has(at)) at++; take(w.key, w.lane, at) }
  }
  return places
}
