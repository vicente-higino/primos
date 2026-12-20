import { expect, test, type Locator } from "@playwright/test"

test("Caixa settles all of a courier's delivered orders in one step", async ({ page, hasTouch }) => {
  const activate = (locator: Locator) => hasTouch ? locator.tap() : locator.click()
  const sent: Record<string, unknown>[] = []
  await page.route("**/api/cash", async route => {
    sent.push(route.request().postDataJSON())
    await route.fulfill({ json: { ok: true } })
  })
  await page.goto("/tests/browser/cash.html")
  const dialog = page.getByRole("dialog")
  await expect(dialog.getByText("Acerto · Ana Teste")).toBeVisible()
  const list = dialog.getByLabel("Entregas para acerto")
  await expect(list).toContainText("3 entregas para acerto")
  await expect(list).not.toContainText("#24")
  const all = dialog.getByRole("button", { name: "Acertar todas · R$ 95,00" })
  const one = dialog.getByRole("button", { name: "Acertar só #22 · R$ 30,00" })
  await expect(one).toBeVisible()
  expect((await all.boundingBox())!.height).toBeGreaterThanOrEqual(48)
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await activate(all)
  await expect.poll(() => sent.at(-1)).toEqual({ action: "settle", shiftId: 7, courierId: 1,
    orders: [{ orderId: "d21", revision: 0 }, { orderId: "d22", revision: 0 }, { orderId: "d23", revision: 0 }] })
  await expect(page.getByText("Acerto registrado · 3 pedidos")).toBeVisible()
})
