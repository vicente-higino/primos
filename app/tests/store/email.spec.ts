import { expect, test, type Page } from "@playwright/test"
import { ports } from "./ports"
import { press, signIn } from "./session"
import { openSection, openView } from "../management"

const codeFor = async (page: Page, email: string) => /\b\d{6}\b/.exec(await (await page.request.get(`http://127.0.0.1:${ports.mail}/?to=${email}`)).text())![0]
const mine = (page: Page, name: string) => `${name}.${page.viewportSize()!.width}.${Date.now()}@exemplo.test`
const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(name + ".png"), fullPage: true })
/** As in a browser that knows no passkeys. */
const withoutKeys = (page: Page) => page.addInitScript(() => { Object.defineProperty(window, "PublicKeyCredential", { value: undefined }) })

test("a browser without passkeys creates an account by e-mail and comes back with it", async ({ page }) => {
  const tap = press(page), email = mine(page, "ana"), enter = page.getByRole("button", { name: "Entrar ou criar conta com e-mail" }), field = page.getByLabel("Código de 6 números")
  await withoutKeys(page); await page.goto("/conta"); await expect(enter).toBeVisible(); await shot(page, "guest"); await tap(enter)
  await expect(page.getByLabel("E-mail")).toBeFocused()
  await page.getByLabel("E-mail").fill("recusado@exemplo.test"); await tap(page.getByRole("button", { name: "Enviar código" })); await expect(page.getByRole("alert")).toHaveText(/Não foi possível enviar o código/)
  await page.getByLabel("E-mail").fill(email); await tap(page.getByRole("button", { name: "Enviar código" }))
  await expect(field).toBeFocused(); await expect(field).toHaveAttribute("autocomplete", "one-time-code"); await expect(page.getByRole("button", { name: /Enviar outro código em \d+ s/ })).toBeDisabled(); await shot(page, "code")
  const code = await codeFor(page, email), confirm = page.getByRole("button", { name: "Confirmar" })
  await field.fill(code === "111111" ? "222222" : "111111"); await tap(confirm); await expect(page.getByRole("alert")).toHaveText("Código incorreto. Confira e tente de novo.")
  // Phones may load the page again when the customer returns from the mail app.
  await page.reload(); await expect(page.getByText(email)).toBeVisible(); await field.fill(code); await field.press("Enter")
  await expect(page.getByLabel("Nome", { exact: true })).toBeFocused(); await shot(page, "name"); await page.getByLabel("Nome", { exact: true }).fill("Ana Fictícia")
  // The time ends while the name is typed: another code can be asked for from there.
  await page.route("**/account/email/finish", route => route.fulfill({ status: 409, json: { error: "Código vencido ou já usado. Peça outro.", code: "expired" } }), { times: 1 })
  await tap(page.getByRole("button", { name: "Criar conta" })); await expect(page.getByRole("alert")).toHaveText(/Código vencido/); await expect(page.getByRole("button", { name: /Enviar outro código/ })).toBeVisible()
  await field.fill(code); await tap(confirm)
  await expect(page.getByRole("heading", { name: "Olá, Ana" })).toBeVisible(); await expect(page.getByText(email)).toBeVisible()
  await expect(page.getByRole("button", { name: "Remover e-mail" })).toHaveCount(0); await expect(page.getByRole("button", { name: /Criar (outra )?chave/ })).toHaveCount(0); await shot(page, "account")
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain(email)
  await tap(page.getByRole("button", { name: "Sair" })); await expect(enter).toBeVisible()
})

test("beside passkeys: creates by e-mail, adds a key, changes and removes the address", async ({ page, context }) => {
  const tap = press(page), first = mine(page, "bia"), second = mine(page, "nova"), field = page.getByLabel("Código de 6 números"), devtools = await context.newCDPSession(page)
  await devtools.send("WebAuthn.enable"); await devtools.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } })
  await page.goto("/conta"); await expect(page.getByRole("button", { name: "Entrar com e-mail" })).toBeVisible(); await shot(page, "guest"); await tap(page.getByRole("button", { name: "Criar conta" })); await page.getByLabel("Nome", { exact: true }).fill("Bia Fictícia"); await tap(page.getByRole("button", { name: "Usar e-mail em vez da chave" }))
  await page.getByLabel("E-mail").fill(first); await tap(page.getByRole("button", { name: "Enviar código" })); await expect(field).toBeVisible(); await field.fill(await codeFor(page, first)); await tap(page.getByRole("button", { name: "Confirmar" }))
  await expect(page.getByRole("heading", { name: "Olá, Bia" })).toBeVisible()
  await tap(page.getByRole("button", { name: "Criar chave de acesso" })); await expect(page.getByText(/^Chave 1/)).toBeVisible()
  await tap(page.getByRole("button", { name: "Trocar e-mail" })); await page.getByLabel("E-mail", { exact: true }).fill(second); await tap(page.getByRole("button", { name: "Enviar código" })); await expect(field).toBeVisible(); await shot(page, "change"); await field.fill(await codeFor(page, second)); await tap(page.getByRole("button", { name: "Confirmar" }))
  await expect(page.locator("p.code").getByText(second)).toBeVisible(); await expect(page.getByText(first)).toHaveCount(0); await shot(page, "account")
  await tap(page.getByRole("button", { name: "Remover e-mail" })); await expect(page.getByRole("button", { name: "Adicionar e-mail" })).toBeVisible(); await expect(page.getByRole("button", { name: "Remover", exact: true })).toHaveCount(0)
  await tap(page.getByRole("button", { name: "Sair" })); await tap(page.getByRole("button", { name: "Entrar", exact: true })); await expect(page.getByRole("heading", { name: "Olá, Bia" })).toBeVisible()
  // Nothing is wider than the screen, and everything to tap is large enough.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  for (const button of await page.locator("main button").all()) expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(47.5)
})

test("the manager sets it up in Integrações and never sees the key again", async ({ page }) => {
  const tap = press(page); await signIn(page); await openView(page, "Gestão", tap); await openSection(page, "Integrações", tap); await tap(page.getByRole("group", { name: "Integrações" }).getByRole("button", { name: "Códigos por e-mail da loja (Resend)" }))
  const group = page.getByRole("region", { name: "Códigos por e-mail da loja (Resend)" })
  await expect(group).toBeVisible(); await expect(group.getByLabel("Chave da API", { exact: true })).toHaveValue(""); await expect(group.getByLabel("E-mail que envia os códigos")).toHaveValue("loja@exemplo.test"); await group.screenshot({ path: test.info().outputPath("settings.png") })
})

test("erasing the account leaves no pending code on the screen", async ({ page }) => {
  const tap = press(page), email = mine(page, "caio"), field = page.getByLabel("Código de 6 números")
  await withoutKeys(page); await page.goto("/conta"); await tap(page.getByRole("button", { name: "Entrar ou criar conta com e-mail" })); await page.getByLabel("E-mail").fill(email); await tap(page.getByRole("button", { name: "Enviar código" })); await expect(field).toBeVisible(); await field.fill(await codeFor(page, email)); await tap(page.getByRole("button", { name: "Confirmar" })); await page.getByLabel("Nome", { exact: true }).fill("Caio"); await tap(page.getByRole("button", { name: "Criar conta" }))
  await tap(page.getByRole("button", { name: "Trocar e-mail" })); await page.getByLabel("E-mail", { exact: true }).fill(mine(page, "outro")); await tap(page.getByRole("button", { name: "Enviar código" })); await expect(field).toBeVisible()
  await tap(page.getByRole("button", { name: "Apagar minha conta" })); await tap(page.getByRole("button", { name: "Apagar conta", exact: true }))
  await expect(page.getByRole("button", { name: "Entrar ou criar conta com e-mail" })).toBeVisible(); expect(await page.evaluate(() => sessionStorage.getItem("loja-codigo"))).toBeNull()
})
