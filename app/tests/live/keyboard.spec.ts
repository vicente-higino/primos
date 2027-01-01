import { expect, test, type Locator } from "@playwright/test"
import { problems, walk } from "./reach"
import { session, signIn } from "./session"

test("Caixa, Cozinha and Cardápio are reachable with the keyboard alone", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "keyboards belong to the cashier screen")
  await signIn(page)
  const press = async (name: string | RegExp) => { await page.getByRole("button", { name, exact: true }).first().focus(); await page.keyboard.press("Enter") }

  await press("Caixa")
  await expect(page.getByRole("heading", { level: 1, name: "Caixa" })).toBeVisible()
  const cash = await walk(page)
  expect(problems(cash)).toEqual([])
  expect(cash.length).toBeGreaterThan(5)
  const row = page.getByRole("group", { name: "Pedidos a receber" }).getByRole("button").first()
  await row.focus()
  await page.keyboard.press("Enter")
  const dialog = page.getByRole("dialog")
  await expect(dialog).toBeVisible()
  expect(problems(await walk(page))).toEqual([])
  await page.keyboard.press("Escape")
  await expect(dialog).toHaveCount(0)
  await expect(row).toBeFocused()

  await press("Cozinha")
  await expect(page.getByRole("heading", { level: 1, name: "Cozinha" })).toBeVisible()
  expect(problems(await walk(page))).toEqual([])
  const ticket = page.getByRole("article").filter({ has: page.getByRole("button", { name: "Iniciar preparo" }) }).first()
  const title = await ticket.getByRole("heading").textContent()
  await ticket.getByRole("button", { name: "Iniciar preparo" }).focus()
  await page.keyboard.press("Enter")
  const done = page.getByRole("article").filter({ hasText: title! }).getByRole("button", { name: "Marcar como pronto" })
  await expect(done).toBeEnabled()
  await expect(done, "the next step keeps the keyboard's place").toBeFocused()

  await press("Mais telas")
  await press("Cardápio")
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
  expect(problems(await walk(page))).toEqual([])
})

test("The Totem takes an order with the keyboard alone", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "one keyboard pass is enough")
  await page.addInitScript(device => localStorage.setItem("primos-device-token-v1", device), session.kioskDevice)
  await page.goto("/")
  const press = async (target: Locator) => { await target.focus(); await page.keyboard.press("Enter") }
  await press(page.getByRole("button", { name: "Para levar" }))
  await expect(page.getByRole("heading", { name: "Onde vai comer?" })).toHaveCount(0)
  expect(problems(await walk(page))).toEqual([])
  await press(page.getByRole("button", { name: new RegExp("^Colocar " + session.draft.lines[0].name + " no carrinho") }).first())
  await press(page.getByRole("button", { name: /Ver pedido/ }))
  await press(page.getByRole("button", { name: /^Continuar · / }))
  await page.getByRole("textbox", { name: "Como podemos te chamar?" }).focus(); await page.keyboard.type("João")
  const confirm = page.getByRole("button", { name: "Confirmar e pagar no caixa" })
  await expect(confirm).toBeEnabled()
  expect(problems(await walk(page))).toEqual([])
  await press(confirm)
  await expect(page.getByRole("status").filter({ hasText: "Pedido" })).toBeVisible()
  await expect(page.getByRole("button", { name: "Já anotei o número" })).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(page.getByRole("heading", { name: "Onde vai comer?" })).toBeVisible()
})
