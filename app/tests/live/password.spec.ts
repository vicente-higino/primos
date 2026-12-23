import { expect, test, type Locator } from "@playwright/test"
import { signIn } from "./session"

test("an employee changes their own password from the account menu", async ({ page, hasTouch, browser }, info) => {
  const tap = (loc: Locator) => hasTouch ? loc.tap() : loc.click()
  const button = (name: string, scope: Locator = page.locator("body")) => scope.getByRole("button", { name, exact: true })
  // A cook of their own for each project, so other tests keep their accounts.
  const login = "cozinha." + info.project.name, initial = "senha inicial fictícia", next = "senha nova fictícia"
  const manager = await browser.newContext({ baseURL: info.project.use.baseURL })
  const headers = await signIn(await manager.newPage())
  const { roles } = await (await manager.request.get("/api/manager", { headers })).json()
  const roleId = roles.find((role: { name: string }) => role.name === "Cozinha").id
  expect((await manager.request.post("/api/manager", { headers, data: { action: "add", login, roleId, password: initial } })).ok()).toBe(true)
  await manager.close()
  const other = await page.request.post("/api/session", { data: { login, secret: initial } })
  const { deviceToken, token } = await other.json()

  async function enter(secret: string) {
    await page.getByLabel("Usuário").fill(login)
    await page.getByLabel("Senha", { exact: true }).fill(secret)
    await tap(button("Entrar"))
  }
  await page.goto("/")
  await enter(initial)
  await tap(page.getByRole("button", { name: new RegExp("^" + login) }))
  await tap(button("Senha"))
  const dialog = page.getByRole("dialog", { name: "Alterar senha" })
  const save = button("Salvar senha", dialog), repeat = dialog.getByLabel("Repita a nova senha")
  await expect(save).toBeDisabled()
  await dialog.getByLabel("Senha atual").fill("errada")
  await dialog.getByLabel("Nova senha", { exact: true }).fill(next)
  await repeat.fill(next + "x")
  await tap(save)
  await expect(dialog.getByText("As senhas não conferem.")).toBeVisible()
  await repeat.fill(next)
  await tap(save)
  await expect(dialog.getByRole("alert")).toHaveText("Senha atual incorreta.")
  // The browser's own words for a lost connection are in English.
  await page.route("**/api/password", route => route.abort())
  await dialog.getByLabel("Senha atual").fill(initial)
  await tap(save)
  await expect(dialog.getByRole("alert")).toHaveText("Sem resposta do servidor. Confira a conexão.")
  await page.unroute("**/api/password")
  await tap(button("Mostrar", dialog))
  await expect(repeat).toHaveAttribute("type", "text")
  for (const control of await dialog.getByRole("button").all()) expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(48)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: info.outputPath("password.png") })
  // About what is left on a phone while its keyboard is open: the save button can still be reached.
  const size = page.viewportSize()!
  await page.setViewportSize({ width: size.width, height: 360 })
  await dialog.getByLabel("Senha atual").fill(initial)
  await save.scrollIntoViewIfNeeded()
  await expect(save).toBeInViewport()
  await page.screenshot({ path: info.outputPath("password-keyboard.png") })
  await tap(save)
  await expect(page.getByRole("heading", { name: "Senha alterada" })).toBeVisible()
  await page.setViewportSize(size)
  await tap(button("Concluir"))

  // This screen stays signed in, the other one is out and only the new password works.
  await page.reload()
  await expect(page.getByRole("heading", { name: "Cozinha", exact: true })).toBeVisible()
  expect((await page.request.get("/api/queue", { headers: { authorization: "Bearer " + deviceToken, "x-staff-session": token } })).status()).toBe(428)
  await tap(page.getByRole("button", { name: new RegExp("^" + login) }))
  await tap(button("Sair"))
  await enter(initial)
  await expect(page.getByText("Usuário ou senha inválidos.")).toBeVisible()
  await enter(next)
  await expect(page.getByRole("heading", { name: "Cozinha", exact: true })).toBeVisible()
})
