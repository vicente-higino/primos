import { expect, test, type Locator, type Page } from "@playwright/test"
import type { Inventory } from "../../src/stock"
import { openView } from "../management"
import { signIn } from "./session"

const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)

test("dough gets a recipe, a batch gives it its cost, and a mistake is undone", async ({ page, hasTouch }, info) => {
  const tap = (loc: Locator) => hasTouch ? loc.tap() : loc.click()
  const headers = await signIn(page), tag = " " + info.project.name
  const read = async (): Promise<Inventory> => (await page.request.get("/api/inventory", { headers })).json()
  const flour = "Farinha produção" + tag, yeast = "Fermento produção" + tag, disc = "Disco produção" + tag
  for (const [name, unit, quantity, cost] of [[flour, "g", "15000", "0,005"], [yeast, "g", "500", "0,1"], [disc, "un", "0", "0"]]) {
    const reply = await page.request.post("/api/inventory", { headers, data: { action: "opening", version: (await read()).version, name, unit, quantity, minimum: "0", cost } })
    expect(reply.ok(), await reply.text()).toBe(true)
  }
  const balance = async (name: string) => (await read()).items.find(i => i.name === name)!.onHand

  await openView(page, "Estoque", tap)
  await tap(page.getByRole("button", { name: "Produção", exact: true }))
  await tap(page.getByRole("button", { name: "Nova receita" }))
  const dialog = page.getByRole("dialog")
  await dialog.getByRole("combobox", { name: "Ingrediente feito na casa" }).selectOption({ label: disc + " · un" })
  await dialog.getByRole("textbox", { name: "Uma receita rende (un)" }).fill("20")
  await dialog.getByRole("combobox", { name: "Ingrediente do estoque 1" }).selectOption({ label: flour + " · g" })
  await dialog.getByRole("textbox", { name: "Quantidade de " + flour }).fill("10000")
  await tap(dialog.getByRole("button", { name: "Adicionar ingrediente" }))
  await dialog.getByRole("combobox", { name: "Ingrediente do estoque 2" }).selectOption({ label: yeast + " · g" })
  await dialog.getByRole("textbox", { name: "Quantidade de " + yeast }).fill("100")
  await expect(dialog.getByRole("status")).toContainText("Custo hoje · R$ 3,00/un")
  for (const button of await dialog.getByRole("button").all()) {
    const box = (await button.boundingBox())!
    expect(Math.min(box.height, box.width), await button.innerText()).toBeGreaterThanOrEqual(48)
  }
  await page.screenshot({ path: info.outputPath("receita.png") })
  await tap(dialog.getByRole("button", { name: "Salvar receita" }))
  await expect(dialog).toBeHidden()

  const card = page.getByRole("article", { name: disc, exact: true })
  await expect(card).toContainText("Uma receita rende20 un")
  await tap(card.getByRole("button", { name: "Produzir" }))
  await dialog.getByRole("textbox", { name: "Receitas feitas" }).fill("2")
  await expect(dialog.getByRole("textbox", { name: "Rendeu (un)" })).toHaveValue("40")
  await expect(dialog.getByRole("alert")).toContainText("Saldo insuficiente")
  await expect(dialog.getByRole("button", { name: "Registrar produção" })).toBeDisabled()
  await dialog.getByRole("textbox", { name: "Receitas feitas" }).fill("1")
  await dialog.getByRole("textbox", { name: "Rendeu (un)" }).fill("18")
  await expect(dialog).toContainText("Previsto 20 un")
  await expect(dialog.getByRole("status")).toContainText("3,33/un")
  await page.screenshot({ path: info.outputPath("produzir.png") })
  await tap(dialog.getByRole("button", { name: "Registrar produção" }))
  await expect(dialog).toBeHidden()
  expect([await balance(flour), await balance(disc)]).toEqual([5000, 18])

  const batch = page.getByRole("article", { name: /^Produção #/ }).filter({ hasText: disc })
  await expect(batch).toContainText("previsto 20 un")
  expect(await fits(page)).toBe(true)
  await page.screenshot({ path: info.outputPath("producao.png"), fullPage: true })
  await tap(batch.getByText("Mais", { exact: true }))
  await tap(batch.getByRole("button", { name: "Desfazer produção" }))
  await dialog.getByRole("textbox", { name: "Motivo" }).fill("Teste")
  await tap(dialog.getByRole("button", { name: "Desfazer produção" }))
  await expect(dialog).toBeHidden()
  await expect(batch).toContainText("Desfeita em")
  expect([await balance(flour), await balance(disc)]).toEqual([15000, 0])

  await tap(card.getByRole("button", { name: "Editar receita" }))
  await tap(dialog.getByRole("button", { name: "Retirar receita…" }))
  await tap(dialog.getByRole("button", { name: "Retirar receita", exact: true }))
  await expect(dialog).toBeHidden()
  await expect(card).toBeHidden()
})
