import { expect, test, type Locator } from "@playwright/test"
import { signIn } from "./session"
import { openSection, openView } from "../management"

// A request still being answered here when a test ends would fail the test.
test.afterEach(({ context }) => Promise.all(context.pages().map(page => page.unrouteAll({ behavior: "ignoreErrors" }))))

test("a courier's phone waits for approval at login", async ({ page, hasTouch }, info) => {
  // tests/tunnel.integration.ts covers the real internet door. Here only its answer matters.
  let approved = false
  await page.route("**/api/session", route => route.request().method() !== "POST" ? route.fallback()
    : approved ? route.fulfill({ status: 403, json: { error: "Usuário ou senha inválidos." } })
      : route.fulfill({ status: 202, json: { pending: true, deviceToken: "telefone-de-teste" } }))
  await page.goto("/")
  await page.getByLabel("Usuário").fill("joao")
  await page.getByLabel("Senha", { exact: true }).fill("senha de teste")
  const enter = page.getByRole("button", { name: "Entrar", exact: true })
  await (hasTouch ? enter.tap() : enter.click())
  await expect(page.getByText("Telefone aguardando aprovação.")).toBeVisible()
  await expect(enter).toBeEnabled()
  await page.screenshot({ path: info.outputPath("waiting.png") })
  approved = true
  await (hasTouch ? enter.tap() : enter.click())
  await expect(page.getByText("Usuário ou senha inválidos.")).toBeVisible()
  await expect(page.getByText("Telefone aguardando aprovação.")).toHaveCount(0)
})

test("a manager approves a courier's phone", async ({ page, hasTouch }, info) => {
  await signIn(page)
  const tap = (loc: Locator) => hasTouch ? loc.tap() : loc.click()
  const button = (name: string, scope: Locator = page.locator("body")) => scope.getByRole("button", { name, exact: true })
  let sent: unknown, waiting = true
  await page.route("**/api/manager", async route => {
    if (route.request().method() === "POST") {
      sent = route.request().postDataJSON()
      waiting = false
      return route.fulfill({ json: {} })
    }
    const response = await route.fetch(), data = await response.json()
    data.devices?.push({ id: "11111111-aaaa", name: "Telefone de joao", station: null, terminal: null, createdAt: new Date().toISOString(), current: false, logins: [],
      outside: waiting ? "pending" : "approved", outsideLogin: "joao" })
    return route.fulfill({ response, json: data })
  })
  await openView(page, "Gestão", tap)
  await openSection(page, "Dispositivos", tap)
  await expect(page.getByRole("heading", { name: "Telefones aguardando aprovação" })).toBeVisible()
  await page.screenshot({ path: info.outputPath("approve.png") })
  expect((await button("Aprovar").boundingBox())!.height).toBeGreaterThanOrEqual(48)
  await tap(button("Aprovar"))
  await expect(page.getByRole("dialog")).toContainText("Aprovar o telefone de joao?")
  await tap(button("Confirmar", page.getByRole("dialog")))
  await expect(page.getByRole("heading", { name: "Telefones aguardando aprovação" })).toHaveCount(0)
  expect(sent).toEqual({ action: "approveOutside", id: "11111111-aaaa", login: "joao" })
  await expect(page.getByText(/Entregador · joao/)).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test("Equipe creates the account and the courier in one step", async ({ page, hasTouch }, info) => {
  const headers = await signIn(page)
  const tap = (loc: Locator) => hasTouch ? loc.tap() : loc.click()
  const button = (name: string, scope: Locator = page.locator("body")) => scope.getByRole("button", { name, exact: true })
  const id = info.project.name.toLowerCase().replace(/[^a-z]/g, "").slice(0, 12)
  const post = async (path: string, data: unknown) => expect((await page.request.post(path, { headers, data })).ok()).toBe(true)
  await post("/api/manager", { action: "createRole", name: "Entregador " + id, permissions: ["delivery.own"] })
  await post("/api/delivery", { action: "add", name: "Antigo " + id })
  await openView(page, "Gestão", tap)
  await openSection(page, "Equipe", tap)
  const dialog = page.getByRole("dialog")

  await tap(button("Adicionar funcionário"))
  await expect(dialog.getByLabel("Nome do entregador")).toHaveCount(0)
  await dialog.getByLabel("Usuário").fill("novo." + id)
  await dialog.getByLabel("Função").selectOption({ label: "Entregador " + id })
  await dialog.getByLabel("Nome do entregador").fill("Novo " + id)
  await page.screenshot({ path: info.outputPath("new.png") })
  await tap(button("Confirmar", dialog))
  await expect(dialog).toContainText("Senha de novo." + id)
  await tap(button("Concluir", dialog))
  await expect(page.getByText("Entregador Novo " + id)).toBeVisible()

  await tap(button("Adicionar funcionário"))
  await dialog.getByLabel("Usuário").fill("antigo." + id)
  await dialog.getByLabel("Função").selectOption({ label: "Entregador " + id })
  const existing = button("Antigo " + id, dialog.getByRole("group", { name: "Entregador" }))
  expect((await existing.boundingBox())!.height).toBeGreaterThanOrEqual(48)
  await tap(existing)
  await expect(dialog.getByLabel("Nome do entregador")).toHaveCount(0)
  await page.screenshot({ path: info.outputPath("existing.png") })
  await tap(button("Confirmar", dialog))
  await tap(button("Concluir", dialog))
  await expect(page.getByText("Entregador Antigo " + id)).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)

  const { couriers } = await (await page.request.get("/api/queue", { headers })).json()
  expect(couriers.filter((c: { name: string }) => c.name.endsWith(" " + id)).map((c: { login: string }) => c.login).sort())
    .toEqual(["antigo." + id, "novo." + id])
  expect(await (await page.request.get("/api/delivery/logins", { headers })).json()).toEqual([])
})
