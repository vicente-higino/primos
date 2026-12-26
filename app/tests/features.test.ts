import assert from "node:assert/strict"
import test from "node:test"
import { findFeatures, listFeatures, viewPaths, type View } from "../src/features.ts"
import { accessFrom, permissionList, type Permission } from "../src/permissions.ts"

const label: Partial<Record<View, string>> = { orders: "Pedidos", delivery: "Entregas", cash: "Caixa", menu: "Cardápio", stock: "Estoque", finance: "Financeiro", customers: "Clientes", promotions: "Promoções", manager: "Gestão" }
const views = (...names: View[]) => names.map(view => ({ view, label: label[view]! }))
const list = (names: View[], granted: readonly Permission[] = permissionList) => listFeatures(views(...names), accessFrom(granted))
const everything = list(["orders", "delivery", "cash", "menu", "stock", "finance", "customers", "promotions", "manager"])
const first = (query: string) => findFeatures(everything, query)[0]?.id

test("offers only what the role opens", () => {
  assert.equal(first("saúde do sistema"), "manager/Diagnóstico")
  const ids = list(["manager"], ["printers.manage"]).map(f => f.id)
  assert.deepEqual(ids, ["manager", "manager/Impressoras", "manager/Diagnóstico"])
  const finance = list(["finance"], ["finance.view"]).map(f => f.id)
  assert.ok(finance.includes("finance/pay") && !finance.includes("finance/staff") && !finance.includes("finance/result"))
  assert.ok(!list(["delivery"], ["orders.view"]).some(f => f.tab === "Áreas"))
  // Sections of a screen that is not in the menu are never offered.
  assert.ok(list(["orders"]).every(f => f.view === "orders"))
})

test("every feature is distinct and has an address", () => {
  assert.equal(new Set(everything.map(f => f.id)).size, everything.length)
  const seen = everything.map(f => f.trail + "/" + f.label)
  assert.equal(new Set(seen).size, seen.length)
  assert.ok(everything.every(f => f.view in viewPaths))
})

test("finds by name, place and other names, ignoring accents and order", () => {
  assert.equal(first("impressoras"), "manager/Impressoras")
  assert.equal(first("funcoes"), "manager/Funções")
  assert.equal(first("pagar contas"), "finance/pay")
  assert.equal(first("backup"), "manager/Dados")
  assert.equal(first("senha"), "manager/Equipe")
  assert.equal(first("salário"), "finance/staff")
  assert.equal(first("lgpd"), "customers/contact")
  assert.equal(first("entregadores"), "delivery/Entregadores")
  assert.equal(first("motoboys"), "delivery/Entregadores")
  assert.equal(first("horarios loja"), "manager/store/hours")
  assert.equal(first("mercado pago"), "manager/integrations/mercado-pago")
  assert.equal(first("cloudflare"), "manager/Integrações")
  assert.deepEqual(findFeatures(everything, "xyzxyz"), [])
})

test("puts the closest name first and starts with the screens", () => {
  assert.equal(first("estoque"), "stock")
  assert.equal(first("caixa"), "cash")
  assert.ok(findFeatures(everything, "caixa").some(f => f.id === "finance/flow"))
  assert.deepEqual(findFeatures(everything, " ").map(f => f.view), ["orders", "delivery", "cash", "menu", "stock", "finance", "customers", "promotions", "manager"])
})
