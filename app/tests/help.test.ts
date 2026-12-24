import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import test from "node:test"
import { listFeatures, viewPaths, type View } from "../src/features.ts"
import { findGuides, guides, guidesAt, openGuides } from "../src/help/guides.ts"
import { accessFrom, permissionList, type Permission } from "../src/permissions.ts"

const views = (...names: View[]) => names.map(view => ({ view, label: view }))
const everywhere = views(...Object.keys(viewPaths) as View[])
const open = (names: View[], granted: readonly Permission[], account = true) => openGuides(views(...names), accessFrom(granted), account).map(g => g.id)
const all = accessFrom(permissionList)

const folder = new URL("../src/", import.meta.url)
const files = readdirSync(folder, { recursive: true, encoding: "utf8" }).map(name => name.replaceAll("\\", "/")).filter(name => /\.tsx?$/.test(name) && !name.startsWith("help/"))
const source = files.map(name => readFileSync(new URL(name, folder), "utf8")).join("\n")

test("every guide belongs to a place that exists", () => {
  const places = new Set([...listFeatures(everywhere, all).map(f => f.id), "account"])
  for (const guide of guides) for (const id of guide.at) assert.ok(places.has(id), `${guide.id}: ${id}`)
  assert.equal(new Set(guides.map(g => g.id)).size, guides.length)
  assert.equal(openGuides(everywhere, all, true).length, guides.length)
})

test("every button and field a guide names is on some screen", () => {
  for (const guide of guides) for (const text of [...guide.steps, guide.wrong ?? ""]) {
    const parts = text.split("**")
    assert.equal(parts.length % 2, 1, `${guide.id}: unbalanced ** in "${text}"`)
    for (const name of parts.filter((_, i) => i % 2)) for (const label of name.split(" → ")) {
      const literal = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
      assert.match(source, new RegExp(`["'\`>\\s]${literal}\\s*["'\`<{:]`), `${guide.id}: "${label}"`)
    }
  }
})

test("guides stay short", () => {
  for (const guide of guides) {
    assert.ok(guide.steps.length >= 3 && guide.steps.length <= 6, guide.id)
    assert.ok(guide.steps.every(step => step.length <= 200), guide.id)
  }
})

test("offers only what the person can do and open", () => {
  assert.deepEqual(open(["courier"], ["delivery.own"]), ["courier-deliver", "courier-offline", "password"])
  assert.deepEqual(open(["kitchen"], ["kitchen.view", "kitchen.advance"]), ["prepare", "password"])
  // A fixed kitchen screen has nobody signed in.
  assert.deepEqual(open(["kitchen"], ["kitchen.view", "kitchen.advance", "ingredients.availability", "stock.produce"], false), ["prepare", "out-of-ingredient", "batch"])
  const attendant = open(["orders", "kitchen", "delivery"], ["orders.view", "orders.create", "orders.editOpen", "delivery.dispatch"])
  assert.ok(attendant.includes("new-order") && attendant.includes("dispatch"))
  assert.ok(!attendant.includes("close-shift") && !attendant.includes("add-staff") && !attendant.includes("receive"))
  // A permission without the screen offers nothing: Caixa on a fixed terminal has no Gestão.
  assert.ok(!openGuides(views("cash"), all, true).some(g => ["add-staff", "stock-count", "dispatch"].includes(g.id)))
})

test("puts the guides of the place first", () => {
  const list = openGuides(everywhere, all, true), at = (place: string) => guidesAt(list, place).map(g => g.id)
  assert.equal(at("stock/Contagem")[0], "stock-count")
  assert.deepEqual(at("manager/Dados"), ["backup"])
  assert.deepEqual(at("manager/Tempos"), [])
  assert.ok(at("manager").includes("add-staff") && at("manager").includes("backup"))
  assert.equal(at("stock/Compras")[0], "stock-receive")
  assert.ok(at("delivery/Para acerto").includes("settle") && at("delivery/Para acerto").includes("dispatch"))
  // What begins in the Caixa comes before what it shares with Pedidos.
  assert.equal(at("cash")[0], "open-shift")
  assert.ok(at("cash").indexOf("new-order") > at("cash").indexOf("close-shift"))
})

test("finds by title, other names and steps, ignoring accents", () => {
  const list = openGuides(everywhere, all, true), first = (query: string) => findGuides(list, query)[0]?.id
  assert.equal(first("fechar caixa"), "close-shift")
  assert.equal(first("sangria"), "cash-movement")
  assert.equal(first("inventario"), "stock-count")
  assert.equal(first("pendrive"), "backup")
  assert.equal(first("prévia do preço"), "change-price")
  assert.deepEqual(findGuides(list, "xyzxyz"), [])
})
