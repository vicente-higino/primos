import { randomUUID } from "node:crypto"
import { expect, test, type Locator } from "@playwright/test"
import type { Inventory } from "../../src/stock"
import type { Menu } from "../../src/catalog"
import { openView } from "../management"
import { signIn } from "./session"

test("a pizza box is set in Cardápio, stops pickups when it runs out and is taken for a table's leftovers", async ({ page, hasTouch }, info) => {
  const tap = (loc: Locator) => hasTouch ? loc.tap() : loc.click()
  const headers = await signIn(page), box = "Caixa " + info.project.name, name = "Prato " + info.project.name
  const read = async <T>(path: string): Promise<T> => (await page.request.get(path, { headers })).json()
  const stock = async (body: object) => { const r = await page.request.post("/api/inventory", { headers, data: { requestId: randomUUID(), ...body } }); expect(r.ok(), await r.text()).toBe(true) }
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
  const menu = await read<Menu>("/api/menu"), station = menu.items.find(i => i.station !== "Packing")!.station
  const made = await page.request.post("/api/menu", { headers, data: { version: menu.version, product: { name, category: "Testes", station, availability: "active", minutes: null, base: 20, prices: {},
    parts: [{ name: "Base " + info.project.name, amount: 1, unit: "un", station }], groups: [], extras: [], limit: 0, removable: [] } } })
  expect(made.ok(), await made.text()).toBe(true)

  await openView(page, "Cardápio", tap)
  await page.getByLabel("Buscar produto, ingrediente, opção ou preço").fill(name)
  await tap(page.getByRole("button", { name: /^Editar/ }).first())
  const editor = page.getByRole("dialog")
  await tap(editor.getByText(/^Embalagem para levar e entrega/))
  await tap(editor.getByRole("button", { name: "+ Embalagem" }))
  await editor.getByLabel("Embalagem 1", { exact: true }).fill(box)
  await expect(editor.getByText(/entra no cadastro ao publicar/)).toBeVisible()
  expect(await fits()).toBe(true)
  await page.screenshot({ path: info.outputPath("editor.png") })
  await tap(editor.getByRole("button", { name: "Publicar alterações" }))
  await expect(editor).toBeHidden()

  const id = (await read<Inventory>("/api/inventory")).catalog.find(i => i.name === box)!.id
  await stock({ action: "opening", id, quantity: "0", minimum: "2", cost: "2" })

  await openView(page, "Pedidos", tap)
  await tap(page.getByRole("button", { name: "Novo pedido" }).first())
  const sale = page.getByRole("dialog"), type = (label: string) => sale.getByRole("group", { name: "Tipo" }).getByRole("button", { name: label })
  const details = sale.getByRole("button", { name: "Dados", exact: true })
  const search = sale.getByLabel(/Buscar/).first(), product = sale.getByRole("button", { name: "Adicionar " + name })
  await tap(details)
  await tap(type("Levar"))
  if (hasTouch) await tap(sale.getByRole("button", { name: "Cardápio", exact: true }))
  await search.fill(name)
  await expect(product).toBeDisabled()
  await expect(product).toContainText("Sem embalagem")
  await page.screenshot({ path: info.outputPath("sem-embalagem.png") })
  // Eating in goes on. Changing the type afterwards is caught too.
  await tap(details)
  await tap(type("Agora"))
  if (hasTouch) await tap(sale.getByRole("button", { name: "Cardápio", exact: true }))
  await search.fill(name)
  await tap(product)
  await tap(details)
  await tap(type("Levar"))
  await expect(sale.getByRole("alert")).toContainText("Sem embalagem para levar: " + name)
  await tap(type("Agora"))
  await expect(sale.getByRole("alert")).toHaveCount(0)
  const table = "Mesa " + info.project.name
  await sale.getByLabel("Nome ou identificação").fill(table)
  await tap(sale.getByRole("button", { name: "Ver pedido" }))
  await tap(sale.getByRole("button", { name: "Adicionar à fila" }).last())
  await expect(sale).toBeHidden()

  await stock({ action: "add", id, quantity: "3", reason: "Teste" })
  const row = page.getByRole("article").filter({ hasText: table })
  await tap(row.getByRole("button", { name: /^Detalhes do pedido/ }))
  await tap(page.getByRole("button", { name: "Embalar sobras" }))
  const form = page.getByRole("dialog", { name: /^Embalar sobras/ })
  await expect(form.getByRole("button", { name: box })).toHaveAttribute("aria-pressed", "true")
  await tap(form.getByRole("button", { name: "2", exact: true }))
  expect(await fits()).toBe(true)
  await page.screenshot({ path: info.outputPath("sobras.png") })
  await tap(form.getByRole("button", { name: "Registrar" }))
  await expect(form).toBeHidden()
  expect((await read<Inventory>("/api/inventory")).items.find(i => i.id === id)!.onHand).toBe(1)
})
