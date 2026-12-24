import { expect, test, type Page } from "@playwright/test"
import { openView } from "../management"
import { uncovered } from "./reach"
import { signIn } from "./session"

const trigger = (page: Page) => page.getByRole("button", { name: "Buscar telas" })
const dialog = (page: Page) => page.getByRole("dialog", { name: "Buscar telas" })
const field = (page: Page) => dialog(page).getByRole("searchbox")
const results = (page: Page) => dialog(page).getByRole("list", { name: "Telas" }).getByRole("button")
const title = (page: Page) => page.getByRole("heading", { level: 1 })

test("a manager opens any section from the search", async ({ page }, info) => {
  const phone = info.project.name === "phone"
  const press = (target: ReturnType<typeof trigger>) => phone ? target.tap() : target.click()
  const search = async (text: string) => { await press(trigger(page)); await expect(field(page)).toBeFocused(); await field(page).fill(text) }
  await signIn(page)
  await expect(title(page)).toHaveText("Pedidos")
  await page.screenshot({ path: info.outputPath("bar.png") })

  await press(trigger(page))
  // Before typing, the screens of the main menu.
  await expect(results(page).first()).toContainText("Pedidos")
  await field(page).fill("funcoes")
  await page.screenshot({ path: info.outputPath("results.png") })
  await press(results(page).first())
  await expect(dialog(page)).toHaveCount(0)
  await expect(title(page)).toHaveText("Funções")
  expect(new URL(page.url()).hash).toBe("#/gestao")

  // From one section to another of the same screen, without going home first.
  await search("backup")
  await press(results(page).filter({ hasText: "Dados" }))
  await expect(title(page)).toHaveText("Dados")
  await page.goBack()
  await expect(title(page)).toHaveText("Funções")
  await page.goBack()
  await expect(title(page)).toHaveText("Pedidos")

  // Lazy screens, tabs that are not in the history, and other names for a section.
  await search("fluxo de caixa")
  await field(page).press("Enter")
  await expect(title(page)).toHaveText("Financeiro")
  await expect(page.getByRole("navigation", { name: "Dinheiro" }).getByRole("button", { name: "Fluxo de caixa" })).toHaveAttribute("aria-current", "page")
  for (const [text, heading, tab] of [["fornecedores estoque", "Estoque", "Fornecedores"], ["movimentos", "Estoque", "Movimentos"], ["motoboys", "Entregas", "Motoboys"], ["cardapio grupos", "Cardápio", "Grupos"]]) {
    await search(text)
    await field(page).press("Enter")
    await expect(title(page)).toHaveText(heading)
    await expect(page.getByRole("button", { name: tab, exact: true }).first()).toHaveAttribute("aria-pressed", "true")
  }
  // The menu still opens the screen at its first tab.
  await openView(page, "Pedidos", press)
  await openView(page, "Cardápio", press)
  await expect(page.getByRole("button", { name: "Produtos", exact: true })).toHaveAttribute("aria-pressed", "true")

  await search("xyzxyz")
  await expect(dialog(page).getByRole("status")).toHaveText("Nenhuma tela encontrada.")
  await page.goBack()
  await expect(dialog(page)).toHaveCount(0)
  await expect(title(page)).toHaveText("Cardápio")
})

test("the search works from the keyboard", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "Phones have no Ctrl key")
  await signIn(page)
  await page.keyboard.press("Control+k")
  await expect(field(page)).toBeFocused()
  await field(page).fill("impressoras")
  await page.keyboard.press("ArrowDown")
  await expect(results(page).first()).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(title(page)).toHaveText("Impressoras")
  await page.keyboard.press("Control+k")
  await page.keyboard.press("Escape")
  await expect(dialog(page)).toHaveCount(0)
  // Never over an order being entered.
  await openView(page, "Entregas")
  await page.getByRole("button", { name: "Nova entrega" }).click()
  await page.keyboard.press("Control+k")
  await expect(page.getByRole("dialog")).toHaveCount(1)
  await expect(dialog(page)).toHaveCount(0)
})

test("the search fits every screen", async ({ page }, info) => {
  await signIn(page)
  for (const [width, height] of [[320, 640], [375, 812], [375, 360], [812, 375], [768, 1024], [1024, 768], [1366, 768], [1366, 400]]) {
    await page.setViewportSize({ width, height })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    const box = (await trigger(page).boundingBox())!
    expect(Math.min(box.width, box.height), width + " px").toBeGreaterThanOrEqual(48)
    // On the same row as the account button.
    const account = (await page.getByRole("banner").locator("[aria-controls]").boundingBox())!
    expect(Math.abs(account.y - box.y), width + " px").toBeLessThan(8)
    await trigger(page).click()
    await field(page).fill("conta")
    await uncovered(field(page))
    await uncovered(results(page).first())
    expect(await dialog(page).evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
    await page.screenshot({ path: info.outputPath(`search-${width}x${height}.png`) })
    await dialog(page).getByRole("button", { name: "Fechar" }).click()
    await expect(dialog(page)).toHaveCount(0)
  }
})
