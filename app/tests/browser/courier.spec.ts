import { expect, test, type Locator } from "@playwright/test"

test("courier screen records delivery and failure for the courier's own stops", async ({ page, hasTouch }) => {
  const activate = (locator: Locator) => hasTouch ? locator.tap() : locator.click()
  const sent: Record<string, unknown>[] = []
  await page.route("**/api/delivery", async route => {
    sent.push(route.request().postDataJSON())
    await route.fulfill({ json: { ok: true } })
  })
  await page.goto("/tests/browser/courier.html")
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Entregas · Ana Teste")
  const stops = page.getByRole("article")
  await expect(stops.getByRole("heading")).toHaveText([/^#32/, /^#33/, /^#31/])
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)

  const road = stops.filter({ hasText: "#32" })
  await expect(road).toContainText("Troco levado R$ 10,00")
  const deliver = road.getByRole("button", { name: "Registrar entrega" })
  const fail = road.getByRole("button", { name: "Tentativa falhou" })
  expect((await deliver.boundingBox())!.height).toBeGreaterThanOrEqual(48)
  expect((await fail.boundingBox())!.y - (await deliver.boundingBox())!.y - (await deliver.boundingBox())!.height).toBeGreaterThanOrEqual(24)
  await activate(deliver)
  const cash = road.getByLabel("Dinheiro recebido (R$)")
  await expect(cash).toHaveValue("50,00")
  await expect(road).toContainText("Troco R$ 10,00")
  await activate(road.getByRole("button", { name: "Confirmar entrega" }))
  await expect.poll(() => sent.at(-1)).toEqual({ orderId: "c32", version: 2, action: "deliver", tendered: "50,00" })

  const failed = stops.filter({ hasText: "#33" })
  await expect(failed).toContainText("min de atraso")
  await activate(failed.getByRole("button", { name: "Registrar retorno" }))
  await failed.getByLabel("Motivo do retorno").fill("Cliente ausente")
  await activate(failed.getByRole("button", { name: "Confirmar retorno" }))
  await expect.poll(() => sent.at(-1)).toEqual({ orderId: "c33", version: 2, action: "return", reason: "Cliente ausente" })
  await expect(stops.filter({ hasText: "#31" }).getByRole("button")).toHaveCount(0)
})
