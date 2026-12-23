import { expect, test } from "@playwright/test"
import { signIn } from "./session"
import { openSection, openView } from "../management"

// serve.ts finishes its orders with Iniciar preparo and Pronto in the same instant, as staff often do.
test("Tempos says why taps made together give no preparation time", async ({ page, hasTouch }, info) => {
  const errors: string[] = []
  page.on("pageerror", error => errors.push(error.message))
  await signIn(page)
  const press = (name: string) => { const target = page.getByRole("button", { name, exact: true }); return hasTouch ? target.tap() : target.click() }
  await openView(page, "Gestão", target => hasTouch ? target.tap() : target.click())
  await openSection(page, "Tempos", target => hasTouch ? target.tap() : target.click())
  const row = page.getByRole("group", { name: "Chapa", exact: true })
  await expect(row).toContainText("Medição não confiável")
  await expect(row.getByRole("row", { name: /^Período/ })).toContainText("Sem medição")
  const load = page.getByRole("listitem").filter({ hasText: "Chapa" })
  await expect(load).toContainText("Desligado")
  await expect(load).toContainText("Iniciar preparo e Pronto tocados juntos em")
  await expect(page.getByRole("listitem").filter({ hasText: "Pizza" })).toContainText("Nenhum pedido concluído.")
  await press("7 dias")
  await expect(row).toContainText("Medição não confiável")
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: info.outputPath("times.png"), fullPage: true })
  expect(errors).toEqual([])
})
