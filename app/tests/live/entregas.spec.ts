import { expect, test, type Locator } from "@playwright/test"
import type { RestaurantOrder } from "../../src/domain"
import { session, signIn } from "./session"

test("Entregas takes a delivery order and stays on the queue", async ({ page, hasTouch }, info) => {
  const errors: string[] = []
  page.on("pageerror", error => errors.push(error.message))
  const headers = await signIn(page)
  const tap = (loc: Locator) => hasTouch ? loc.tap() : loc.click()
  const button = (name: string | RegExp, scope: Locator = page.locator("body")) => scope.getByRole("button", { name, exact: true })
  const dialog = page.getByRole("dialog")
  const type = (name: string) => dialog.getByRole("group", { name: "Tipo" }).getByRole("button", { name, exact: true })
  const details = async () => { if (!await type("Entrega").isVisible()) await tap(dialog.getByRole("button", { name: /^Dados/ })) }
  const close = async () => { await page.keyboard.press("Escape"); await expect(dialog).toHaveCount(0) }
  const customer = "Entrega Fictícia " + info.project.name

  // Looking at the delivery form must not turn the next counter order into a delivery.
  await tap(button("Entregas"))
  await tap(button("Nova entrega"))
  await expect(type("Entrega")).toHaveAttribute("aria-pressed", "true")
  await close()
  await tap(button("Pedidos"))
  await tap(button("Novo pedido"))
  await details()
  await expect(type("Entrega")).toHaveAttribute("aria-pressed", "false")
  await close()

  await tap(button("Entregas"))
  const open = button("Nova entrega")
  expect((await open.boundingBox())!.height).toBeGreaterThanOrEqual(48)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: info.outputPath("entregas.png") })
  await tap(open)
  await expect(dialog.getByRole("group", { name: "Canal" }).getByRole("button", { name: "Telefone", exact: true })).toHaveAttribute("aria-pressed", "true")
  await dialog.getByLabel("Nome ou identificação").fill(customer)
  await close()
  await expect(button("Nova entrega")).toHaveCount(0)
  await tap(button("Continuar pedido"))
  await details()
  await dialog.getByLabel("Telefone", { exact: true }).fill(info.project.name === "phone" ? "21977770011" : "21977770012")
  await dialog.getByLabel("Endereço").fill("Rua Fictícia, 40")
  await page.screenshot({ path: info.outputPath("form.png") })
  await tap(button("Escolher itens", dialog))
  await tap(button("Adicionar " + session.draft.lines[0].name, dialog))
  const next = button("Ver pedido", dialog)
  if (await next.isVisible()) await tap(next)
  await tap(button("Continuar", dialog))
  await tap(dialog.getByRole("group", { name: "Recebimento" }).getByRole("button", { name: /^Pix/ }))
  await tap(button("Adicionar à fila", dialog))

  // Saved: still on Entregas, with the new delivery waiting for a courier.
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole("heading", { name: "Entregas", exact: true })).toBeVisible()
  await expect(page.getByText("Entrega adicionada à fila.")).toBeVisible()
  await expect(page.getByRole("article").filter({ hasText: customer })).toContainText("Rua Fictícia, 40")
  await expect(button("Nova entrega")).toBeVisible()
  const orders: RestaurantOrder[] = await (await page.request.get("/api/orders", { headers })).json()
  expect(orders.filter(order => order.customer === customer)).toEqual([expect.objectContaining({ orderType: "Delivery", source: "Phone", paid: false,
    delivery: expect.objectContaining({ collection: "pix", state: "waiting" }) })])
  expect(errors).toEqual([])
})
