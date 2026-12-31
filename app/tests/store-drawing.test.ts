import assert from "node:assert/strict"
import { fold, unfold } from "../src/store/fold.ts"
import { halfPlan, melted, type Topped } from "../src/store/toppings.ts"
import { lyingKey, placesOn, sausages } from "../src/store/sausages.ts"
import type { StoreView } from "../src/store/model.ts"
import test from "node:test"
import { chosenId, contents, drawingOf, isLayer, layersOf, lookOf, piecesOf, sceneHeight, shownLook, suggestedFigure, suggestedLook, together, topOf, toppedLook, withAdded, withChosen, type Drawable, type DrawingConfig } from "../src/store/drawing.ts"

const auto: DrawingConfig = { on: true, looks: {} }
const part = (name: string, amount = 1, ingredientId?: number, unit: "un" | "porção" = "un") => ({ name, amount, unit, ingredientId })
const item = (more: Partial<Drawable> = {}): Drawable => ({ id: "x", name: "Lanche", category: "Sanduíches", removable: ["Queijo", "Ovo", "Ketchup"], halves: false, parts: [part("Pão", 1, 1), part("Carne da casa", 2, 2), part("Queijo", 2, 3), part("Ovo", 1, 4), part("Ketchup", 1, 5, "porção")], ...more })
const shapes = (d: ReturnType<typeof drawingOf>) => d?.pieces.map(p => p.as)

test("a sandwich is drawn from its recipe, doubles repeated and single things on top", () => {
  assert.deepEqual(shapes(drawingOf(item(), auto, undefined)), ["bread", "thick", "melt", "thick", "melt", "egg", "drop"])
  assert.deepEqual(drawingOf(item(), auto, undefined)!.pieces.map(p => p.name), [undefined, undefined, "Queijo", undefined, "Queijo", "Ovo", "Ketchup"], "only what may be left out has a name")
  assert.equal(drawingOf(item(), { ...auto, on: false }, undefined), undefined)
  assert.equal(piecesOf([part("Pão"), part("Hambúrguer", 90)], auto, []).length, 5, "a strange amount does not make a tower")
})
test("the manager's look wins, follows the ingredient's id and survives a new name", () => {
  const own: DrawingConfig = { on: true, looks: { 2: { as: "strips", color: "#112233" }, 5: { as: "none", color: "#000000" } } }
  assert.deepEqual(lookOf({ name: "Qualquer outro nome", ingredientId: 2 }, own), { as: "strips", color: "#112233" })
  assert.deepEqual(shapes(drawingOf(item(), own, undefined)), ["bread", "strips", "melt", "strips", "melt", "egg"])
})
test("an unknown ingredient still has something to show", () => {
  const look = suggestedLook("Xpto especial"); assert.equal(isLayer(look.as), false); assert.equal(look.as, "dot")
  // Words inside other words do not count.
  assert.notEqual(suggestedLook("Repolho").as, "drop"); assert.equal(suggestedLook("QUEIJO RALADO").as, "shreds"); assert.equal(suggestedLook("Pão de hambúrguer").as, "bread"); assert.equal(suggestedLook("Cebola crua").as, "rounds"); assert.equal(suggestedLook("Pão de forma integral").as, "sliced"); assert.equal(suggestedLook("Pão brioche").as, "smooth"); assert.equal(suggestedLook("Pão francês").as, "french")
})
test("the kind of drawing comes from flavours, then the recipe, then words, and any choice beats them", () => {
  assert.equal(suggestedFigure(item({ halves: true }), auto).figure, "disc"); assert.equal(suggestedFigure(item(), auto).figure, "stack")
  const bare = (name: string, category = "Outros") => suggestedFigure(item({ name, category, parts: [] }), auto).figure
  assert.equal(bare("Batata média 215g"), "box"); assert.equal(bare("Lata"), "can"); assert.equal(bare("Halls", "Doces"), "sweet"); assert.equal(bare("Surpresa"), "plate")
  assert.equal(drawingOf(item(), auto, { figure: "none" }), undefined); assert.deepEqual(drawingOf(item(), auto, { figure: "cup", color: "#010203" }), { figure: "cup", color: "#010203", scale: 1, pieces: [] })
})
test("a chosen order moves the layers, and the recipe still decides what is there", () => {
  const order = [3, 2, 4, 3, 2], own = drawingOf(item(), auto, undefined, 0, order)!
  assert.deepEqual(shapes(own), ["bread", "melt", "thick", "egg", "melt", "thick", "drop"]); assert.equal(own.ordered, true)
  assert.equal(drawingOf(item(), auto, undefined, 0, [])!.ordered, undefined)
  const single = item({ parts: [part("Pão", 1, 1), part("Carne", 1, 2), part("Queijo", 1, 3), part("Bacon", 1, 8)] })
  assert.deepEqual(shapes(drawingOf(single, auto, undefined, 0, order)), ["bread", "melt", "thick", "strips"], "what left is skipped and what is new goes on top")
  assert.deepEqual(shapes(drawingOf(item(), auto, { figure: "cup" }, 0, order)), [])
})
test("every list of layers starts as it is drawn, and saving it as it is changes nothing", () => {
  const usual = layersOf(item(), auto, "stack"); assert.deepEqual(usual.map(r => r.id), [2, 3, 2, 3, 4])
  assert.deepEqual(drawingOf(item(), auto, undefined, 0, usual.map(r => r.id))!.pieces, drawingOf(item(), auto, undefined)!.pieces)
})
test("the sausage of a hot dog stays under what lies along it", () => {
  const dog = item({ parts: [part("Pão de cachorro-quente", 1, 9), part("Batata palha", 1, 6, "porção"), part("Salsicha", 1, 7), part("Ketchup", 1, 5, "porção")] })
  assert.deepEqual(layersOf(dog, auto, "hotdog").map(r => r.id), [7, 6, 5]); assert.deepEqual(shapes(drawingOf(dog, auto, undefined, 0, [6, 5, 7])), ["long", "links", "crumbs", "drop"])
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
test("an ingredient has a shape of its own on a pizza, suggested or chosen", () => {
  const top = (name: string) => topOf({ name }, auto)
  assert.deepEqual(["Mussarela", "Molho", "Calabresa", "Tomate", "Catupiry", "Manjericão", "Orégano", "Ovo ralado", "Frango desfiado", "Molho de tomate"].map(top), ["cover", "sauce", "slices", "tomato", "swirl", "leaves", "powder", "grated", "shreds", "sauce"])
  assert.equal(top("Disco Gigante 45cm"), undefined, "the dough is always there"); assert.equal(top("Xpto"), "grains")
  const own: DrawingConfig = { on: true, looks: { 2: { as: "thick", color: "#112233" }, 3: { as: "thick", color: "#112233", top: "strips" } } }
  assert.equal(topOf({ name: "Calabresa", ingredientId: 2 }, own), "slices", "a look saved before pizzas had shapes still gets one"); assert.equal(topOf({ name: "Calabresa", ingredientId: 3 }, own), "strips")
  assert.equal(shownLook(part("Calabresa", 1, 3), own).top, undefined, "sandwiches do not send it"); assert.deepEqual(toppedLook(part("Calabresa", 1, 3), own), { as: "thick", color: "#112233", top: "strips" })
})
test("each half of a pizza shows all its toppings, inside itself", () => {
  const looks = ["Molho", "Mussarela", "Calabresa", "Cebola", "Tomate", "Pimentão", "Milho", "Ervilha", "Ovo", "Presunto", "Azeitona", "Catupiry", "Leite condensado"].map(n => toppedLook(part(n), auto) as Topped), kinds = new Set(looks.slice(2, -1).map(l => l.top + l.color))
  for (const side of [-1, 1] as const) { const { bits, streams, cover, sauce } = halfPlan(looks, side); assert.deepEqual(new Set(bits.map(b => b.top + b.color)), kinds); assert.ok(bits.every(b => b.x * side > 0 && Math.hypot(b.x, b.y) < 44)); assert.equal(streams.length, 1); assert.equal(cover, "#ffc629"); assert.equal(sauce, "#c8281e") }
  const count = (more: Topped[]) => halfPlan([...looks.slice(0, 3), ...more], -1).bits.filter(b => b.top === "slices").length; assert.ok(count([looks[2]]) > count([]), "asking for more shows more")
  assert.deepEqual(halfPlan([looks[1], { as: "sheet", color: "#ffffff", top: "cover" }], -1).bits.map(b => b.top)[0], "dollops", "a second cheese is still seen")
  assert.equal(halfPlan([], 1).sauce, undefined)
  for (const side of [-1, 1] as const) { const xs = [...(halfPlan(looks, side).streams[0].path + melted(side)).matchAll(/[ML](-?[\d.]+) /g)].map(m => Number(m[1])); assert.ok(xs.length > 60 && xs.every(x => x * side >= -1), "what is poured and the cheese stop at the middle too") }
})
test("a ready pizza is drawn from its recipe, and one with flavours is not", () => {
  const ready = item({ name: "Brotinho", removable: ["Cebola"], parts: [part("Disco 20cm"), part("Mussarela"), part("Cebola")] })
  assert.deepEqual(drawingOf(ready, auto, { figure: "disc" })!.pieces.map(p => [p.top, p.name]), [["cover", undefined], ["arcs", "Cebola"]]); assert.deepEqual(drawingOf(item({ halves: true }), auto, undefined)!.pieces, [])
})
test("the restaurant places what the customer chooses, and it goes there however many there are", () => {
  const burger = item({ parts: [part("Pão", 1, 1), part("Queijo", 2, 3), part("Alface", 1, 6)], choices: [{ label: "Bebida", units: 1, parts: [part("Guaraná", 1, 20)] }, { label: "Carne", units: 2, parts: [part("Hambúrguer", 1, 2)] }] }), ids = (order?: number[]) => layersOf(burger, auto, "stack", order).map(r => r.id)
  assert.deepEqual(ids(), [chosenId, 3, chosenId, 3, 6], "starts as the store draws it"); assert.match(layersOf(burger, auto, "stack")[0].name, /^Carne/)
  assert.deepEqual(ids([6, 3, 3]), [chosenId, 6, 3, chosenId, 3], "an order from before still holds"); assert.deepEqual(ids([chosenId, chosenId, 3, 3, 6]), [chosenId, chosenId, 3, 3, 6]); assert.deepEqual(ids([3, chosenId, 3, 6]), [3, chosenId, chosenId, 3, 6])
  const own = drawingOf(burger, auto, undefined, 0, [6, chosenId, 3, chosenId, 3])!.pieces, meat = { as: "thick", color: "#5b3220" } as const, drawn = (n: number) => withChosen(own, [Array.from({ length: n }, () => [meat])]).map(p => p.as)
  assert.deepEqual(shapes(drawingOf(burger, auto, undefined, 0, [6, chosenId, 3, chosenId, 3])), ["bread", "wavy", "none", "melt", "none", "melt"])
  assert.deepEqual(drawn(2), ["bread", "wavy", "thick", "melt", "thick", "melt"]); assert.deepEqual(drawn(1), ["bread", "wavy", "thick", "melt", "melt"]); assert.deepEqual(drawn(3), ["bread", "wavy", "thick", "melt", "thick", "melt", "thick"]); assert.deepEqual(drawn(0), ["bread", "wavy", "melt", "melt"])
  assert.ok(!shapes(drawingOf(burger, auto, undefined))!.includes("none"))
})
test("drinks and portions keep their sizes, and newer figures have one that older pages know", () => {
  const plain = (name: string, category = "Bebidas") => drawingOf(item({ name, category, parts: [] }), auto, undefined)!
  assert.deepEqual(["Coca 2 L", "Guaraná 1,5l", "Água 500 ml", "Lata 350ml", "Batata 465g", "Halls"].map(contents), [2000, 1500, 500, 350, 465, 0])
  const [two, one, half] = ["Guaraná 2 L", "Guaraná 1 L", "Guaraná 600 ml"].map(n => plain(n).scale); assert.ok(two === 1 && one < two && half < one && half >= .6); assert.equal(plain("Refrigerante").scale, 1)
  assert.ok(plain("Batata pequena 145g").scale < plain("Batata grande 465g").scale)
  assert.deepEqual(["Suco de laranja", "Café", "Açaí 500 ml", "Nuggets", "Onion rings", "Guaravita copo"].map(n => [plain(n).figure, plain(n).shape]), [["cup", "juice"], ["cup", "coffee"], ["cup", "bowl"], ["box", "nuggets"], ["box", "onions"], ["cup", undefined]])
  assert.deepEqual(shapes(drawingOf(item({ name: "Batata com bacon", parts: [part("Batata frita", 1, 30), part("Cheddar", 1, 31, "porção"), part("Bacon", 1, 32, "porção")] }), auto, { figure: "box" })), ["melt", "strips"])
})
test("a topping of a hot dog keeps its place whatever is left out, and add-ons take what is free", () => {
  const look = (name: string) => suggestedLook(name), all = ["Ketchup", "Mostarda", "Maionese", "Milho", "Ervilha", "Tomate", "Cebola", "Pimentão", "Queijo ralado", "Batata palha"].map(look), full = placesOn(all, all), at = (name: string) => full.get(lyingKey(look(name)))
  for (const out of all) { const some = all.filter(p => p !== out), places = placesOn(all, some); for (const p of some) assert.equal(places.get(lyingKey(p)), full.get(lyingKey(p))) }
  assert.deepEqual(["Ketchup", "Mostarda", "Maionese"].map(at), [0, 1, 2], "the light sauce lies over the sausage"); assert.equal(new Set(["Milho", "Ervilha", "Tomate", "Cebola", "Pimentão"].map(at)).size, 5, "nothing hides another")
  const more = [look("Cheddar"), look("Catupiry"), look("Bacon"), { as: "drop", color: "#5a3020" } as const], added = placesOn(all, [...all, ...more]); for (const [key, place] of full) assert.equal(added.get(key), place)
  assert.deepEqual(more.map(p => added.get(lyingKey(p))), [0, 1, 0, 3])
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
  const cheese = { as: "sheet", color: "#ffc629", top: "cover" }, half = { as: "thick", color: "#c9583f", short: true }, one = (id: string) => ({ id, groups: [{ label: "Recheio", options: [{ label: "Meio", price: 0, parts: [], look: [{ ...half, name: "Salsicha" }] }, { label: "Nada", price: 0, parts: [] }] }], extras: [{ label: "Queijo", price: 6, parts: [], look: [cheese] }], drawing: { figure: "stack", color: "#d98e3a", scale: 1, pieces: [{ as: "bread", color: "#d98e3a" }, { ...cheese, name: "Queijo" }, cheese] } })
  const view = { name: "x", items: [one("a"), one("b"), { id: "c", groups: [], extras: [] }] } as unknown as StoreView, sent = JSON.parse(JSON.stringify(fold(view)))
  assert.equal(sent.looks.length, 3); assert.deepEqual(unfold(sent), view); assert.equal(unfold(view), view, "one from before arrives whole")
})
test("a combo is drawn as what it takes, whatever its name says", () => {
  const combo = item({ name: "X-burger + batata + lata", category: "Combos", parts: [], combo: true })
  assert.equal(suggestedFigure(combo, auto).figure, "plate"); assert.equal(suggestedFigure({ ...combo, combo: undefined }, auto).figure, "box")
  assert.equal(drawingOf(combo, auto, { figure: "box" })!.figure, "box", "a manager's choice still wins")
})
test("the drawings of a combo stand close together, inside the picture, with the food in front of the drinks", () => {
  const one = (figure: "stack" | "disc" | "box" | "can" | "hotdog", scale = 1) => ({ figure, scale }), { wide, spots: [fries, can, burger, second] } = together([one("box"), one("can"), one("stack"), one("stack")])
  const middle = (s: typeof can) => s.left + s.width / 2
  assert.ok(middle(burger) < middle(second) && middle(second) < middle(can) && middle(can) < middle(fries))
  assert.ok(burger.depth > second.depth && second.depth > can.depth && fries.depth > can.depth); assert.ok(second.height < burger.height && burger.height === sceneHeight)
  assert.ok(wide < 240 * 3, "narrower than equal columns")
  for (const list of [[one("stack")], [one("disc", .5), one("disc")], [one("hotdog"), one("can", .6)], [one("can", .6), one("box", .6), one("stack")]]) { const scene = together(list)
    assert.equal(scene.spots.length, list.length); for (const s of scene.spots) assert.ok(middle(s) > 0 && middle(s) < scene.wide) }
})
