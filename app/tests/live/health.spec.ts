import { expect, test } from "@playwright/test"
import { session, signIn } from "./session"
import { openSection, openView } from "../management"

test("Saúde do sistema follows a real screen leaving and coming back", async ({ page, browser, hasTouch }, info) => {
  test.setTimeout(120_000)
  const headers = await signIn(page)
  const name = "Totem " + info.project.name
  const context = await browser.newContext()
  const other = await context.newPage()
  // A second browser, dedicated through the API as a manager would.
  const login = await other.request.post("/api/session", { data: { login: session.login, secret: session.secret } })
  const { deviceToken, token: staff } = await login.json()
  const dedicated = await other.request.post("/api/device/dedicate", { data: { deviceName: name, assignment: "Kiosk" },
    headers: { authorization: "Bearer " + deviceToken, "x-staff-session": staff } })
  const { token } = await dedicated.json()
  await other.addInitScript(value => localStorage.setItem("primos-device-token-v1", value), token)
  const confirmed = other.waitForResponse(response => response.url().endsWith("/api/presence"), { timeout: 40_000 })
  await other.goto("/")

  const press = (button: string) => {
    const target = page.getByRole("button", { name: button, exact: true })
    return hasTouch ? target.tap() : target.click()
  }
  await openView(page, "Gestão", target => hasTouch ? target.tap() : target.click())
  await openSection(page, "Saúde do sistema", target => hasTouch ? target.tap() : target.click())
  const row = page.getByRole("region", { name: "Dispositivos" }).locator("div", { has: page.getByText(name, { exact: true }) }).last().locator("..")
  await expect(row).toContainText("Ativo")
  expect((await confirmed).status()).toBe(204)
  await page.screenshot({ path: info.outputPath("health.png"), fullPage: true })
  await other.goto("about:blank")
  await expect(row).toContainText("Desconectado", { timeout: 25_000 })
  await expect(page.getByRole("list", { name: "Avisos" })).toContainText(name + " · Sem conexão")
  await other.goto("/")
  await expect(row).toContainText("Ativo", { timeout: 25_000 })
  await context.close()

  const { devices } = await (await page.request.get("/api/manager", { headers })).json()
  const { id } = devices.find((device: { name: string }) => device.name === name)
  expect((await page.request.post("/api/manager", { headers, data: { action: "revokeDevice", id } })).ok()).toBe(true)
  await press("Atualizar painel")
  const revoked = page.getByText(/^Revogados recentemente/)
  await (hasTouch ? revoked.tap() : revoked.click())
  await expect(row).toContainText("Revogado em")
})
