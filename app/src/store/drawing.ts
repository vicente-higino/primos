import type { Portion } from "../catalog.ts"
import { normalize } from "../search.ts"

/*
 * How the store draws a product without a photo (owner request, 2026-12-25). A drawing is worked out from the published
 * recipe and from looks a manager can change in Gestão → Loja online → Desenhos. No product is drawn by its name: what
 * is suggested here for a new ingredient is only a start.
 */

/** Drawn inside the sandwich, one over the other. */
export const layers = { bread: "Pão", long: "Pão comprido", thick: "Carne", sheet: "Fatia", strips: "Tiras", egg: "Ovo", crumbs: "Palha" } as const
/** Too small or too spread to draw as a layer: shown beside it. */
export const marks = { drop: "Molho", grains: "Grãos", ring: "Rodelas", shreds: "Ralado", leaf: "Folha", dot: "Outro" } as const
export type Layer = keyof typeof layers
export type Mark = keyof typeof marks
export type Look = { as: Layer | Mark | "none"; color: string }
/** `short`: half a unit, as in half sausage and half linguiça. */
export type ShownLook = Look & { short?: true }
export const isLayer = (as: Look["as"]): as is Layer => as in layers
/** Holds the rest: it is under and over it, never one more layer. */
export const isBread = (as: Look["as"]) => as === "bread" || as === "long"
export const isMark = (as: Look["as"]): as is Mark => as in marks

export const figures = { stack: "Sanduíche", hotdog: "Cachorro-quente", disc: "Pizza", box: "Porção", can: "Lata", bottle: "Garrafa", cup: "Copo", sweet: "Doce", plate: "Prato", none: "Sem desenho" } as const
export type Figure = keyof typeof figures
export type FigureChoice = { figure: Figure; /** Not used by what is drawn from its ingredients. */ color?: string }
/** Drawn from what goes in it, so it has no colour of its own to choose. */
export const fromRecipe = (figure: Figure) => figure === "stack" || figure === "hotdog"
export const colourless = (figure: Figure) => fromRecipe(figure) || figure === "disc" || figure === "none"

/** Everything a customer's browser gets. No amounts, codes or stations; a name only for what may be left out. */
export type Piece = ShownLook & { name?: string }
export type Drawing = { figure: Exclude<Figure, "none">; color: string; /** Against the largest of its kind, up to 1. */ scale: number; pieces: Piece[] }

export type DrawingConfig = { on: boolean; /** By ingredient id, so a new name keeps its look. */ looks: Record<string, Look> }
export type Drawable = {
  id: string; name: string; category: string; removable: readonly string[]
  parts: readonly Pick<Portion, "name" | "amount" | "unit" | "ingredientId">[]
  /** Flavours chosen by half. */ halves: boolean
}

/** Common words of a snack bar and the look each one starts with. The first that fits wins, so the narrower come first. */
const words: [RegExp, Look["as"], string][] = [
  [/pao (de |para )?(cachorro|hot ?dog)|bisnaga|baguete/, "long", "#d98e3a"], [/\bpao\b|brioche/, "bread", "#d98e3a"], [/\bralad[oa]|parmesao/, "shreds", "#e9c65a"], [/batata palha|\bpalha\b|\bdoritos\b/, "crumbs", "#ebb43c"],
  [/cheddar/, "sheet", "#f58a1f"], [/catupiry|requeijao|cream cheese/, "sheet", "#f3e6c0"], [/queijo|mussarela|mucarela|provolone/, "sheet", "#ffc629"],
  [/presunto|peito de peru|\blombo/, "sheet", "#ee9aa2"], [/bacon/, "strips", "#a3312a"], [/\bovos?\b/, "egg", "#ffffff"],
  [/salsicha/, "thick", "#c9583f"], [/linguica|calabresa/, "thick", "#a8432f"], [/frango/, "thick", "#d9a55b"], [/hamburg|\bcarne|picanha|contrafile|costela|\bfile\b/, "thick", "#5b3220"],
  [/alface|rucula/, "sheet", "#7da843"], [/tomate/, "sheet", "#de4632"], [/cebola/, "sheet", "#d9bde0"],
  [/ketchup|molho de tomate/, "drop", "#c8281e"], [/mostarda/, "drop", "#e0a800"], [/maionese|molho/, "drop", "#e8d9a8"],
  [/milho/, "grains", "#f0b91f"], [/ervilha/, "grains", "#6d9a3a"], [/pimentao|azeitona/, "ring", "#3f8f4f"], [/oregano|manjericao|cheiro verde|salsinha/, "leaf", "#4d8a3c"], [/alho/, "grains", "#e6dcc0"],
]
export function suggestedLook(name: string): Look {
  const found = words.find(([pattern]) => pattern.test(normalize(name)))
  return found ? { as: found[1], color: found[2] } : { as: "dot", color: "#8795a3" }
}
export const lookOf = (part: { name: string; ingredientId?: number }, config: DrawingConfig): Look => config.looks[String(part.ingredientId)] ?? suggestedLook(part.name)

const usual: [RegExp, Exclude<Figure, "none">, string][] = [
  [/batata|porcao|\bfritas?\b|mandioca|onion/, "box", "#c3261b"], [/\blata\b/, "can", "#c3261b"], [/\bagua\b/, "bottle", "#5b9bc8"], [/garrafa|refrigerante|guarana|cerveja|h2oh|guaraviton|\b\d+([.,]\d+)? ?l\b/, "bottle", "#2e7d4f"],
  [/copo|suco|cafe|vitamina|milk ?shake|guaravita|acai/, "cup", "#e3a32b"], [/doce|sobremesa|chocolate|bala|chiclete|bombom/, "sweet", "#8c4a86"],
]
/** What is drawn while nobody chose it. A recipe or flavours say more than any name, and the product more than its category. */
export function suggestedFigure(item: Drawable, config: DrawingConfig): Required<FigureChoice> {
  if (item.halves) return { figure: "disc", color: "#d98e3a" }
  const seen = item.parts.map(p => lookOf(p, config))
  if (seen.some(l => l.as === "long")) return { figure: "hotdog", color: "#d98e3a" }
  if (seen.filter(l => isLayer(l.as) && l.as !== "crumbs").length > 1) return { figure: "stack", color: "#d98e3a" }
  const found = usual.find(([pattern]) => pattern.test(normalize(item.name))) ?? usual.find(([pattern]) => pattern.test(normalize(item.category)))
  return found ? { figure: found[1], color: found[2] } : { figure: "plate", color: "#8795a3" }
}
export const centimetres = (name: string) => Number(/(\d{2})\s*cm\b/i.exec(name)?.[1] ?? 0)

/** The look of one part of a recipe or an option, as the customer gets it. */
export const shownLook = (part: { name: string; amount: number; unit: string; ingredientId?: number }, config: DrawingConfig): ShownLook => ({ ...lookOf(part, config), ...(part.unit === "un" && part.amount > 0 && part.amount < 1 ? { short: true as const } : {}) })

/** Two hamburgers are two layers. Grams and servings are one, and nobody needs more than four to understand. */
const times = (part: { amount: number; unit: string }) => part.unit === "un" ? Math.min(4, Math.max(1, Math.round(part.amount))) : 1
/** From the bottom up. A double sandwich repeats its layers instead of piling up equal ones, and what comes once goes on top. */
export function piecesOf(parts: Drawable["parts"], config: DrawingConfig, removable: readonly string[]): Piece[] {
  const each = parts.map(part => ({ look: shownLook(part, config), n: times(part), name: removable.includes(part.name) ? { name: part.name } : {} })).filter(p => p.look.as !== "none")
  const most = Math.max(1, ...each.filter(p => isLayer(p.look.as) && !isBread(p.look.as)).map(p => p.n)), out: Piece[] = each.filter(p => isBread(p.look.as)).slice(0, 1).map(p => ({ ...p.look, ...p.name }))
  for (let round = most; round > 0; round--) out.push(...each.filter(p => isLayer(p.look.as) && !isBread(p.look.as) && p.n >= round).map(p => ({ ...p.look, ...p.name })))
  return [...out, ...each.filter(p => isMark(p.look.as)).map(p => ({ ...p.look, ...p.name }))]
}
export function drawingOf(item: Drawable, config: DrawingConfig, chosen: FigureChoice | undefined, largest = 0): Drawing | undefined {
  if (!config.on) return undefined
  const usually = suggestedFigure(item, config), figure = chosen?.figure ?? usually.figure
  if (figure === "none") return undefined
  const size = centimetres(item.name)
  return { figure, color: chosen?.color ?? usually.color, scale: size && largest ? Math.max(.5, size / largest) : 1, pieces: fromRecipe(figure) ? piecesOf(item.parts, config, item.removable) : [] }
}
