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
