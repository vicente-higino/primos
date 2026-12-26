import assert from "node:assert/strict"
import { fold, unfold } from "../src/store/fold.ts"
import { sausages } from "../src/store/sausages.ts"
import type { StoreView } from "../src/store/model.ts"
import test from "node:test"
import { drawingOf, isLayer, layersOf, lookOf, piecesOf, shownLook, suggestedFigure, suggestedLook, withAdded, withChosen, type Drawable, type DrawingConfig } from "../src/store/drawing.ts"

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
test("a chosen order moves the layers, and the recipe still decides what is there", () => {
  const order = [3, 2, 4, 3, 2], own = drawingOf(item(), auto, undefined, 0, order)!
  assert.deepEqual(shapes(own), ["bread", "sheet", "thick", "egg", "sheet", "thick", "drop"]); assert.equal(own.ordered, true)
  assert.equal(drawingOf(item(), auto, undefined, 0, [])!.ordered, undefined)
  const single = item({ parts: [part("Pão", 1, 1), part("Carne", 1, 2), part("Queijo", 1, 3), part("Bacon", 1, 8)] })
  assert.deepEqual(shapes(drawingOf(single, auto, undefined, 0, order)), ["bread", "sheet", "thick", "strips"], "what left is skipped and what is new goes on top")
  assert.deepEqual(shapes(drawingOf(item(), auto, { figure: "cup" }, 0, order)), [])
})
test("every list of layers starts as it is drawn, and saving it as it is changes nothing", () => {
  const usual = layersOf(item(), auto, "stack"); assert.deepEqual(usual.map(r => r.id), [2, 3, 2, 3, 4])
  assert.deepEqual(drawingOf(item(), auto, undefined, 0, usual.map(r => r.id))!.pieces, drawingOf(item(), auto, undefined)!.pieces)
})
test("the sausage of a hot dog stays under what lies along it", () => {
  const dog = item({ parts: [part("Pão de cachorro-quente", 1, 9), part("Batata palha", 1, 6, "porção"), part("Salsicha", 1, 7), part("Ketchup", 1, 5, "porção")] })
  assert.deepEqual(layersOf(dog, auto, "hotdog").map(r => r.id), [7, 5, 6]); assert.deepEqual(shapes(drawingOf(dog, auto, undefined, 0, [6, 5, 7])), ["long", "links", "crumbs", "drop"])
})
test("each chosen patty goes under its own repeat of the recipe", () => {
  const colors = { p: "#5b3220", q: "#7a4a30", c: "#ffc629", h: "#ee9aa2", b: "#a3312a", e: "#ffffff", l: "#7da843" }, shapes = { p: "thick", q: "thick", c: "sheet", h: "sheet", b: "strips", e: "egg", l: "sheet" } as const
  const make = (s: string) => [...s].map(x => ({ as: shapes[x as "p"], color: colors[x as "p"] })), name = (p: { color: string }) => Object.entries(colors).find(([, c]) => c === p.color)![0], read = (own: string, ...groups: string[]) => withChosen(make(own), groups.map(g => make(g).map(p => [p]))).map(name).join("")
  assert.equal(read("chbchbel", "pp"), "pchbpchbel"); assert.equal(read("ccl", "pp"), "pcpcl"); assert.equal(read("ccl", "pq"), "pcqcl", "two kinds of meat")
  assert.equal(read("ccl", "ppp"), "pcpcpl"); assert.equal(read("ccl", "p"), "pccl"); assert.equal(read("cl", "pp"), "ppcl", "nothing repeats"); assert.equal(read("lcc", "pp"), "plcpc"); assert.equal(read("", "pp"), "pp"); assert.equal(read("ccl"), "ccl")
  assert.equal(withAdded(withChosen(make("ccl"), [make("pp").map(p => [p])]), make("pc")).map(name).join(""), "pcpcpcl", "and add-ons go on from there")
  assert.deepEqual(withChosen([{ as: "bread", color: "#d98e3a" }, ...make("c"), { as: "drop", color: "#c8281e" }], [[make("p")]]).map(p => p.as), ["bread", "thick", "sheet", "drop"])
})
test("what the customer adds follows the pattern of the sandwich", () => {
  const looks = { p: "thick", c: "sheet", b: "strips", e: "egg", l: "sheet" } as const, colors = { p: "#5b3220", c: "#ffc629", b: "#a3312a", e: "#ffffff", l: "#7da843" }
  const make = (s: string) => [...s].map(x => ({ as: looks[x as "p"], color: colors[x as "p"] })), read = (own: string, added: string) => withAdded(make(own), make(added)).map(p => Object.entries(colors).find(([, c]) => c === p.color)![0]).join("")
  assert.equal(read("pcl", "pc"), "pcpcl"); assert.equal(read("pcl", "cp"), "pcpcl", "whatever was tapped first"); assert.equal(read("pcl", "ppcc"), "pcpcpcl"); assert.equal(read("pcpcl", "pc"), "pcpcpcl")
  assert.equal(read("ppcl", "c"), "pcpcl", "a second cheese goes between the patties"); assert.equal(read("pcl", "p"), "ppcl"); assert.equal(read("pcl", "c"), "pccl"); assert.equal(read("pcpcl", "p"), "pcpcpl")
  assert.equal(read("pcbl", "pcb"), "pcbpcbl", "bacon and any other layer too"); assert.equal(read("lpc", "pc"), "lpcpc", "the restaurant's own order holds")
  assert.equal(read("pcl", "b"), "pclb", "new, with nothing repeated: on top"); assert.equal(read("pcpcl", "bb"), "pcbpcbl"); assert.equal(read("pcl", "pcbb"), "pcbpcbl"); assert.equal(read("pcl", ""), "pcl"); assert.equal(read("", "pc"), "pc")
  const kept = withAdded([{ as: "bread", color: "#d98e3a" }, ...make("pc"), { as: "drop", color: "#c8281e" }], [...make("p"), { as: "grains", color: "#f0b91f" }]); assert.deepEqual(kept.map(p => p.as), ["bread", "thick", "thick", "sheet", "drop", "grains"])
})
test("a hot dog takes two short sausages end to end, one long one, or half of each", () => {
  const links = { as: "links", color: "#c9583f" } as const, long = { as: "thick", color: "#a8432f" } as const, half = <T,>(p: T) => ({ ...p, short: true as const }), rows = (...p: Parameters<typeof sausages>[0]) => sausages(p).map(r => r.map(s => [s.color, s.x < 80 ? "left" : "right", Math.round(s.width / 152 * 2)]))
  assert.equal(suggestedLook("Salsicha").as, "links"); assert.equal(suggestedLook("Linguiça").as, "thick")
  assert.deepEqual(rows(links), [[[links.color, "left", 1], [links.color, "right", 1]]]); assert.deepEqual(rows(long), [[[long.color, "left", 2]]])
  const both = [[[links.color, "left", 1], [long.color, "right", 1]]]; assert.deepEqual(rows(half(links), half(long)), both); assert.deepEqual(rows(links, half(long)), both, "counted as one sausage and half a long one")
  assert.deepEqual([1, 2, 4].map(n => piecesOf([part("Salsicha", n)], auto, []).length), [1, 1, 2], "two sausages are one row")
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
