import type { Piece, ShownLook } from "./drawing.ts"
import type { DrawnOption, StoreItem, StoreView } from "./model.ts"

/*
 * The same yellow slice is in nearly every product. On the way to the browser each look goes once, in a list, and the
 * products say its place there. Only the menu's own address does this; everything else works with the whole view.
 */
const key = ({ as, color, short, top }: ShownLook) => as + color + (short ? "½" : "") + (top ?? "")
type Folded = Omit<StoreView, "items"> & { looks: ShownLook[]; items: unknown[] }
type FoldedPiece = number | [number, string]

export function fold(view: StoreView): Folded {
  const looks: ShownLook[] = [], places = new Map<string, number>()
  const place = (look: ShownLook) => { const k = key(look), known = places.get(k); if (known !== undefined) return known; places.set(k, looks.length); return looks.push({ as: look.as, color: look.color, ...(look.short ? { short: true as const } : {}), ...(look.top ? { top: look.top } : {}) }) - 1 }
  const piece = (p: Piece): FoldedPiece => p.name === undefined ? place(p) : [place(p), p.name], option = (o: DrawnOption) => o.look ? { ...o, look: o.look.map(piece) } : o
  return { ...view, looks, items: view.items.map(i => ({ ...i, groups: i.groups.map(g => ({ ...g, options: g.options.map(option) })), extras: i.extras.map(option),
    ...(i.drawing ? { drawing: { ...i.drawing, pieces: i.drawing.pieces.map(piece) } } : {}) })) }
}
/** A menu kept by a browser from before this, or the preview of Gestão, arrives whole and stays as it is. */
export function unfold(sent: StoreView | Folded): StoreView {
  if (!("looks" in sent)) return sent
  const { looks, ...view } = sent, at = (n: number): ShownLook => looks[n] ?? { as: "none", color: "#000000" }
  const piece = (p: FoldedPiece): Piece => typeof p === "number" ? at(p) : { ...at(p[0]), name: p[1] }, option = (o: DrawnOption) => o.look ? { ...o, look: (o.look as unknown as FoldedPiece[]).map(piece) } : o
  return { ...view, items: (view.items as StoreItem[]).map(i => ({ ...i, groups: i.groups.map(g => ({ ...g, options: g.options.map(option) })), extras: i.extras.map(option),
    ...(i.drawing ? { drawing: { ...i.drawing, pieces: (i.drawing.pieces as unknown as FoldedPiece[]).map(piece) } } : {}) })) }
}
