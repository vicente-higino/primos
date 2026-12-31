import type { Portion } from "../catalog.ts"
import { normalize } from "../search.ts"

/*
 * How the store draws a product without a photo (owner request, 2026-12-25). A drawing is worked out from the published
 * recipe and from looks a manager can change in Gestão → Loja online → Desenhos. No product is drawn by its name: what
 * is suggested here for a new ingredient is only a start.
 */

/** Drawn inside the sandwich, one over the other. */
export const layers = { bread: "Pão com gergelim", smooth: "Pão liso", sliced: "Pão de forma", french: "Pão francês", long: "Pão comprido", thick: "Carne", links: "Salsicha", melt: "Queijo", sheet: "Fatia", wavy: "Folhas", rounds: "Rodelas", strips: "Tiras", egg: "Ovo", crumbs: "Palha" } as const
/** Too small or too spread to draw as a layer: shown beside it. */
export const marks = { drop: "Molho", grains: "Grãos", ring: "Rodelas", shreds: "Ralado", leaf: "Folha", dot: "Outro" } as const
export type Layer = keyof typeof layers
export type Mark = keyof typeof marks
/** The same ingredient on a pizza, where a sausage is in slices and not a layer. */
export const tops = { cover: "Queijo de base", sauce: "Molho de base", slices: "Rodelas", tomato: "Tomate", squares: "Fatias", egg: "Ovo", dollops: "Gotas", swirl: "Raios", zigzag: "Ondas", strips: "Tiras", arcs: "Cebola", rings: "Anéis", olives: "Azeitona", leaves: "Folhas", grains: "Grãos", shreds: "Desfiado", grated: "Ralado", powder: "Pitadas" } as const
export type Top = keyof typeof tops
/** `top` missing: suggested from the name, then from `as`. */
export type Look = { as: Layer | Mark | "none"; color: string; top?: Top }
/** `short`: half a unit, as in half sausage and half linguiça. */
export type ShownLook = Look & { short?: true }
export const isLayer = (as: Look["as"]): as is Layer => as in layers
/** Holds the rest: it is under and over it, never one more layer. */
export const isBread = (as: Look["as"]) => as === "bread" || as === "smooth" || as === "sliced" || as === "french" || as === "long"
/** Sausages lie under everything else in a hot dog: `links` are two short ones, one for each half of the bread, and `thick` is a long one. */
export const isMeat = (as: Look["as"]) => as === "thick" || as === "links"
export const isMark = (as: Look["as"]): as is Mark => as in marks

export const figures = { stack: "Sanduíche", hotdog: "Cachorro-quente", disc: "Pizza", box: "Porção", nuggets: "Nuggets", onions: "Anéis de cebola", can: "Lata", bottle: "Garrafa", cup: "Copo", juice: "Suco", coffee: "Café", bowl: "Tigela", sweet: "Doce", cake: "Bolo", plate: "Prato", none: "Sem desenho" } as const
export type Figure = keyof typeof figures
export type FigureChoice = { figure: Figure; /** Not used by what is drawn from its ingredients. */ color?: string }
/** Newer figures, and the one a page opened before them knows. */
const stands: Partial<Record<Figure, Exclude<Figure, "none">>> = { nuggets: "box", onions: "box", juice: "cup", coffee: "cup", bowl: "cup", cake: "sweet" }
/** Drawn from what goes in it, so it has no colour of its own to choose. */
export const fromRecipe = (figure: Figure) => figure === "stack" || figure === "hotdog"
export const colourless = (figure: Figure) => fromRecipe(figure) || figure === "disc" || figure === "none"

/** Everything a customer's browser gets. No amounts, codes or stations; a name only for what may be left out. */
export type Piece = ShownLook & { name?: string }
export type Drawing = { figure: Exclude<Figure, "none">; /** What it really is, when `figure` only stands for it. */ shape?: Exclude<Figure, "none">; color: string; /** Against the largest of its kind, up to 1. */ scale: number; pieces: Piece[]; /** The restaurant chose the order of the pieces. */ ordered?: true }

export type DrawingConfig = { on: boolean; /** By ingredient id, so a new name keeps its look. */ looks: Record<string, Look> }
export type Drawable = {
  id: string; name: string; category: string; removable: readonly string[]
  parts: readonly Pick<Portion, "name" | "amount" | "unit" | "ingredientId">[]
  /** Flavours chosen by half. */ halves: boolean
  /** Drawn as the products it takes, never by a word in its name. */ combo?: true
  /** Groups the customer chooses from, as the patties: how many come at least, and what the usual option takes. */ choices?: readonly { label: string; units: number; parts: Drawable["parts"] }[]
  /** The flavour with most ingredients, only to show in Gestão how they look. */ sample?: readonly Pick<Portion, "name" | "amount" | "unit" | "ingredientId">[]
}

/** Common words of a snack bar and the look each one starts with. The first that fits wins, so the narrower come first. */
const words: [RegExp, Look["as"], string][] = [
  [/pao (de |para )?(cachorro|hot ?dog)|bisnaga|baguete/, "long", "#f29a38"], [/\bpao.*\b(forma|integral)\b/, "sliced", "#d9a66a"], [/\bpao.*\bfrances\b|ciabatta/, "french", "#dda050"], [/brioche|australiano|\bpao.*\bbatata\b/, "smooth", "#c9782b"], [/\bpao\b/, "bread", "#f29a38"], [/\bralad[oa]|parmesao/, "shreds", "#e9c65a"], [/batata palha|\bpalha\b|\bdoritos\b/, "crumbs", "#ebb43c"],
  [/cheddar/, "melt", "#f58a1f"], [/catupiry|requeijao|cream cheese/, "melt", "#f3e6c0"], [/queijo|mussarela|mucarela|provolone/, "melt", "#ffc629"],
  [/presunto|peito de peru|\blombo/, "sheet", "#ee9aa2"], [/bacon/, "strips", "#a3312a"], [/\bovos?\b/, "egg", "#ffffff"],
  [/salsicha/, "links", "#e2502f"], [/linguica|calabresa/, "thick", "#cf4327"], [/frango/, "thick", "#d9a55b"], [/hamburg|\bcarne|picanha|contrafile|costela|\bfile\b/, "thick", "#7a3a20"],
  [/atum|sardinha/, "thick", "#c9a184"], [/camarao/, "thick", "#f0956e"], [/alface|rucula/, "wavy", "#7da843"], [/ketchup|molho de tomate|^molho$/, "drop", "#c8281e"], [/tomate/, "rounds", "#de4632"], [/cebola/, "rounds", "#d9bde0"],
  [/leite condensado|doce de leite/, "drop", "#fff1cf"], [/chocolate|nutella|brigadeiro/, "drop", "#5a3020"], [/mostarda/, "drop", "#e0a800"], [/maionese|molho/, "drop", "#e8d9a8"],
  [/milho/, "grains", "#f0b91f"], [/ervilha/, "grains", "#6d9a3a"], [/pimentao/, "ring", "#3f8f4f"], [/azeitona/, "ring", "#5d6b35"], [/palmito/, "ring", "#f1e3bd"], [/cogumelo|champignon/, "ring", "#e6d5bb"], [/banana/, "ring", "#fbe7a2"], [/morango/, "dot", "#d8343f"], [/abacaxi/, "dot", "#f2cf4a"], [/canela/, "grains", "#8a4b1f"], [/\bcoco\b/, "shreds", "#ffffff"], [/granulado|confeito/, "grains", "#5a3020"], [/oregano|manjericao|cheiro verde|salsinha/, "leaf", "#4d8a3c"], [/alho/, "grains", "#e6dcc0"],
]
/** The grey of an ingredient nobody knows. */
export const unknown = "#8795a3"
export function suggestedLook(name: string): Look {
  const found = words.find(([pattern]) => pattern.test(normalize(name)))
  return found ? { as: found[1], color: found[2] } : { as: "dot", color: unknown }
}
/** The first that fits wins, as above. */
const topWords: [RegExp, Top][] = [
  [/\bralad[oa]|parmesao|\bpalha\b|\bcoco\b|granulado|confeito/, "grated"], [/^molho$|molho de tomate|ketchup/, "sauce"], [/cheddar|gorgonzola|cream cheese|brigadeiro/, "dollops"], [/catupiry|requeijao/, "swirl"], [/queijo|mussarela|mucarela|provolone|chocolate|nutella/, "cover"],
  [/presunto|peito de peru|\blombo|abacaxi/, "squares"], [/bacon/, "strips"], [/\bovos?\b/, "egg"], [/linguica|calabresa|salsicha|pepperoni|salame|palmito|cogumelo|champignon|banana|morango/, "slices"], [/frango|atum|sardinha|hamburg|\bcarne|costela/, "shreds"],
  [/alface|rucula|manjericao|brocoli|espinafre/, "leaves"], [/tomate/, "tomato"], [/cebola|camarao/, "arcs"], [/pimentao/, "rings"], [/azeitona/, "olives"], [/milho|ervilha|alho/, "grains"], [/oregano|canela|cheiro verde|salsinha/, "powder"], [/leite condensado|doce de leite|mostarda|maionese|molho/, "zigzag"],
]
/** What a layer or an icon becomes where it lies in pieces. */
export const topFor: Partial<Record<Look["as"], Top>> = { thick: "slices", links: "slices", melt: "cover", wavy: "leaves", rounds: "slices", sheet: "squares", strips: "strips", egg: "egg", crumbs: "grated", drop: "zigzag", grains: "grains", ring: "olives", shreds: "grated", leaf: "leaves", dot: "grains" }
export const topOf = (part: { name: string; ingredientId?: number }, config: DrawingConfig): Top | undefined => { const look = lookOf(part, config), name = normalize(part.name); return look.top ?? (/\bpao\b|^disco\b|^massa\b/.test(name) ? undefined : topWords.find(([pattern]) => pattern.test(name))?.[1] ?? topFor[look.as]) }
export const lookOf = (part: { name: string; ingredientId?: number }, config: DrawingConfig): Look => config.looks[String(part.ingredientId)] ?? suggestedLook(part.name)

const usual: [RegExp, Exclude<Figure, "none">, string][] = [
  [/nugget/, "nuggets", "#c3261b"], [/onion|aneis de cebola/, "onions", "#c3261b"], [/batata|porcao|\bfritas?\b|mandioca/, "box", "#c3261b"], [/\blata\b/, "can", "#c3261b"], [/\bagua\b/, "bottle", "#5b9bc8"], [/garrafa|refrigerante|guarana|\bcoca\b|pepsi|\bfanta\b|sprite|cerveja|h2oh|guaraviton|\b\d+([.,]\d+)? ?l\b/, "bottle", "#2e7d4f"],
  [/\bcafe\b|cappuccino|expresso/, "coffee", "#5a3020"], [/acai|sorvete/, "bowl", "#5b2a5e"], [/suco|limonada|vitamina|milk ?shake/, "juice", "#f0a020"], [/copo|guaravita/, "cup", "#e3a32b"], [/\bbolo\b|\btorta\b|brownie|pudim/, "cake", "#7a3a1e"], [/doce|sobremesa|chocolate|bala|chiclete|bombom/, "sweet", "#8c4a86"],
]
/** What is drawn while nobody chose it. A recipe or flavours say more than any name, and the product more than its category. */
export function suggestedFigure(item: Drawable, config: DrawingConfig): Required<FigureChoice> {
  if (item.combo) return { figure: "plate", color: "#8795a3" }
  if (item.halves) return { figure: "disc", color: "#f29a38" }
  const seen = item.parts.map(p => lookOf(p, config))
  if (seen.some(l => l.as === "long")) return { figure: "hotdog", color: "#f29a38" }
  if (seen.filter(l => isLayer(l.as) && l.as !== "crumbs").length > 1) return { figure: "stack", color: "#f29a38" }
  const found = usual.find(([pattern]) => pattern.test(normalize(item.name))) ?? usual.find(([pattern]) => pattern.test(normalize(item.category)))
  return found ? { figure: found[1], color: found[2] } : { figure: "plate", color: "#8795a3" }
}
/** Millilitres or grams written in a name. */
export const contents = (name: string) => { const found = /(\d+(?:[.,]\d+)?)\s*(ml|l|litros?|g|kg)\b/i.exec(name); return found ? Number(found[1].replace(",", ".")) * (/^(l|k)/i.test(found[2]) ? 1000 : 1) : 0 }
/** Bottles and portions beside each other tell which is larger, softened so the small ones can still be seen. */
function sized(item: Drawable, figure: Figure) {
  const names = [item.name, ...item.parts.map(p => p.name), ...(item.choices ?? []).flatMap(c => c.parts.map(p => p.name))], much = names.map(contents).find(n => n > 0), full = figure === "box" || figure === "nuggets" || figure === "onions" ? 450 : ["bottle", "can", "cup", "juice"].includes(figure) ? 2000 : 0
  return much && full ? Math.min(1, Math.max(.6, (much / full) ** .25)) : 1
}
export const centimetres = (name: string) => Number(/(\d{2})\s*cm\b/i.exec(name)?.[1] ?? 0)

/** The look of one part of a recipe or an option, as the customer gets it. */
export const shownLook = (part: { name: string; amount: number; unit: string; ingredientId?: number }, config: DrawingConfig): ShownLook => ({ as: lookOf(part, config).as, color: lookOf(part, config).color, ...(part.unit === "un" && part.amount > 0 && part.amount < 1 ? { short: true as const } : {}) })

/** The same on a pizza, as the customer gets it. */
export const toppedLook = (part: { name: string; amount: number; unit: string; ingredientId?: number }, config: DrawingConfig): ShownLook => { const top = topOf(part, config); return { as: lookOf(part, config).as, color: lookOf(part, config).color, ...(top ? { top } : {}) } }

/** Two hamburgers are two layers, and two short sausages are one, end to end. Grams and servings are one, and nobody needs more than four to understand. */
const times = (part: { amount: number; unit: string }, as: Look["as"]) => part.unit === "un" ? Math.min(4, Math.max(1, Math.round(as === "links" ? part.amount / 2 : part.amount))) : 1
/** From the bottom up. A double sandwich repeats its layers instead of piling up equal ones, and what comes once goes on top. */
export function piecesOf(parts: Drawable["parts"], config: DrawingConfig, removable: readonly string[]): Piece[] {
  const each = parts.map(part => ({ look: shownLook(part, config), n: times(part, lookOf(part, config).as), name: removable.includes(part.name) ? { name: part.name } : {} })).filter(p => p.look.as !== "none")
  const most = Math.max(1, ...each.filter(p => isLayer(p.look.as) && !isBread(p.look.as)).map(p => p.n)), out: Piece[] = each.filter(p => isBread(p.look.as)).slice(0, 1).map(p => ({ ...p.look, ...p.name }))
  for (let round = most; round > 0; round--) out.push(...each.filter(p => isLayer(p.look.as) && !isBread(p.look.as) && p.n >= round).map(p => ({ ...p.look, ...p.name })))
  return [...out, ...each.filter(p => isMark(p.look.as)).map(p => ({ ...p.look, ...p.name }))]
}
/** What lies along a hot dog, from the bottom up, while nobody chose the order. */
export const along: readonly Look["as"][] = ["sheet", "melt", "wavy", "crumbs", "rounds", "dot", "grains", "ring", "leaf", "egg", "shreds", "strips", "drop"]
/** One layer a manager can move. It only changes places with its neighbours of the same `level`. */
export type LayerRow = { id: number; name: string; level: number; piece: Piece }
/** Stands in a saved order for what the customer chooses. */
export const chosenId = 0
/** On the way to the store, a layer that is not drawn marks where the choice goes. */
const place: Piece = { as: "none", color: "#000000" }
function chosenRow(item: Pick<Drawable, "choices">, config: DrawingConfig): { units: number; row: LayerRow } | undefined {
  for (const c of item.choices ?? []) { const look = c.parts.map(p => shownLook(p, config)).find(l => isLayer(l.as) && !isBread(l.as)); if (look) return { units: Math.min(4, Math.max(1, c.units)), row: { id: chosenId, name: c.label + " · escolha do cliente", level: 0, piece: { ...look } } } }
}
/**
 * The layers of a sandwich or a hot dog, from the bottom up. `order` holds ingredient ids, repeated for doubles. The recipe
 * still decides what is there: what left it is skipped, and what is new goes on top.
 */
export function layersOf(item: Pick<Drawable, "parts" | "removable" | "choices">, config: DrawingConfig, figure: Figure, order: readonly number[] = []): LayerRow[] {
  const long = figure === "hotdog", level = (look: ShownLook) => !long ? 0 : !isMeat(look.as) ? 2 : look.short ? 0 : 1
  const each = item.parts.map(part => ({ part, look: shownLook(part, config) })).filter(({ look }) => look.as !== "none" && !isBread(look.as) && (long || isLayer(look.as)))
    .map(({ part, look }) => ({ n: long && !isMeat(look.as) ? 1 : times(part, look.as), row: { id: part.ingredientId ?? -1, name: part.name, level: level(look), piece: { ...look, ...(item.removable.includes(part.name) ? { name: part.name } : {}) } } }))
  const usual: LayerRow[] = []
  for (let round = Math.max(1, ...each.map(e => e.n)); round > 0; round--) usual.push(...each.filter(e => e.n >= round).map(e => e.row))
  if (long) usual.sort((a, b) => along.indexOf(a.piece.as) - along.indexOf(b.piece.as))
  const left = [...usual], choice = long ? undefined : chosenRow(item, config), more = choice ? Array<LayerRow>(choice.units).fill(choice.row) : []
  const placed = order.flatMap(id => { if (id === chosenId) return more.splice(0, 1); const at = left.findIndex(r => r.id === id); return at < 0 ? [] : left.splice(at, 1) }), rows = [...placed, ...left].sort((a, b) => a.level - b.level)
  if (!more.length) return rows
  // An order from before the choice had a place, or with fewer of it than come now.
  const last = rows.findLastIndex(r => r.id === chosenId); if (last >= 0) return rows.toSpliced(last + 1, 0, ...more)
  const known = new Map(rows.map(r => [r.piece, r])); known.set(choice!.row.piece, choice!.row)
  return withChosen(rows.map(r => r.piece), [more.map(r => [r.piece])]).map(p => known.get(p)!)
}
/**
 * A sandwich with what was chosen in its groups, usually the patties, from the bottom up. `chosen` has the choices of each
 * group, one for each unit. The first goes at the bottom and each other one under the next repeat of the recipe's layers, so
 * two patties with cheese and ham twice are patty, cheese, ham, patty, cheese, ham. The ones left over go after the repeats.
 * Places the restaurant marked itself come first.
 */
export function withChosen(own: readonly Piece[], chosen: readonly (readonly (readonly Piece[])[])[]): Piece[] {
  const marked: number[] = [], inner: Piece[] = []
  for (const p of own) if (p.as === "none") marked.push(inner.length); else if (isLayer(p.as) && !isBread(p.as)) inner.push(p)
  const kinds = inner.map(p => p.as + p.color), repeats = (k: string) => kinds.indexOf(k) !== kinds.lastIndexOf(k)
  const first = kinds.find(repeats), starts = marked.length ? marked : kinds.flatMap((k, i) => k === first ? [i] : []), end = kinds.findLastIndex(repeats) + 1
  const places = new Map<number, Piece[]>(), most = Math.max(0, ...chosen.map(units => units.length))
  for (let i = 0; i < most; i++) { const at = i || marked.length ? starts[i] ?? Math.max(end, marked.at(-1) ?? 0) : 0; places.set(at, [...places.get(at) ?? [], ...chosen.flatMap(units => units[i] ?? [])]) }
  return [...own.filter(p => isBread(p.as)), ...[...inner, undefined].flatMap((p, i) => [...places.get(i) ?? [], ...(p ? [p] : [])]), ...own.filter(p => isMark(p.as))]
}
/**
 * A sandwich with what the customer added, from the bottom up. Another patty and another cheese repeat the pattern instead of
 * piling up on top: each goes after what it already follows, away from its equal when it can. An ingredient the sandwich did
 * not have goes over each repeated layer, or on top when nothing repeats. What was there keeps its order.
 */
export function withAdded(own: readonly Piece[], added: readonly Piece[]): Piece[] {
  const kind = (p: Piece | undefined) => p ? p.as + p.color : "", layer = (p: Piece) => isLayer(p.as) && !isBread(p.as)
  const out = own.filter(layer), start = out.map(kind), rank = (p: Piece) => { const at = start.indexOf(kind(p)); return at < 0 ? start.length : at }
  const after = new Map<string, Set<string>>(); start.forEach((k, i) => after.set(k, (after.get(k) ?? new Set()).add(start[i - 1] ?? "")))
  // Equal ones together, in the order of the sandwich; new ones last, when it is known what repeats.
  const extra = added.filter(layer), firsts = extra.map(kind)
  for (const p of extra.toSorted((a, b) => rank(a) - rank(b) || firsts.indexOf(kind(a)) - firsts.indexOf(kind(b)))) {
    const k = kind(p), now = out.map(kind), repeated = now.findLast((x, i) => x !== k && now.indexOf(x) !== i), follows = after.get(k) ?? new Set(repeated === undefined ? [] : [repeated])
    let best = out.length, cost = after.has(k) || repeated !== undefined ? 2 : 0
    for (let at = out.length; at >= 0; at--) {
      if (!follows.has(now[at - 1] ?? "") && now[at - 1] !== k) continue
      const price = now[at - 1] === k || now[at] === k ? 1 : 0
      if (price < cost) { best = at; cost = price }
    }
    out.splice(best, 0, p)
  }
  return [...own.filter(p => isBread(p.as)), ...out, ...[...own, ...added].filter(p => !isLayer(p.as))]
}
/** A pizza sold ready, without flavours to choose. */
const topped = (item: Drawable, config: DrawingConfig): Piece[] => item.parts.map(part => ({ ...toppedLook(part, config), ...(item.removable.includes(part.name) ? { name: part.name } : {}) })).filter(p => p.top && p.as !== "none")
export function drawingOf(item: Drawable, config: DrawingConfig, chosen: FigureChoice | undefined, largest = 0, order?: readonly number[]): Drawing | undefined {
  if (!config.on) return undefined
  const usually = suggestedFigure(item, config), figure = chosen?.figure ?? usually.figure
  if (figure === "none") return undefined
  const size = centimetres(item.name), ordered = fromRecipe(figure) && !!order?.length
  const pieces = () => { const all = piecesOf(item.parts, config, item.removable); return ordered ? [...all.filter(p => isBread(p.as)), ...layersOf(item, config, figure, order).flatMap(r => r.id !== chosenId ? [r.piece] : order!.includes(chosenId) ? [place] : []), ...(figure === "stack" ? all.filter(p => isMark(p.as)) : [])] : all }
  const known = stands[figure]
  return { figure: known ?? figure, ...(known ? { shape: figure } : {}), color: chosen?.color ?? usually.color, scale: size && largest ? Math.max(.5, size / largest) : sized(item, figure), pieces: fromRecipe(figure) ? pieces() : figure === "disc" && !item.halves ? topped(item, config) : figure === "box" || figure === "bowl" ? piecesOf(item.parts, config, item.removable).filter(p => p.color !== unknown) : [], ...(ordered ? { ordered: true as const } : {}) }
}

/** How wide each figure really is inside its 240, so what stands beside it comes close. */
const widths: Partial<Record<Figure, number>> = { stack: 216, hotdog: 284, disc: 226, can: 88, bottle: 90, cup: 122, juice: 134, coffee: 170, bowl: 194, cake: 168 }
const drinks: readonly Figure[] = ["can", "bottle", "cup", "juice", "coffee"], mains: readonly Figure[] = ["stack", "hotdog", "disc"]
/** The height every drawing has in a combo. Sandwiches taller than this shrink to fit. */
export const sceneHeight = 236
/** Where one drawing of a combo stands, in the units of the drawings. `depth`: the higher ones are in front. */
export type Spot = { left: number; width: number; height: number; depth: number }
/**
 * A combo as one picture: what is eaten first in front at the left, drinks standing behind it and portions at the right.
 * Neighbours overlap a little, and a second sandwich stands behind the first, so two never look like one. `spots` follows the order received.
 */
export function together(drawings: readonly Pick<Drawing, "figure" | "shape" | "scale">[]): { wide: number; spots: Spot[] } {
  const each = drawings.map((d, at) => {
    const figure = d.shape ?? d.figure, rank = mains.includes(figure) ? 0 : drinks.includes(figure) ? 1 : 2, again = rank === 0 && drawings.findIndex(x => (x.shape ?? x.figure) === figure) < at, size = [again ? .86 : 1, .94, .8][rank], box = (figure === "hotdog" ? 300 : 240) * size
    // Sandwiches and hot dogs always fill their box.
    return { at, figure, rank, box, size, seen: (widths[figure] ?? 206) * size * (fromRecipe(figure) ? 1 : d.scale) }
  }).toSorted((a, b) => a.rank - b.rank || a.at - b.at)
  const spots: Spot[] = []; let middle = 0, end = 0
  each.forEach((e, i) => {
    const before = each[i - 1]
    if (before) middle += (before.seen + e.seen) / 2 - Math.min(before.seen, e.seen) * (before.figure === e.figure ? .22 : .16); else middle = e.seen / 2
    end = Math.max(end, middle + e.seen / 2)
    spots[e.at] = { left: middle - e.box / 2, width: e.box, height: sceneHeight * e.size, depth: [2, 1, 3][e.rank] * 10 - i }
  })
  return { wide: end, spots }
}
