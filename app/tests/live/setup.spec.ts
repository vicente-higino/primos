import { expect, test, type Locator } from "@playwright/test"
import { session } from "./session"

// The live database already has staff, so only the setup endpoint is stubbed. Creation itself is covered by
// tests/setup.integration.ts.
test("first run creates the manager and signs in", async ({ page, hasTouch }, info) => {
  const tap = (loc: Locator) => hasTouch ? loc.tap() : loc.click()
  const sent: unknown[] = []
  await page.route("**/api/setup", async route => {
    if (route.request().method() === "GET") return route.fulfill({ json: { needed: true } })
    sent.push(route.request().postDataJSON())
    await route.fulfill({ status: 201, json: { ok: true } })
  })
  await page.goto("/")
  await expect(page.getByRole("heading", { name: "Criar conta de gerente" })).toBeVisible()
  const create = page.getByRole("button", { name: "Criar conta", exact: true })
  await page.getByLabel("Usuário").fill("Gerente")
  await page.getByLabel("Senha", { exact: true }).fill(session.secret)
  await page.getByLabel("Repita a senha").fill(session.secret + "x")
  await tap(create)
  await expect(page.getByRole("alert")).toHaveText("As senhas não conferem.")
  expect(sent).toEqual([])
  await page.screenshot({ path: info.outputPath("setup.png"), fullPage: true })
  for (const loc of [create, page.getByRole("button", { name: "Mostrar" })])
    expect((await loc.boundingBox())!.height).toBeGreaterThanOrEqual(48)
  await page.getByLabel("Repita a senha").fill(session.secret)
  await tap(create)
  await expect(page.getByRole("navigation", { name: "Telas disponíveis" })).toBeVisible()
  expect(sent).toEqual([{ login: session.login, secret: session.secret }])
})

test("an account created on another screen returns this one to sign-in", async ({ page, hasTouch }) => {
  const tap = (loc: Locator) => hasTouch ? loc.tap() : loc.click()
  await page.route("**/api/setup", route => route.request().method() === "GET"
    ? route.fulfill({ json: { needed: true } }) : route.continue())
  await page.goto("/")
  await page.getByLabel("Usuário").fill("outra")
  await page.getByLabel("Senha", { exact: true }).fill("senha de teste")
  await page.getByLabel("Repita a senha").fill("senha de teste")
  await tap(page.getByRole("button", { name: "Criar conta", exact: true }))
  await expect(page.getByRole("heading", { name: "Entrar no turno" })).toBeVisible()
  await expect(page.getByRole("alert")).toHaveText("Já existe uma conta. Entre com ela.")
})
