import { expect, test } from "@playwright/test"
import { openSection, openView } from "../management"
import { signIn } from "./session"

test("a row of Operação agora opens that order, and the next visit shows the whole queue", async ({ page, hasTouch }, info) => {
  const errors: string[] = []
  page.on("pageerror", error => errors.push(error.message))
  const press = (target: ReturnType<typeof page.getByRole>) => hasTouch ? target.tap() : target.click()
  await signIn(page)
  const now = async () => { await openView(page, "Gestão", press); await openSection(page, "Hoje", press) }
  await now()
  const panel = page.getByRole("region", { name: "Operação agora" })
  await expect(panel).toContainText(/\d+ pedidos? ativos?/)
  await page.screenshot({ path: info.outputPath("now.png"), fullPage: true })
  // The seeded order that is 12 minutes late.
  const row = panel.getByRole("region", { name: "Precisam de atenção" }).getByRole("button", { name: /de atraso.*Chapa/ }).first()
  const number = (await row.textContent())!.match(/#\d+/)![0]
  await press(row)
  await expect(page.getByLabel("Buscar pedido")).toHaveValue(number)
  await expect(page.getByRole("article").first().getByRole("heading")).toContainText(number)

  await openView(page, "Cozinha", press)
  await expect(page.getByRole("group", { name: "Filtrar por estação" }).getByRole("button", { name: /^Todas/ })).toHaveAttribute("aria-pressed", "true")
  await openView(page, "Pedidos", press)
  await expect(page.getByLabel("Buscar pedido")).toHaveValue("")

  await now()
  await press(panel.getByRole("list", { name: "Estações agora" }).getByRole("button", { name: /^Chapa/ }))
  await expect(page.getByRole("group", { name: "Filtrar por estação" }).getByRole("button", { name: /^Chapa/ })).toHaveAttribute("aria-pressed", "true")
  await expect(page.getByRole("article").getByRole("heading").filter({ hasNotText: /^Chapa #/ })).toHaveCount(0)
  expect(errors).toEqual([])
})
