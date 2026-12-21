import { expect, test, type Locator } from "@playwright/test"
import { signIn } from "./session"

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
  await tap(button("Gestão"))
  await tap(button("Dispositivos"))
  await expect(page.getByRole("heading", { name: "Telefones aguardando aprovação" })).toBeVisible()
  await page.screenshot({ path: info.outputPath("approve.png") })
  expect((await button("Aprovar").boundingBox())!.height).toBeGreaterThanOrEqual(48)
  await tap(button("Aprovar"))
  await expect(page.getByRole("dialog")).toContainText("Aprovar o telefone de joao?")
  await tap(button("Confirmar", page.getByRole("dialog")))
  await expect(page.getByRole("heading", { name: "Telefones aguardando aprovação" })).toHaveCount(0)
  expect(sent).toEqual({ action: "approveOutside", id: "11111111-aaaa", login: "joao" })
  await expect(page.getByText(/Motoboy · joao/)).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})
