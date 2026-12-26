import { randomUUID } from "node:crypto"
import { expect, test, type Locator, type Page } from "@playwright/test"
import { addDays } from "../../src/forecast"
import { financialDate } from "../../src/finance"
import type { Inventory } from "../../src/stock"
import { openView } from "../management"
import { session, signIn } from "./session"

const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
async function prepare(page: Page) {
  const headers = await signIn(page)
  const read = async (): Promise<Inventory> => (await page.request.get("/api/inventory", { headers })).json()
  const send = async (body: object) => { const r = await page.request.post("/api/inventory", { headers, data: { requestId: randomUUID(), ...body } }); expect(r.ok(), await r.text()).toBe(true) }
  const of = async (name: string) => (await read()).items.find(i => i.name === name)!
  return { headers, read, send, of }
}

test("a full count in kg is saved as it goes, reviewed and applied", async ({ page, hasTouch }, info) => {
  const tap = (loc: Locator) => hasTouch ? loc.tap() : loc.click()
  const { send, of } = await prepare(page), tag = " contagem " + info.project.name
  const flour = "Farinha" + tag, cans = "Lata" + tag
  await send({ action: "opening", name: flour, unit: "g", quantity: "25000", minimum: "0", cost: "0,005" })
  await send({ action: "opening", name: cans, unit: "un", quantity: "24", minimum: "0", cost: "3" })
  await openView(page, "Estoque", tap)
  await tap(page.getByRole("button", { name: "Contagem", exact: true }))
  // The other project may have left one open: they share a database, and one count is open at a time.
  const begin = page.getByRole("button", { name: "Começar contagem" }), title = page.getByRole("heading", { name: /^Contagem #/ })
  await expect(begin.or(title)).toBeVisible()
  if (await begin.isVisible()) await tap(begin)
  await page.getByRole("searchbox", { name: "Buscar ingrediente" }).or(page.getByLabel("Buscar ingrediente")).first().fill(tag.trim())
  await tap(page.getByRole("button", { name: "kg e L" }))
  await page.getByLabel(`Quantidade de ${flour} em kg`).fill("23,5")
  await page.keyboard.press("Enter")
  await expect(page.getByLabel(`Quantidade de ${cans} em un`)).toBeFocused()
  await page.getByLabel(`Quantidade de ${cans} em un`).fill("24")
  await expect(page.getByRole("listitem").filter({ hasText: flour })).toContainText("Contado")
  expect(await fits(page)).toBe(true)
  await page.screenshot({ path: info.outputPath("contagem.png") })
  await tap(page.getByRole("button", { name: "Conferir diferenças" }))
  await expect(page.getByText("Contado 23,5 kg · previsto 25 kg")).toBeVisible()
  await expect(page.getByText("-1,5 kg")).toBeVisible()
  expect((await of(flour)).onHand).toBe(25000)
  expect(await fits(page)).toBe(true)
  await page.screenshot({ path: info.outputPath("conferir.png") })
  await tap(page.getByRole("button", { name: "Aplicar contagem" }))
  await expect(page.getByText("Contagem aplicada.")).toBeVisible()
  expect([(await of(flour)).onHand, (await of(cans)).onHand]).toEqual([23500, 24])
})

test("the shopping list fills one purchase in the supplier's packs", async ({ page, hasTouch }, info) => {
  const tap = (loc: Locator) => hasTouch ? loc.tap() : loc.click()
  const { headers, send, of, read } = await prepare(page), tag = " lista " + info.project.name
  const cans = "Lata" + tag, flour = "Farinha" + tag, seller = "Distribuidora" + tag
  await send({ action: "opening", name: cans, unit: "un", quantity: "10", minimum: "40", cost: "3" })
  await send({ action: "opening", name: flour, unit: "g", quantity: "0", minimum: "5000", cost: "0,005" })
  const fields = { name: seller, legalName: "", document: "", contact: "", phone: "", whatsapp: "", email: "", address: "", termDays: [], leadDays: 2, minimumCents: null, notes: "", active: true }
  const saved = await page.request.post("/api/financial", { headers, data: { action: "supplier", requestId: randomUUID(), fields, items: [
    { ingredientId: (await of(cans)).id, reference: "", unit: "Caixa", perPack: "24" }, { ingredientId: (await of(flour)).id, reference: "", unit: "Quilograma", perPack: "1000" }] } })
  expect(saved.ok(), await saved.text()).toBe(true)
  await openView(page, "Estoque", tap)
  await tap(page.getByRole("button", { name: "Comprar em breve", exact: true }))
  await tap(page.getByRole("button", { name: /^Por fornecedor/ }))
  const card = page.getByRole("article", { name: seller })
  await expect(card).toContainText("Entrega em 2 dias")
  await expect(card).toContainText("2 caixas de 24 · 48 un")
  await expect(card).toContainText("5 kg")
  expect(await fits(page)).toBe(true)
  await card.scrollIntoViewIfNeeded()
  await page.screenshot({ path: info.outputPath("lista.png") })
  await tap(card.getByRole("button", { name: "Montar compra" }))
  const dialog = page.getByRole("dialog")
  await expect(dialog.getByRole("combobox", { name: "Fornecedor" }).locator("option:checked")).toHaveText(seller)
  // Both are below the minimum, so they are listed by name: flour first.
  await expect(dialog.getByRole("textbox", { name: "Quantidade" }).nth(0)).toHaveValue("5")
  await expect(dialog.getByRole("textbox", { name: "Quantidade" }).nth(1)).toHaveValue("2")
  await expect(dialog.getByRole("group", { name: "Item 2" }).getByRole("textbox", { name: "un em cada" })).toHaveValue("24")
  await dialog.getByRole("textbox", { name: "Total (R$)" }).nth(0).fill("30")
  await dialog.getByRole("textbox", { name: "Total (R$)" }).nth(1).fill("150")
  await tap(dialog.getByRole("button", { name: "Salvar compra" }))
  await tap(page.getByRole("button", { name: "Confirmar pedido" }))
  await expect(page.getByText("A receber · " + seller)).toBeVisible()
  const id = (await of(cans)).id
  expect((await read()).purchases.find(p => p.ingredientId === id)).toMatchObject({ quantity: 48, total: 150, received: 0 })
})

test("who only manages the stock keeps suppliers and the short purchase form", async ({ page, hasTouch }, info) => {
  const tap = (loc: Locator) => hasTouch ? loc.tap() : loc.click()
  const { headers, send } = await prepare(page), tag = " simples " + info.project.name, password = "uma-senha-bem-comprida" + tag
  const manage = async (data: object) => { const r = await page.request.post("/api/manager", { headers, data }); expect(r.ok(), await r.text()).toBe(true) }
  await send({ action: "opening", name: "Lata" + tag, unit: "un", quantity: "10", minimum: "0", cost: "3" })
  await send({ action: "supplier", name: "Mercado" + tag, contact: "", active: true })
  await manage({ action: "createRole", name: "Estoquista" + tag, permissions: ["orders.view", "stock.manage"] })
  const { roles } = await (await page.request.get("/api/manager", { headers })).json()
  const login = "estoquista." + info.project.name
  await manage({ action: "add", login, roleId: roles.find((r: { name: string }) => r.name === "Estoquista" + tag).id, password })
  const entered = await (await page.request.post("/api/session", { headers: { authorization: headers.authorization }, data: { login, secret: password } })).json()
  await page.evaluate(([device, staff]) => { if (device) localStorage.setItem("primos-device-token-v1", device); localStorage.setItem("primos-staff", staff) }, [entered.deviceToken ?? "", entered.token])
  await page.reload()
  await openView(page, "Estoque", tap)
  await tap(page.getByRole("button", { name: "Fornecedores", exact: true }))
  await expect(page.getByRole("article").filter({ hasText: "Mercado" + tag })).toBeVisible()
  await tap(page.getByRole("button", { name: "Compras", exact: true }))
  await tap(page.getByRole("button", { name: "Nova compra" }))
  const dialog = page.getByRole("dialog")
  await dialog.getByRole("combobox", { name: "Fornecedor" }).selectOption({ label: "Mercado" + tag })
  await dialog.getByRole("combobox", { name: "Ingrediente" }).selectOption({ label: "Lata" + tag + " · un" })
  await dialog.getByRole("textbox", { name: "Quantidade (un)" }).fill("12")
  await dialog.getByRole("textbox", { name: "Total da compra (R$)" }).fill("36")
  await tap(dialog.getByRole("button", { name: "Salvar" }))
  await expect(dialog).toBeHidden()
  await expect(page.getByRole("article").filter({ hasText: "Lata" + tag })).toContainText("Faltam 12")
})

test("an optional date warns before goods expire, and can be corrected", async ({ page, hasTouch }, info) => {
  const tap = (loc: Locator) => hasTouch ? loc.tap() : loc.click()
  await prepare(page)
  const name = "Presunto validade " + info.project.name, today = financialDate(Date.now())
  await openView(page, "Estoque", tap)
  await tap(page.getByRole("button", { name: "Novo ingrediente" }))
  const dialog = page.getByRole("dialog")
  await dialog.getByRole("textbox", { name: "Nome do ingrediente" }).fill(name)
  await tap(dialog.getByRole("group", { name: "Unidade" }).getByRole("button", { name: "g", exact: true }))
  await tap(dialog.getByRole("button", { name: "kg", exact: true }))
  await expect(dialog.getByRole("button", { name: "kg", exact: true })).toHaveAttribute("aria-pressed", "true")
  await expect(dialog.getByRole("group", { name: "Digitar em" }).getByRole("button", { name: "g", exact: true })).toHaveAttribute("aria-pressed", "false")
  await dialog.getByRole("textbox", { name: "Saldo inicial (kg)" }).fill("2,5")
  await dialog.getByRole("textbox", { name: "Custo por kg (R$)" }).fill("32")
  await dialog.getByLabel("Validade (opcional)").fill(addDays(today, 2))
  await page.screenshot({ path: info.outputPath("novo.png") })
  await tap(dialog.getByRole("button", { name: "Salvar" }))
  await expect(dialog).toBeHidden()
  await tap(page.getByRole("button", { name: /^Vencendo/ }))
  const row = page.getByRole("article").filter({ hasText: name })
  await expect(row).toContainText("R$ 32,00/kg")
  await expect(row).toContainText("Vence em 2 dias · cerca de 2,5 kg")
  expect(await fits(page)).toBe(true)
  await page.screenshot({ path: info.outputPath("vencendo.png") })
  await tap(row.getByText("Mais", { exact: true }))
  await tap(row.getByRole("button", { name: "Validades" }))
  await dialog.getByLabel(/^Cerca de 2,5 kg/).fill(addDays(today, 30))
  await tap(dialog.getByRole("button", { name: "Salvar" }))
  await expect(dialog).toBeHidden()
  await expect(row).toBeHidden()
})

test("a cook records a loss from Cozinha without seeing costs", async ({ page, hasTouch }, info) => {
  const tap = (loc: Locator) => hasTouch ? loc.tap() : loc.click()
  const reply = await page.request.post("/api/session", { data: { login: session.login, secret: session.secret } }), boss = await reply.json()
  const headers = { authorization: "Bearer " + boss.deviceToken, "x-staff-session": boss.token }, name = "Bacon perda " + info.project.name
  const added = await page.request.post("/api/inventory", { headers, data: { action: "opening", requestId: randomUUID(), name, unit: "g", quantity: "2000", minimum: "0", cost: "0,05" } })
  expect(added.ok(), await added.text()).toBe(true)
  await page.goto("/")
  await page.getByLabel("Usuário").fill("cook")
  await page.getByLabel("Senha", { exact: true }).fill(session.cook)
  await tap(page.getByRole("button", { name: "Entrar", exact: true }))
  await tap(page.getByRole("button", { name: "Perdas", exact: true }))
  const dialog = page.getByRole("dialog")
  await dialog.getByLabel("Buscar ingrediente").fill("bacon perda")
  await tap(dialog.getByRole("button", { name: new RegExp("^" + name) }))
  await dialog.getByRole("textbox", { name: "Quantidade (g)" }).fill("300")
  await tap(dialog.getByRole("button", { name: "Registrar perda" }))
  await expect(dialog).toContainText("Escolha o motivo.")
  await tap(dialog.getByRole("button", { name: "Queimou" }))
  await expect(dialog.getByRole("status")).toHaveText("Fica 1,7 kg")
  await expect(dialog).not.toContainText("R$")
  for (const button of await dialog.getByRole("button").all()) expect((await button.boundingBox())!.height, await button.innerText()).toBeGreaterThanOrEqual(48)
  await page.screenshot({ path: info.outputPath("perda.png") })
  await tap(dialog.getByRole("button", { name: "Registrar perda" }))
  await expect(dialog).toContainText("Perda de " + name + " registrada.")
  const { items }: Inventory = await (await page.request.get("/api/inventory", { headers })).json()
  expect(items.find(i => i.name === name)!.onHand).toBe(1700)
})
