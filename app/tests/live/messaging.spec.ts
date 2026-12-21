import { expect, test, type Locator } from "@playwright/test"
import { signIn } from "./session"

test("WhatsApp demo matches a customer and mirrors staff and phone replies", async ({ page, hasTouch }, info) => {
  const headers = await signIn(page)
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click()
  const button = (name: string) => page.getByRole("button", { name, exact: true })
  const name = hasTouch ? "Bia Melo" : "Ana Lima"
  const phone = hasTouch ? "11900000103" : "11900000101"
  const profile = { name: name + " Teste", phone, addresses: [{ label: "Casa", address: "Rua de Teste, 20", reference: "" }] }
  expect((await page.request.post("/api/customers", { headers, data: { action: "save", profile } })).ok()).toBeTruthy()
  await tap(button("WhatsApp"))
  const start = button("Iniciar conversas de exemplo")
  await expect(start.or(page.getByRole("button", { name: /Ana Lima/ }))).toBeVisible()
  if (await start.isVisible()) await tap(start)
  await tap(page.getByRole("button", { name: new RegExp(name) }))
  await expect(page.getByText("Cadastro encontrado · " + profile.name)).toBeVisible()
  const log = page.getByRole("log", { name: "Mensagens" })
  for (const [from, body] of [["Equipe", "Vamos preparar?"], ["Celular", "Estou atendendo."], ["Cliente", "Quero retirar."]]) {
    await tap(button(from))
    await page.getByLabel("Mensagem", { exact: true }).fill(body)
    await tap(button("Simular"))
    await expect(log.getByText(body)).toBeVisible()
  }
  await expect(log).toContainText("Celular da equipe")
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: info.outputPath("inbox.png"), fullPage: true })
})
