import { randomUUID } from "node:crypto"
import { expect, test, type Locator, type Page } from "@playwright/test"
import { addDays, forecast, type ForecastItem, type ForecastView, type ServiceCalendar } from "../../src/forecast"
import type { Inventory } from "../../src/stock"
import { session, signIn } from "./session"
import { openSection, openView } from "../management"

const today = "2026-12-22"
const past = (count: number) => Array.from({ length: count }, (_, n) => addDays(today, n - count))
const calendar: ServiceCalendar = { today, served: past(28), first: addDays(today, -28), over: false }
const uses = (typical: number, strong = typical, count = 28) => Object.fromEntries(past(count).map((day, n) => [day, { used: n % 4 ? typical : strong, lost: 0, adjusted: 0 }]))
const base = { reserved: 0, minimum: 0, incoming: 0, coverageDays: null, opened: addDays(today, -40), inRecipes: true, otherUnits: [] }

/** Real ingredient and supplier, so the forms save; their names keep each project apart. */
async function prepare(page: Page, headers: Record<string, string>, name: string) {
  const read = async (): Promise<Inventory> => (await page.request.get("/api/inventory", { headers })).json()
  const send = async (body: object) => {
    const response = await page.request.post("/api/inventory", { headers, data: { requestId: randomUUID(), ...body } })
    expect(response.ok(), await response.text()).toBe(true)
  }
  await send({ action: "opening", name, unit: "g", quantity: "5000", minimum: "0", cost: "0,01" })
  await send({ action: "supplier", name: "Fornecedor " + name, contact: "", active: true })
  return { read, send, id: (await read()).items.find(i => i.name === name)!.id }
}
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)

test("Comprar em breve ranks shortages, explains them and records only what staff confirm", async ({ page, hasTouch }, info) => {
  const tap = (loc: Locator) => hasTouch ? loc.tap() : loc.click()
  const headers = await signIn(page)
  const name = "Queijo previsão " + info.project.name
  const { read, id } = await prepare(page, headers, name)
  const items: ForecastItem[] = [
    { ...base, id: 9001, name: "Alface", unit: "g", onHand: 90000, days: uses(500) },
    { ...base, id: 9002, name: "Bacon", unit: "g", onHand: 1500, reserved: 1900, days: uses(1000) },
    { ...base, id, name, unit: "g", onHand: 5000, days: { ...uses(800, 1600), [addDays(today, -4)]: { used: 40000, lost: 250, adjusted: 0 } } },
    { ...base, id: 9003, name: "Pão", unit: "un", onHand: -3, days: uses(40) },
    { ...base, id: 9004, name: "Molho", unit: "ml", onHand: 200, minimum: 500, opened: addDays(today, -4), days: uses(100, 100, 3) },
    { ...base, id: 9005, name: "Batata", unit: "g", onHand: 90000, days: uses(2000), otherUnits: ["porção"] },
    { ...base, id: 9006, name: "Canudo", unit: "un", onHand: 90, days: {} },
  ]
  let coverage = 7
  // Only the history is invented. Opening, purchase and coverage go to the real API.
  await page.route("**/api/inventory/forecast", async route => {
    const real: ForecastView = await (await route.fetch()).json()
    coverage = real.coverage
    await route.fulfill({ json: { ...real, today, next: today, items: items.map(item => forecast(item, calendar, coverage)), gaps: { untracked: ["Orégano (g)"], withoutRecipe: ["Água"] } } })
  })
  await openView(page, "Gestão", tap)
  await openSection(page, "Hoje", tap)
  const now = page.getByRole("region", { name: "Operação agora" })
  await expect(now).toContainText("Comprar em breve · 2 podem faltar no próximo atendimento")
  await now.scrollIntoViewIfNeeded()
  await page.screenshot({ path: info.outputPath("hoje.png"), fullPage: true })
  await tap(now.getByRole("button", { name: "Ver previsão" }))

  const view = page.getByRole("region", { name: "Comprar em breve" })
  const rows = view.getByRole("article")
  await expect(rows.getByRole("heading")).toHaveText(["Bacon", "Pão", name, "Molho"])
  await expect(rows.nth(0)).toContainText("Faltam 400 g para pedidos aceitos")
  await expect(rows.nth(1)).toContainText("Saldo negativoEstimativa pouco confiávelSaldo físico negativo. Conte o estoque.")
  await expect(rows.nth(1).getByRole("button", { name: "Contar" })).toBeVisible()
  await expect(rows.nth(3)).toContainText("Dados insuficientes · 3 de 7 dias")
  await expect(rows.nth(3)).toContainText("Até o mínimo300 ml")
  const cheese = rows.nth(2)
  await expect(cheese.getByRole("group", { name: "Estoque registrado", exact: true })).toContainText("5 kg")
  await expect(cheese.getByRole("group", { name: "Estimativa", exact: true })).toContainText("≈ 1 kg")
  await tap(cheese.getByText("Como foi calculado"))
  await expect(cheese).toContainText("Dia fora do padrão · 18/12")
  await expect(cheese).toContainText("40,25 kg, contado como 2,4 kg")
  expect(await overflow(page)).toBe(true)
  for (const button of await view.getByRole("button").all()) {
    const box = await button.boundingBox()
    if (box) expect(box.height, await button.innerText()).toBeGreaterThanOrEqual(48)
  }
  await page.screenshot({ path: info.outputPath("comprar.png"), fullPage: true })

  await tap(view.getByRole("button", { name: /^Sem previsão/ }))
  await expect(rows.getByRole("heading")).toHaveText(["Pão", "Molho"])
  await tap(view.getByRole("button", { name: /^Todos/ }))
  await expect(rows).toHaveCount(7)
  await expect(rows.filter({ hasText: "Batata" })).toContainText("Receitas também usam Batata em porção")
  await expect(rows.filter({ hasText: "Canudo" })).toContainText("Sem consumo em 28 dias")
  await page.screenshot({ path: info.outputPath("todos.png"), fullPage: true })
  await tap(view.getByRole("button", { name: /^Comprar ?\d+$/ }))

  // Coverage is saved on the server and changes the suggestion, not the balance.
  const target = view.getByRole("group", { name: "Comprar para", exact: true })
  await tap(target.getByRole("button", { name: "14 dias" }))
  await expect(target.getByRole("button", { name: "14 dias" })).toHaveAttribute("aria-pressed", "true")
  await expect(cheese).toContainText("Sugestão para 14 dias")
  await tap(target.getByRole("button", { name: "7 dias" }))
  await expect(cheese).toContainText("Sugestão para 7 dias")

  // The suggestion fills the usual form. Leaving it records nothing.
  const before = await read()
  await tap(cheese.getByRole("button", { name: "Registrar compra" }))
  const dialog = page.getByRole("dialog")
  const quantity = dialog.getByRole("textbox", { name: /^Quantidade/ })
  await expect(quantity).not.toHaveValue("")
  await tap(dialog.getByRole("button", { name: "Voltar" }))
  expect((await read()).purchases.length).toBe(before.purchases.length)
  await tap(cheese.getByRole("button", { name: "Registrar compra" }))
  await dialog.getByRole("combobox", { name: "Fornecedor" }).selectOption({ label: "Fornecedor " + name })
  await dialog.getByRole("textbox", { name: "Total da compra (R$)" }).fill("80")
  await tap(dialog.getByRole("button", { name: "Salvar" }))
  await expect(dialog).toBeHidden()
  const after = await read()
  expect(after.purchases.length).toBe(before.purchases.length + 1)
  expect(after.items.find(i => i.id === id)!.onHand).toBe(5000)
  // A refresh may still be on its way when the page closes.
  await page.unrouteAll({ behavior: "ignoreErrors" })
})

test("the forecast needs stock.manage and shows a new ingredient without an estimate", async ({ page, hasTouch }, info) => {
  const tap = (loc: Locator) => hasTouch ? loc.tap() : loc.click()
  const headers = await signIn(page)
  const { id } = await prepare(page, headers, "Farinha previsão " + info.project.name)
  const view: ForecastView = await (await page.request.get("/api/inventory/forecast", { headers })).json()
  expect(view.items.find(i => i.id === id)).toMatchObject({ state: "insufficient", projection: null, purchase: null, available: 5000 })
  expect(JSON.stringify(view)).not.toMatch(/customer|Teste/)
  const refused = await page.request.get("/api/inventory/forecast", { headers: { authorization: headers.authorization } })
  expect(refused.status()).toBeGreaterThanOrEqual(400)
  const cook = await (await page.request.post("/api/session", { data: { login: "cook", secret: session.cook } })).json()
  const denied = await page.request.get("/api/inventory/forecast", { headers: { authorization: "Bearer " + cook.deviceToken, "x-staff-session": cook.token } })
  expect(denied.status()).toBe(403)
  for (const body of [{ action: "coverage", requestId: randomUUID(), days: 5 }, { action: "coverage", requestId: randomUUID(), days: null }])
    expect((await page.request.post("/api/inventory", { headers, data: body })).ok()).toBe(false)

  await openView(page, "Estoque", tap)
  await expect(page.getByRole("button", { name: "Saldos", exact: true })).toHaveAttribute("aria-pressed", "true")
  await tap(page.getByRole("button", { name: "Comprar em breve", exact: true }))
  await tap(page.getByRole("button", { name: /^Sem previsão/ }))
  await expect(page.getByRole("article").filter({ hasText: "Farinha previsão " + info.project.name })).toContainText("Dados insuficientes")
  await page.route("**/api/inventory/forecast", route => route.abort())
  await page.reload()
  await tap(page.getByRole("button", { name: "Comprar em breve", exact: true }))
  await expect(page.getByText("Não foi possível calcular a previsão.")).toBeVisible()
})
