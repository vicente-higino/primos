import assert from "node:assert/strict"
import { fold, unfold } from "../src/store/fold.ts"
import type { StoreView } from "../src/store/model.ts"
import test from "node:test"
import { drawingOf, isLayer, lookOf, piecesOf, shownLook, suggestedFigure, suggestedLook, type Drawable, type DrawingConfig } from "../src/store/drawing.ts"

const auto: DrawingConfig = { on: true, looks: {} }
const part = (name: string, amount = 1, ingredientId?: number, unit: "un" | "porção" = "un") => ({ name, amount, unit, ingredientId })
const item = (more: Partial<Drawable> = {}): Drawable => ({ id: "x", name: "Lanche", category: "Sanduíches", removable: ["Queijo", "Ovo", "Ketchup"], halves: false, parts: [part("Pão", 1, 1), part("Carne da casa", 2, 2), part("Queijo", 2, 3), part("Ovo", 1, 4), part("Ketchup", 1, 5, "porção")], ...more })
const shapes = (d: ReturnType<typeof drawingOf>) => d?.pieces.map(p => p.as)

test("a sandwich is drawn from its recipe, doubles repeated and single things on top", () => {
  assert.deepEqual(shapes(drawingOf(item(), auto, undefined)), ["bread", "thick", "sheet", "thick", "sheet", "egg", "drop"])
  assert.deepEqual(drawingOf(item(), auto, undefined)!.pieces.map(p => p.name), [undefined, undefined, "Queijo", undefined, "Queijo", "Ovo", "Ketchup"], "only what may be left out has a name")
  assert.equal(drawingOf(item(), { ...auto, on: false }, undefined), undefined)
  assert.equal(piecesOf([part("Pão"), part("Hambúrguer", 90)], auto, []).length, 5, "a strange amount does not make a tower")
})
test("the manager's look wins, follows the ingredient's id and survives a new name", () => {
  const own: DrawingConfig = { on: true, looks: { 2: { as: "strips", color: "#112233" }, 5: { as: "none", color: "#000000" } } }
  assert.deepEqual(lookOf({ name: "Qualquer outro nome", ingredientId: 2 }, own), { as: "strips", color: "#112233" })
  assert.deepEqual(shapes(drawingOf(item(), own, undefined)), ["bread", "strips", "sheet", "strips", "sheet", "egg"])
})
test("an unknown ingredient still has something to show", () => {
  const look = suggestedLook("Xpto especial"); assert.equal(isLayer(look.as), false); assert.equal(look.as, "dot")
  // Words inside other words do not count.
  assert.notEqual(suggestedLook("Repolho").as, "drop"); assert.equal(suggestedLook("QUEIJO RALADO").as, "shreds"); assert.equal(suggestedLook("Pão de hambúrguer").as, "bread"); assert.equal(suggestedLook("Cebola crua").as, "sheet")
})
test("the kind of drawing comes from flavours, then the recipe, then words, and any choice beats them", () => {
  assert.equal(suggestedFigure(item({ halves: true }), auto).figure, "disc"); assert.equal(suggestedFigure(item(), auto).figure, "stack")
  const bare = (name: string, category = "Outros") => suggestedFigure(item({ name, category, parts: [] }), auto).figure
  assert.equal(bare("Batata média 215g"), "box"); assert.equal(bare("Lata"), "can"); assert.equal(bare("Halls", "Doces"), "sweet"); assert.equal(bare("Surpresa"), "plate")
  assert.equal(drawingOf(item(), auto, { figure: "none" }), undefined); assert.deepEqual(drawingOf(item(), auto, { figure: "cup", color: "#010203" }), { figure: "cup", color: "#010203", scale: 1, pieces: [] })
})
test("pizzas keep their sizes against each other", () => {
  const pizza = (name: string) => drawingOf(item({ name, halves: true }), auto, undefined, 45)!.scale
  assert.equal(pizza("Pizza 45cm"), 1); assert.ok(Math.abs(pizza("Pizza 30 cm") - 30 / 45) < .001); assert.equal(pizza("Pizza da casa"), 1)
})
test("a long bun makes a hot dog, whatever the product is called", () => {
  const dog = item({ name: "Especial da casa", parts: [part("Pão de cachorro-quente 20 cm", 1, 9), part("Ketchup", 1, 5, "porção"), part("Batata palha", 1, 6, "porção")] })
  assert.equal(suggestedFigure(dog, auto).figure, "hotdog"); assert.deepEqual(shapes(drawingOf(dog, auto, undefined)), ["long", "crumbs", "drop"])
  assert.notEqual(suggestedFigure(dog, { on: true, looks: { 9: { as: "bread", color: "#d98e3a" } } }).figure, "hotdog", "the manager's look for the bun decides")
  // Half and half is one sausage of two kinds.
  assert.deepEqual([part("Salsicha", .5), part("Linguiça", .5), part("Salsicha")].map(p => shownLook(p, auto).short), [true, true, undefined])
})
test("the menu travels with each look once, and arrives the same", () => {
  const cheese = { as: "sheet", color: "#ffc629" }, half = { as: "thick", color: "#c9583f", short: true }, one = (id: string) => ({ id, groups: [{ label: "Recheio", options: [{ label: "Meio", price: 0, parts: [], look: [half] }, { label: "Nada", price: 0, parts: [] }] }], extras: [{ label: "Queijo", price: 6, parts: [], look: [cheese] }], drawing: { figure: "stack", color: "#d98e3a", scale: 1, pieces: [{ as: "bread", color: "#d98e3a" }, { ...cheese, name: "Queijo" }, cheese] } })
  const view = { name: "x", items: [one("a"), one("b"), { id: "c", groups: [], extras: [] }] } as unknown as StoreView, sent = JSON.parse(JSON.stringify(fold(view)))
  assert.equal(sent.looks.length, 3); assert.deepEqual(unfold(sent), view); assert.equal(unfold(view), view, "one from before arrives whole")
})
