import type { CSSProperties, ReactNode } from "react"
import { halfKeys, initialChoices, prepare, type Choices } from "../src/recipes.ts"
import { Drawing } from "../src/store/Sketch.tsx"
import { fromRecipe, isBread, isLayer, sceneHeight, together, withAdded, withChosen, type Look, type Piece } from "../src/store/drawing.ts"
import type { DrawnOption, StoreItem } from "../src/store/model.ts"
import { tally } from "./api.ts"
import { outOfStock, servedNow } from "./menu.ts"
import { Photo } from "./parts.tsx"
import { go } from "./route.ts"
import { lineCents, newId, useStore } from "./store.ts"

const look = (option: DrawnOption | undefined) => option?.look ?? []
/** The options chosen in a group, once for each unit. */
function chosen(group: StoreItem["groups"][number], changes: Choices): DrawnOption[] {
  if ((group.max ?? 1) > 1) return group.options.flatMap(o => Array<DrawnOption>(Math.min(6, Number(changes["#" + o.id] ?? 0))).fill(o))
  const label = changes[group.label] ?? group.defaultLabel ?? ((group.min ?? 1) === 1 && group.options.length === 1 ? group.options[0].label : undefined), option = group.options.find(o => o.label === label)
  return option ? [option] : []
}
/** What is out today or was left out by the customer, wherever it comes from: the recipe, a choice or an add-on. */
const goneFrom = (item: StoreItem, changes: Choices) => new Set([...item.missing ?? [], ...Object.keys(changes).filter(k => k.startsWith("-")).map(k => k.slice(1))])
/** What an option still brings. A pizza that lost its only cheese shows the sauce under it, or the dough. */
export function left(option: DrawnOption, gone: ReadonlySet<string>): Piece[] {
  const stays = look(option).filter(p => !p.name || !gone.has(p.name)), covers = (list: readonly Piece[]) => list.some(p => p.top === "cover")
  return covers(look(option)) && !covers(stays) ? [{ as: "sheet", top: "cover", color: stays.find(p => p.top === "sauce")?.color ?? "#f0c07a" }, ...stays] : stays
}
/** The product as this customer asked for it: what was left out is gone, and what was added is there. */
export function piecesFor(item: StoreItem, changes: Choices): Piece[] {
  const gone = goneFrom(item, changes)
  const own = (item.drawing?.pieces ?? []).filter(p => !p.name || !gone.has(p.name)), first = own.filter(p => isBread(p.as)), rest = own.filter(p => !isBread(p.as))
  const groups = item.groups.filter(g => !g.halves).map(g => chosen(g, changes).map(o => left(o, gone)))
  const extras = item.extras.flatMap(e => { const n = Number(changes["+" + e.label] ?? 0); return Array.from({ length: Number.isInteger(n) ? Math.min(6, n) : 0 }, () => left(e, gone)).flat() })
  return item.drawing?.figure === "stack" ? withAdded(withChosen(own, groups), extras) : [...first, ...groups.flat(2), ...rest, ...extras]
}
/** What sets an option apart comes first: cheese is in nearly every pizza, and says nothing about this one. */
export function telling(options: readonly DrawnOption[], option: DrawnOption): Look[] {
  const often = (l: Look) => options.filter(o => look(o).some(x => x.as === l.as && x.color === l.color)).length
  return look(option).filter(l => !isBread(l.as)).toSorted((a, b) => often(a) - often(b))
}
const flavours = (item: StoreItem): readonly DrawnOption[] => item.groups.find(g => g.halves)?.options ?? []
/** What was added on this half. On a pizza an add-on is for one half or the whole. */
const addedOn = (item: StoreItem, changes: Choices, half: string, gone: ReadonlySet<string>) => item.extras.flatMap(e => { const value = changes["+" + e.label]; return value && (value === half || !halfKeys.some(k => k === value)) ? left(e, gone) : [] })
const halvesFor = (item: StoreItem, changes: Choices): (Look[] | undefined)[] => {
  const gone = goneFrom(item, changes), picks = halfKeys.map(k => flavours(item).find(o => o.label === changes[k])), added = halfKeys.map(k => addedOn(item, changes, k, gone)), halves = picks.map((o, i) => o && [...left(o, gone), ...added[i]])
  // One flavour all over is one pizza, without a line in the middle.
  return picks[0] && picks[0] === picks[1] && JSON.stringify(added[0]) === JSON.stringify(added[1]) ? [halves[0], halves[0]] : halves
}
/** Shown before any choice: two flavours of the menu, so it reads as a pizza. */
const sample = (item: StoreItem): Look[][] => flavours(item).filter(o => !o.stockOut).slice(0, 2).map(o => left(o, new Set(item.missing)))
/** On the menu, a choice still to be made is shown by its first option: a hot dog is never drawn without its sausage. */
const usual = (item: StoreItem): Choices => Object.fromEntries(item.groups.filter(g => !g.halves && (g.min ?? 1) > 0 && !chosen(g, {}).length).flatMap(g => { const o = g.options.find(x => !x.stockOut) ?? g.options[0]; return o ? [[(g.max ?? 1) > 1 ? "#" + o.id : g.label, (g.max ?? 1) > 1 ? String(g.min ?? 1) : o.label]] : [] }))

const inside = (changes: Choices, id: string) => Object.fromEntries(Object.entries(changes).flatMap(([k, v]) => k.startsWith("@" + id + ":") ? [[k.slice(id.length + 2), v]] : []))
const mostUnits = 4, mostDrawn = 6
/** What a combo is drawn with, once for each unit. With too many to draw, every product still appears. */
export function partsDrawn(item: StoreItem, items: readonly StoreItem[]): StoreItem[] {
  if (item.drawing?.figure !== "plate") return []
  const parts = (item.components ?? []).flatMap(c => { const child = items.find(i => i.id === c.productId && i.drawing); return child ? [{ child, units: Math.min(mostUnits, c.quantity) }] : [] })
  const picked = Array.from({ length: mostUnits }, (_, unit) => parts.filter(p => p.units > unit)).flat().slice(0, mostDrawn)
  return parts.flatMap(p => picked.filter(x => x === p).map(() => p.child))
}
/** `changes` missing: the product as it comes, for the menu. A combo is the drawings of what it takes, as one picture. */
export function ItemDrawing({ item, changes, room }: { item: StoreItem; changes?: Choices; room?: number }) {
  const { view } = useStore(), parts = partsDrawn(item, view.items)
  if (parts.length) {
    const { wide, spots } = together(parts.map(p => p.drawing!)), part = (n: number, whole: number) => (n / whole * 100).toFixed(2) + "%"
    return <span className="together"><span style={{ "--wide": (wide / sceneHeight).toFixed(3) } as CSSProperties}>{parts.map((p, i) => { const { left, width, height, depth } = spots[i]
      return <span key={i} style={{ left: part(left, wide), width: part(width, wide), height: part(height, sceneHeight), zIndex: depth }}><ItemDrawing item={p} changes={changes && inside(changes, p.id)} /></span> })}</span></span>
  }
  if (!item.drawing) return null
  const halves = !flavours(item).length ? undefined : changes ? halvesFor(item, changes) : sample(item)
  return <Drawing drawing={item.drawing} pieces={piecesFor(item, changes ?? usual(item))} halves={halves && (halves.length === 2 ? halves : [halves[0], halves[0]])} room={room} />
}
/** The photo when there is one, the drawing when not, and nothing when the restaurant chose so. */
export function Picture({ item, sizes, eager, changes, room }: { item: StoreItem; sizes: string; eager?: boolean; changes?: Choices; room?: number }) {
  const photo = item.pictures?.[0]
  return photo && !changes ? <Photo picture={photo} sizes={sizes} eager={eager} /> : item.drawing ? <span className="tile"><ItemDrawing item={item} changes={changes} room={room} /></span> : photo ? <Photo picture={photo} sizes={sizes} eager={eager} /> : null
}

/** One tap puts the product in the cart as it comes. What needs a choice opens instead. */
export function QuickAdd({ item, children }: { item: StoreItem; children?: ReactNode }) {
  const { view, cart, now, kind, add, say, change, totem } = useStore(), units = cart.lines.reduce((n, l) => n + (l.productId === item.id ? l.quantity : 0), 0)
  if (outOfStock(item) || !servedNow(item, now) || (kind && item.not?.includes(kind))) return null
  const changes = { ...initialChoices(item, view.items), ...Object.fromEntries((item.missing ?? []).map(n => ["-" + n, "remove"])) }
  const ready = (() => { try { return !prepare(item, changes, true, view.items).missing.length } catch { return false } })()
  const put = () => {
    const cents = ready ? lineCents(item, changes, view.items) : null
    if (cents === null) return go("/p/" + item.id)
    const id = newId(), before = cart.lines
    add({ id, productId: item.id, name: item.name, quantity: 1, changes, notes: "", cents }); tally("add", item.id)
    say(item.name + (totem ? " no pedido" : " no carrinho"), () => change({ lines: before }))
  }
  return <button type="button" className={children ? "button primary" : "plus"} data-has={units > 0 || undefined} aria-label={(ready ? "Colocar " : "Escolher ") + item.name + (ready ? " no carrinho" : "") + (units ? `, ${units} no carrinho` : "")} onClick={put}>{children ?? <span aria-hidden="true">{units || "+"}</span>}</button>
}
export const hasLayers = (item: StoreItem) => item.drawing?.figure === "disc" || (!!item.drawing && fromRecipe(item.drawing.figure) && item.drawing.pieces.some(p => isLayer(p.as)))
