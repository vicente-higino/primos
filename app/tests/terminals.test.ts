import assert from "node:assert/strict"
import test from "node:test"
import { canSignIn } from "../src/terminals.ts"
import { canReceive } from "../src/staff.ts"
import { permissionList } from "../src/permissions.ts"
import { terminalAllows, kioskMenu } from "../server/terminals.ts"
import type { MenuItem } from "../src/catalog.ts"
import { prepare } from "../src/recipes.ts"

test("dedicated devices narrow staff permissions even for managers", () => {
  const attendant = { permissions: ["orders.view", "orders.create", "orders.editOpen", "delivery.dispatch"] as const }
  const cashier = { permissions: [...attendant.permissions, "cash.operate"] as const }
  const kitchen = { permissions: ["kitchen.view", "kitchen.advance"] as const }
  const all = { permissions: permissionList }
  assert.equal(canSignIn("Cashier", { permissions: [...attendant.permissions] }), false)
  assert.equal(canSignIn("Cashier", { permissions: [...cashier.permissions] }), true)
  assert.equal(canSignIn("Delivery", { permissions: [...attendant.permissions] }), true)
  assert.equal(canSignIn("Delivery", { permissions: [...kitchen.permissions] }), false)
  assert.equal(canSignIn("Cashier", { permissions: ["cash.operate"] }), false)
  assert.equal(canSignIn("Delivery", { permissions: ["orders.create", "delivery.dispatch"] }), false)
  assert.equal(canSignIn("Kiosk", all), false)
  for (const terminal of ["Cashier", "Delivery", "Kiosk"] as const) {
    assert.equal(terminalAllows(terminal, "POST", "/api/orders"), true)
    assert.equal(terminalAllows(terminal, "POST", "/api/corrections"), terminal !== "Kiosk")
    assert.equal(terminalAllows(terminal, "GET", "/api/approvers"), terminal !== "Kiosk")
    assert.equal(terminalAllows(terminal, "GET", "/api/menu/frequent"), terminal !== "Kiosk")
    assert.equal(terminalAllows(terminal, "POST", "/api/menu/shortcuts"), false)
    assert.equal(terminalAllows(terminal, "POST", "/api/customers"), terminal !== "Kiosk")
    assert.equal(terminalAllows(terminal, "GET", "/api/customers/12/orders"), terminal !== "Kiosk")
    assert.equal(terminalAllows(terminal, "GET", "/api/customers/12"), false)
    assert.equal(terminalAllows(terminal, "POST", "/api/customers/12/orders"), false)
    assert.equal(terminalAllows(terminal, "POST", "/api/cash"), terminal !== "Kiosk")
    assert.equal(terminalAllows(terminal, "GET", "/api/cash/machine-modes"), terminal !== "Kiosk")
    assert.equal(terminalAllows(terminal, "POST", "/api/cash/machine-modes"), false)
    assert.equal(terminalAllows(terminal, "GET", "/api/cash/machines"), terminal !== "Kiosk")
    assert.equal(terminalAllows(terminal, "POST", "/api/cash/machines"), terminal !== "Kiosk")
    assert.equal(terminalAllows(terminal, "POST", "/api/cash/machines/charge"), terminal !== "Kiosk")
    assert.equal(terminalAllows(terminal, "POST", "/api/payments/machines"), false)
    assert.equal(terminalAllows(terminal, "GET", "/api/cash/history"), terminal === "Cashier")
    assert.equal(terminalAllows(terminal, "GET", "/api/cash/receipts/12/items"), terminal === "Cashier")
    assert.equal(terminalAllows(terminal, "GET", "/api/cash/receipts/12/items/x"), false)
    assert.equal(terminalAllows(terminal, "POST", "/api/cash/receipts/12/items"), false)
    assert.equal(terminalAllows(terminal, "POST", "/api/delivery"), terminal === "Delivery")
    assert.equal(terminalAllows(terminal, "GET", "/api/orders"), terminal !== "Kiosk")
    assert.equal(terminalAllows(terminal, "GET", "/api/orders/history"), terminal !== "Kiosk")
    assert.equal(terminalAllows(terminal, "POST", "/api/orders/search"), terminal !== "Kiosk")
    // The route leaves the Delivery screen only Pronto, on deliveries (paper-kitchen.integration.ts).
    assert.equal(terminalAllows(terminal, "PATCH", "/api/orders/1/status"), terminal !== "Kiosk")
    for (const [method, path] of [["GET", ""], ["PUT", "/a"], ["DELETE", "/a"], ["POST", "/a/open"]])
      assert.equal(terminalAllows(terminal, method, "/api/drafts" + path), terminal !== "Kiosk")
    assert.equal(terminalAllows(terminal, "GET", "/api/manager"), false)
    assert.equal(terminalAllows(terminal, "POST", "/api/menu"), false)
    assert.equal(terminalAllows(terminal, "PATCH", "/api/orders/1/stations/Grill"), false)
  }
})

test("kiosk menu preserves options and kiosk prices without disclosing internal routing or unavailable items", () => {
  const item: MenuItem = {
    id: "a", name: "Teste", category: "Lanches", station: "Grill", routes: ["Fryer"],
    parts: [{ name: "Cebola", amount: 50, unit: "g", station: "Grill" }],
    base: 15, prices: { Kiosk: 18, iFood: 20 }, minutes: 15, availability: "active",
    removable: ["Cebola"], groups: [], limit: 2, extras: [{ label: "Queijo", station: "Grill", price: 2, parts: [] }],
  }
  const menu = kioskMenu([item, { ...item, id: "b", availability: "soldOut" },
    { ...item, id: "c", components: [{ productId: "b", quantity: 1 }] }])
  assert.equal(menu.length, 1)
  assert.doesNotMatch(JSON.stringify(menu), /Grill|Fryer|iFood|50/)
  assert.equal(prepare(menu[0], { "-Cebola": "remove", "+Queijo": "2" }).price, 22)
  assert.equal(item.base, 15)
})

test("the Delivery screen lets any cash operator receive into the open drawer", () => {
  const role = { id: 2, name: "Caixa" }
  const cashier = { login: "b", role, permissions: ["orders.view", "cash.operate"] as const }
  const attendant = { login: "c", role, permissions: ["orders.view", "orders.create"] as const }
  const staff = (p: typeof cashier | typeof attendant) => ({ ...p, permissions: [...p.permissions] })
  assert.equal(canReceive(staff(cashier), "a", null), false)
  assert.equal(canReceive(staff(cashier), "a", "Cashier"), false)
  assert.equal(canReceive(staff(cashier), "a", "Delivery"), true)
  assert.equal(canReceive(staff(cashier), "b", null), true)
  assert.equal(canReceive(staff(attendant), "a", "Delivery"), false)
})
