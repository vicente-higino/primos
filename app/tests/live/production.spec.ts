import { randomUUID } from "node:crypto"
import { expect, test, type Locator, type Page } from "@playwright/test"
import type { Inventory } from "../../src/stock"
import { openView } from "../management"
import { session, signIn } from "./session"

const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)

test("dough gets a recipe, a batch gives it its cost, and a mistake is undone", async ({ page, hasTouch }, info) => {
  const tap = (loc: Locator) => hasTouch ? loc.tap() : loc.click()
  const headers = await signIn(page), tag = " " + info.project.name
  const read = async (): Promise<Inventory> => (await page.request.get("/api/inventory", { headers })).json()
  const flour = "Farinha produção" + tag, yeast = "Fermento produção" + tag, disc = "Disco produção" + tag
  for (const [name, unit, quantity, cost] of [[flour, "g", "15000", "0,005"], [yeast, "g", "500", "0,1"], [disc, "un", "0", "0"]]) {
    const reply = await page.request.post("/api/inventory", { headers, data: { action: "opening", requestId: randomUUID(), name, unit, quantity, minimum: "0", cost } })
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
  await tap(dialog.getByRole("button", { name: "2 receitas", exact: true }))
  await expect(dialog.getByRole("textbox", { name: "Rendeu (un)" })).toHaveValue("40")
  await expect(dialog.getByRole("alert")).toContainText("Saldo insuficiente")
  await expect(dialog.getByRole("button", { name: "Registrar produção" })).toBeDisabled()
  await tap(dialog.getByRole("button", { name: "1 receita", exact: true }))
  const week = dialog.getByRole("button", { name: "7 dias", exact: true }), expiry = dialog.getByLabel("Validade (opcional)")
  await tap(week)
  await expect(expiry).toHaveValue(/^\d{4}-\d{2}-\d{2}$/)
  await tap(week)
  await expect(expiry).toHaveValue("")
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

test("a cook records a batch from Cozinha without seeing costs, even after a lost answer", async ({ page, hasTouch }, info) => {
  const tap = (loc: Locator) => hasTouch ? loc.tap() : loc.click()
  const reply = await page.request.post("/api/session", { data: { login: session.login, secret: session.secret } }), boss = await reply.json()
  const headers = { authorization: "Bearer " + boss.deviceToken, "x-staff-session": boss.token }
  const read = async (): Promise<Inventory> => (await page.request.get("/api/inventory", { headers })).json()
  const send = async (body: object) => { const r = await page.request.post("/api/inventory", { headers, data: { requestId: randomUUID(), ...body } }); expect(r.ok(), await r.text()).toBe(true) }
  const tomato = "Tomate cozinha " + info.project.name, sauce = "Molho cozinha " + info.project.name
  await send({ action: "opening", name: tomato, unit: "g", quantity: "5000", minimum: "0", cost: "0,01" })
  await send({ action: "opening", name: sauce, unit: "ml", quantity: "0", minimum: "0", cost: "0" })
  const of = async (name: string) => (await read()).items.find(i => i.name === name)!
  const id = (await of(sauce)).id
  await send({ action: "recipe", id, expected: null, yield: "1500", parts: [{ id: (await of(tomato)).id, quantity: "2000" }] })

  await page.goto("/")
  await page.getByLabel("Usuário").fill("cook")
  await page.getByLabel("Senha", { exact: true }).fill(session.cook)
  await tap(page.getByRole("button", { name: "Entrar", exact: true }))
  await expect(page.getByRole("heading", { name: "Cozinha", exact: true })).toBeVisible()
  await tap(page.getByRole("button", { name: "Produção", exact: true }))
  const dialog = page.getByRole("dialog")
  await tap(dialog.getByRole("button", { name: sauce }))
  await expect(dialog.getByRole("textbox", { name: "Rendeu (ml)" })).toHaveValue("1500")
  await expect(dialog).not.toContainText(/R\$|Custo/)
  // The first answer is lost after the server saved it.
  let lost = 0
  await page.route("**/api/production", async route => {
    if (route.request().method() === "POST" && !lost++) { await route.fetch(); return route.abort() }
    return route.fallback()
  })
  await page.screenshot({ path: info.outputPath("cozinheiro.png") })
  await tap(dialog.getByRole("button", { name: "Registrar produção" }))
  const done = dialog.getByText(sauce + " registrado."), again = dialog.getByText("a produção não será duplicada")
  await expect(done.or(again)).toBeVisible()
  if (await again.isVisible()) await tap(dialog.getByRole("button", { name: "Registrar produção" }))
  await expect(done).toBeVisible()
  await expect(dialog.getByRole("button", { name: sauce })).toContainText("1,5 L")
  await page.screenshot({ path: info.outputPath("lista.png") })
  expect([(await of(tomato)).onHand, (await of(sauce)).onHand]).toEqual([3000, 1500])
  expect(await fits(page)).toBe(true)
})
