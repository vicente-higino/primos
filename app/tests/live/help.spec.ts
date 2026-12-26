import { expect, test, type Page } from "@playwright/test"
import { openSection, openView } from "../management"
import { uncovered } from "./reach"
import { signIn } from "./session"

const panel = (page: Page) => page.getByRole("dialog", { name: "Ajuda", exact: true })
const guide = (page: Page, title: string) => page.getByRole("dialog", { name: title, exact: true })
const mark = (page: Page) => page.getByRole("button", { name: "Ajuda sobre esta tela" })

test("the ? opens the guides of the screen and keeps what was typed", async ({ page }, info) => {
  const phone = info.project.name === "phone"
  const press = (target: ReturnType<typeof mark>) => phone ? target.tap() : target.click()
  await signIn(page)
  await openView(page, "Caixa", press)
  const opening = page.getByLabel("Fundo inicial (R$)"), closed = await opening.count() > 0
  if (closed) await opening.fill("123,45")

  await press(mark(page))
  // The title has the focus, so the keyboard of a phone stays down.
  await expect(panel(page).getByRole("heading", { name: "Ajuda", exact: true })).toBeFocused()
  const here = panel(page).getByRole("region", { name: "Nesta tela" })
  await expect(here.getByRole("button", { name: "Fechar o caixa" })).toBeVisible()
  await expect(here.getByRole("button", { name: "Preparar os pedidos" })).toHaveCount(0)
  await page.screenshot({ path: info.outputPath("list.png") })
  await press(here.getByRole("button", { name: "Fechar o caixa" }))
  await expect(guide(page, "Fechar o caixa").getByRole("listitem")).toHaveCount(6)
  await page.screenshot({ path: info.outputPath("guide.png") })
  await press(guide(page, "Fechar o caixa").getByRole("button", { name: "Voltar para todos os guias" }))
  await panel(page).getByRole("searchbox").fill("inventario")
  await expect(panel(page).getByRole("region", { name: "Resultados" }).getByRole("button").first()).toContainText("Contar o estoque")
  await panel(page).getByRole("searchbox").fill("xyzxyz")
  await expect(panel(page).getByRole("status")).toHaveText("Nenhum guia encontrado.")
  await page.goBack()
  await expect(panel(page)).toHaveCount(0)
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Caixa")
  if (closed) await expect(opening).toHaveValue("123,45")

  // Dados offers both the save and recovery guides.
  await openView(page, "Gestão", press)
  await openSection(page, "Dados", press)
  await press(mark(page))
  await expect(here.getByRole("button", { name: "Salvar uma cópia dos dados" })).toBeVisible()
  await press(here.getByRole("button", { name: "Testar a recuperação dos dados" }))
  await expect(guide(page, "Testar a recuperação dos dados")).toContainText("Salvar e testar cópia")
  await page.keyboard.press("Escape")
  // Fixed screens and the demonstration aside, no section is left without one: here, one of Financeiro and one of Clientes.
  for (const [view, place, title] of [["Financeiro", "A receber", "Registrar uma receita fora do caixa"], ["Clientes", "Segmentos", "Separar clientes em grupos"]]) {
    await openView(page, view, press)
    await press(page.getByRole("group", { name: /^Áreas d/ }).getByRole("button", { name: place, exact: true }))
    await press(page.getByRole("button", { name: "Ajuda: " + title }))
    await expect(guide(page, title).getByRole("listitem")).toHaveCount(4)
    await page.keyboard.press("Escape")
  }

  // Every guide from the account menu.
  await press(page.getByRole("banner").locator("[aria-controls]"))
  await press(page.getByRole("group", { name: "Conta" }).getByRole("button", { name: "Ajuda", exact: true }))
  await expect(panel(page).getByRole("button", { name: "Trocar a sua senha" })).toBeAttached()
})

test("a dialog keeps its focus and stays open behind its guide", async ({ page }, info) => {
  const phone = info.project.name === "phone"
  const press = (target: ReturnType<typeof mark>) => phone ? target.tap() : target.click()
  await signIn(page)
  await openView(page, "Gestão", press)
  await openSection(page, "Dispositivos", press)
  await press(page.getByRole("button", { name: "Configurar tela dedicada" }))
  const dialog = page.getByRole("dialog", { name: "Dedicar este dispositivo" }), name = dialog.getByLabel("Nome do dispositivo")
  await expect(name).toBeFocused()
  await name.fill("Balcão 2")
  await press(dialog.getByRole("button", { name: "Ajuda: Configurar uma tela fixa" }))
  await expect(guide(page, "Configurar uma tela fixa")).toBeVisible()
  await page.screenshot({ path: info.outputPath("over-dialog.png") })
  await page.keyboard.press("Escape")
  await expect(guide(page, "Configurar uma tela fixa")).toHaveCount(0)
  await expect(name).toHaveValue("Balcão 2")
})

test("the help fits every screen", async ({ page }, info) => {
  await signIn(page)
  for (const [width, height] of [[320, 640], [375, 812], [375, 360], [812, 375], [768, 1024], [1366, 768]]) {
    await page.setViewportSize({ width, height })
    for (const view of ["Pedidos", "Caixa", "Estoque"]) {
      await openView(page, view)
      await expect(mark(page)).toBeVisible()
      const box = (await mark(page).boundingBox())!, title = (await page.getByRole("heading", { level: 1 }).boundingBox())!
      expect(Math.min(box.width, box.height), `${view} ${width} px`).toBeGreaterThanOrEqual(48)
      expect(Math.abs(box.y + box.height / 2 - title.y - title.height / 2), `${view} ${width} px`).toBeLessThan(8)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${view} ${width} px`).toBe(true)
      await page.screenshot({ path: info.outputPath(`${view}-${width}x${height}.png`) })
    }
    await mark(page).click()
    await uncovered(panel(page).getByRole("searchbox"))
    await uncovered(panel(page).getByRole("button", { name: "Contar o estoque" }))
    expect(await panel(page).evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
    await panel(page).getByRole("button", { name: "Fechar", exact: true }).click()
    await expect(panel(page)).toHaveCount(0)
  }
})
