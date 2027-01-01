import { expect, test, type Locator, type Page } from "@playwright/test"
import { randomUUID } from "node:crypto"
import type { RestaurantOrder } from "../../src/domain"
import type { Inventory } from "../../src/stock"
import { uncovered } from "./reach"
import { menuVersion, session, signIn } from "./session"
import { openView } from "../management"

const button = (scope: Page | Locator, name: string | RegExp) => scope.getByRole("button", { name, exact: true })
const landscape = { width: 740, height: 360 }

test("Estoque records a movement on a landscape phone", async ({ page, hasTouch }, info) => {
  const headers = await signIn(page)
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click()
  const name = "Ingrediente Fictício " + info.project.name
  const stock = async (): Promise<Inventory> => (await page.request.get("/api/inventory", { headers })).json()
  const added = await page.request.post("/api/inventory", { headers, data: { action: "opening", requestId: randomUUID(),
    name, unit: "un", quantity: "10", cost: "1,5", minimum: "1" } })
  expect(added.ok()).toBe(true)
  await page.setViewportSize(landscape)
  await openView(page, "Estoque", tap)
  const row = page.getByRole("article").filter({ hasText: name })
  await expect(row).toContainText("R$ 1,50/un")
  await tap(button(row, "Movimentar"))
  const dialog = page.getByRole("dialog")
  await uncovered(button(dialog, "Voltar"))
  await uncovered(button(dialog, "Salvar"))
  const operation = dialog.getByRole("group", { name: "Operação" })
  await expect(button(operation, "Desperdício")).toHaveAttribute("aria-pressed", "true")
  await tap(button(operation, "Ajuste de entrada"))
  await dialog.getByLabel("Quantidade (un)").fill("5")
  await tap(button(dialog, "Achado na contagem"))
  await expect(dialog.getByLabel("Motivo ou observação", { exact: true })).toHaveValue("Achado na contagem")
  await uncovered(button(dialog, "Salvar"))
  await page.screenshot({ path: info.outputPath("movement.png") })
  await tap(button(dialog, "Salvar"))
  await expect(dialog).toHaveCount(0)
  expect((await stock()).items.find(item => item.name === name)?.onHand).toBe(15)
})

test("Clientes keeps the keyboard's place between steps", async ({ page }, info) => {
  const headers = await signIn(page)
  const name = "Cliente Fictício de Nome Comprido " + info.project.name
  const saved = await page.request.post("/api/customers", { headers, data: { action: "save", profile: { name,
    phone: info.project.name === "phone" ? "21977770021" : "21977770022", addresses: [{ label: "Casa", address: "Rua Fictícia, 20", reference: "" }] } } })
  expect(saved.ok()).toBe(true)
  const press = async (target: Locator) => { await target.focus(); await page.keyboard.press("Enter") }
  await press(button(page, "Buscar cliente"))
  const dialog = page.getByRole("dialog")
  await dialog.getByLabel("Buscar por nome ou telefone").fill(name)
  await press(dialog.getByRole("button", { name: new RegExp(name) }))
  await expect(dialog.getByRole("heading", { name })).toBeFocused()
  // One line of text: a long name must not squeeze the button until its label breaks.
  expect(await button(dialog, "Fechar").evaluate(element => element.getBoundingClientRect().height)).toBeLessThan(50)
  await press(button(dialog, "Editar cadastro"))
  await expect(dialog.getByRole("heading", { name: "Editar cadastro" })).toBeFocused()
  await press(button(dialog, "Voltar"))
  await expect(dialog.getByRole("heading", { name })).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(button(page, "Buscar cliente")).toBeFocused()
})

test("Address results stay in view above the action bar", async ({ page, hasTouch }, info) => {
  await signIn(page)
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click()
  // The map bundle is not in Git, so answer the local index here.
  const street = { id: 1, street: "Rua Fictícia", district: "Jardim América", city: "Rio de Janeiro", number: "", point: { lat: -22.81, lng: -43.32 } }
  await page.route("**/api/addresses", route => route.fulfill({ json: route.request().postDataJSON().action === "search"
    ? [street, { ...street, id: 2, district: "Irajá" }] : [] }))
  // About what a phone has left with the on-screen keyboard open.
  await page.setViewportSize({ width: 375, height: 420 })
  await tap(button(page, "Entregas"))
  await tap(button(page, "Nova entrega"))
  const dialog = page.getByRole("dialog")
  const address = dialog.getByLabel("Endereço", { exact: true })
  await address.focus()
  await page.keyboard.type("rua ficticia")
  const first = dialog.getByRole("button", { name: /Rua Fictícia.*Jardim América/ })
  await uncovered(first)
  await uncovered(address)
  await page.screenshot({ path: info.outputPath("results.png") })
  await tap(first)
  await expect(dialog.getByLabel("Número", { exact: true })).toBeFocused()
})

test("Reviewing a correction keeps its actions reachable on a landscape phone", async ({ page, hasTouch }, info) => {
  const headers = await signIn(page)
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click()
  const now = new Date().toISOString(), customer = "Correção Fictícia " + info.project.name
  const created = await page.request.post("/api/orders", { headers, data: { ...session.draft, menuVersion: await menuVersion(page, headers), id: randomUUID(), customer, createdAt: now, promisedAt: now,
    lines: session.draft.lines.map(line => ({ ...line, id: randomUUID() })) } })
  expect(created.ok(), await created.text()).toBe(true)
  const list = async () => (await (await page.request.get("/api/orders", { headers })).json() as typeof session.draft[]).find(order => order.customer === customer)!
  const { number, total } = await list()
  await page.setViewportSize(landscape)
  await tap(button(page, "Detalhes do pedido " + number))
  const dialog = page.getByRole("dialog")
  await tap(button(dialog, "Editar pedido"))
  await tap(button(dialog, "Aumentar " + session.draft.lines[0].name))
  await tap(button(dialog, "Revisar correção"))
  await expect(dialog.getByRole("heading", { name: "Editar pedido #" + number })).toBeFocused()
  await uncovered(button(dialog, "Voltar"))
  const reason = dialog.getByLabel("Motivo", { exact: true })
  await reason.focus()
  await uncovered(reason)
  await reason.fill("Mais um")
  await uncovered(button(dialog, "Salvar correção"))
  await page.screenshot({ path: info.outputPath("review.png") })
  await tap(button(dialog, "Salvar correção"))
  await expect(dialog.getByRole("heading", { name: "Editar pedido #" + number })).toHaveCount(0)
  expect((await list()).total).toBe(total * 2)
})

test("A refund keeps its actions reachable on a landscape phone", async ({ page, hasTouch }, info) => {
  const headers = await signIn(page)
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click()
  const send = async (method: "post" | "patch", url: string, data: object) => {
    const response = await page.request[method](url, { headers, data })
    expect(response.ok(), await response.text()).toBe(true)
    return response.json()
  }
  const now = new Date().toISOString()
  const order: RestaurantOrder = await send("post", "/api/orders", { ...session.draft, menuVersion: await menuVersion(page, headers), id: randomUUID(),
    customer: "Reembolso Fictício " + info.project.name, createdAt: now, promisedAt: now, lines: session.draft.lines.map(line => ({ ...line, id: randomUUID() })) })
  await send("post", "/api/cash", { action: "pay", orderId: order.id, method: "pix", shiftId: 1 })
  for (const { station } of order.stationTasks) for (const status of ["preparing", "ready"])
    await send("patch", "/api/orders/" + order.id + "/stations/" + station, { status })
  await send("patch", "/api/orders/" + order.id + "/status", { status: "completed" })
  await page.setViewportSize(landscape)
  await tap(page.getByRole("button", { name: /^(Histórico|Concluídos|Finalizados)/ }).first())
  await tap(button(page, "Detalhes do pedido " + order.number))
  const dialog = page.getByRole("dialog")
  await tap(button(dialog, "Reembolsar"))
  await expect(dialog.getByRole("heading", { name: "Reembolsar #" + order.number })).toBeFocused()
  await uncovered(button(dialog, "Voltar"))
  await dialog.getByLabel(/^Valor a devolver/).fill("2,50")
  await dialog.getByLabel("Motivo", { exact: true }).fill("Crédito fictício")
  await dialog.getByRole("checkbox").check()
  await uncovered(button(dialog, "Registrar reembolso"))
  await page.screenshot({ path: info.outputPath("refund.png") })
  await tap(button(dialog, "Registrar reembolso"))
  await expect(dialog.getByRole("heading", { name: "Reembolsar #" + order.number })).toHaveCount(0)
  await expect(page.getByText(/Reembolsado/).first()).toBeVisible()
})

test("Navigation leaves room for the content on phones and tablets", async ({ page }) => {
  await signIn(page)
  await openView(page, "Gestão")
  const views = page.getByRole("navigation", { name: "Visualização" }).getByRole("button").filter({ visible: true })
  const rows = (buttons: Locator) => buttons.evaluateAll(all => new Set(all.map(element => Math.round(element.getBoundingClientRect().top))).size)
  for (const width of [740, 768]) {
    await page.setViewportSize({ width, height: 1024 })
    expect(await rows(views)).toBe(1)
  }
  const areas = page.getByRole("group", { name: "Seções da gestão" }).getByRole("button")
  for (const width of [320, 360, 375]) {
    await page.setViewportSize({ width, height: 720 })
    // The main menu is one row, and the six areas of Gestão start within the first screen.
    expect(await rows(views)).toBe(1)
    await expect(areas).toHaveCount(6)
    if (width > 350) await expect(areas.first()).toBeInViewport({ ratio: 1 })
    for (const area of [...await areas.all(), ...await views.all()]) expect(await area.evaluate(element => element.scrollWidth <= element.clientWidth && element.clientHeight >= 46), await area.innerText()).toBe(true)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  }
  // The last button shows the other screens and names the one that is open.
  const more = page.getByRole("button", { name: "Mais telas · Gestão" })
  await more.click()
  await expect(button(page, "Financeiro")).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await button(page, "Estoque").click()
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Estoque")
  await expect(button(page, "Financeiro")).toBeHidden()
})
