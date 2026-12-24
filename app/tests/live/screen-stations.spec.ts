import { expect, test, type Locator } from "@playwright/test"
import { session, signIn } from "./session"
import { openSection, openView } from "../management"

test("one kitchen screen shows several stations and follows a change made in Gestão", async ({ page, browser, hasTouch, isMobile, viewport }, info) => {
  const errors: string[] = []
  const press = (target: Locator) => hasTouch ? target.tap() : target.click()
  const name = "Cozinha " + info.project.name
  const context = await browser.newContext({ hasTouch, isMobile, viewport, baseURL: info.project.use.baseURL })
  const screen = await context.newPage()
  for (const tab of [page, screen]) tab.on("pageerror", error => errors.push(error.message))

  // By hand, since signIn would put its own credential back when the screen reloads as a KDS.
  await screen.goto("/")
  await screen.getByLabel("Usuário").fill(session.login)
  await screen.getByLabel("Senha", { exact: true }).fill(session.secret)
  await press(screen.getByRole("button", { name: "Entrar" }))
  await press(screen.getByRole("navigation", { name: "Telas disponíveis" }).getByRole("button", { name: "Gestão" }))
  await openSection(screen, "Dispositivos", press)
  await press(screen.getByRole("button", { name: "Configurar tela dedicada" }))
  await screen.getByLabel("Nome do dispositivo").fill(name)
  await press(screen.getByRole("button", { name: "Cozinha (KDS)" }))
  const setup = screen.getByRole("group", { name: "Estações desta tela" })
  await press(setup.getByRole("button", { name: "Fritura" }))
  await press(setup.getByRole("button", { name: "Chapa" }))
  for (const target of await setup.getByRole("button").all()) expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(48)
  await screen.screenshot({ path: info.outputPath("setup.png") })
  await press(screen.getByRole("button", { name: "Ativar KDS · Chapa + Fritura" }))

  // Kitchen order, whatever the order of the taps. Every ticket names its station.
  await expect(screen.getByRole("heading", { level: 1, name: "Chapa + Fritura" })).toBeVisible()
  const tickets = screen.getByRole("article").getByRole("heading", { level: 2 })
  await expect(tickets.filter({ hasText: /^Chapa #/ }).first()).toBeVisible()
  await expect(tickets.filter({ hasNotText: /^(Chapa|Fritura) #/ })).toHaveCount(0)
  expect(await screen.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await screen.screenshot({ path: info.outputPath("kds.png"), fullPage: true })

  // Nobody is signed in here, so the help has only what this screen does.
  await press(screen.getByRole("button", { name: "Ajuda", exact: true }))
  await expect(screen.getByRole("dialog").getByRole("listitem")).toHaveText([/^Preparar os pedidos/, /^Avisar que um ingrediente acabou/, /^Registrar massa/])
  await screen.screenshot({ path: info.outputPath("kds-help.png") })
  await press(screen.getByRole("dialog").getByRole("button", { name: "Fechar", exact: true }))

  // Summary picks belong to one station at a time.
  await press(screen.getByRole("button", { name: /Ingredientes ›/ }))
  const dialog = screen.getByRole("dialog")
  await expect(dialog.getByRole("checkbox")).toHaveCount(0)
  await press(dialog.getByRole("group", { name: "Estação", exact: true }).getByRole("button", { name: "Chapa" }))
  await press(dialog.getByRole("button", { name: /^Todos/ }))
  await expect(dialog.getByRole("checkbox").first()).toBeVisible()
  await screen.screenshot({ path: info.outputPath("ingredients.png") })
  await press(dialog.getByRole("button", { name: "Fechar" }))

  await signIn(page)
  await openView(page, "Gestão", press)
  await openSection(page, "Dispositivos", press)
  await page.getByLabel("Buscar tela ou usuário").fill(name)
  await expect(page.getByText("KDS · Chapa + Fritura")).toBeVisible()
  await press(page.getByRole("button", { name: "Alterar estações" }))
  const choices = page.getByRole("dialog").getByRole("group", { name: "Estações desta tela" })
  await press(choices.getByRole("button", { name: "Chapa" }))
  await press(choices.getByRole("button", { name: "Fritura" }))
  await expect(page.getByRole("button", { name: "Confirmar" })).toBeDisabled()
  await press(choices.getByRole("button", { name: "Fritura" }))
  await press(choices.getByRole("button", { name: "Bebidas" }))
  await page.screenshot({ path: info.outputPath("change.png") })
  await press(page.getByRole("button", { name: "Confirmar" }))
  await expect(page.getByText("KDS · Fritura + Bebidas")).toBeVisible()
  await page.screenshot({ path: info.outputPath("devices.png"), fullPage: true })

  // The kitchen screen changes by itself, without a new registration.
  await expect(screen.getByRole("heading", { level: 1, name: "Fritura + Bebidas" })).toBeVisible()
  await expect(tickets.filter({ hasText: /^Chapa #/ })).toHaveCount(0)
  expect(errors).toEqual([])
  await context.close()
})
