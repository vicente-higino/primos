import { expect, test, type Locator } from "@playwright/test"

test("reopened packing ticket shows only the extra unit", async ({ page }) => {
  await page.goto("/tests/browser/orders.html?scenario=kitchen")
  const lines = page.getByRole("listitem")
  await expect(lines).toHaveCount(1)
  await expect(lines).toContainText("1×")
  await expect(lines).toContainText("X-tudo")
})

test("the order note shows on the station ticket above its items", async ({ page }) => {
  await page.goto("/tests/browser/orders.html?scenario=kitchen")
  const note = page.getByText("Tudo sem sal")
  await expect(note).toBeVisible()
  await expect(note).toContainText("Obs. do pedido")
  expect((await note.boundingBox())!.y).toBeLessThan((await page.getByRole("listitem").first().boundingBox())!.y)
})

test("each combo item keeps its own changes, on screen and on paper", async ({ page, hasTouch }, info) => {
  await page.goto("/tests/browser/orders.html?scenario=combo")
  const check = async (blocks: Locator) => {
    await expect(blocks).toHaveCount(3)
    await expect(blocks.locator("span")).toHaveText(["1× X-duplo", "1× Hambúrguer"])
    await expect(blocks.nth(0).locator("strong")).toHaveText(["Sem maionese", "Sem milho", "Carne: 2× Hambúrguer"])
    await expect(blocks.nth(1).locator("strong")).toHaveText(["Sem maionese", "Carne: Hambúrguer de picanha"])
    await expect(blocks.nth(2).locator("strong")).toHaveText(["Molho: Barbecue"])
    const rules = await blocks.evaluateAll(all => all.map(el => getComputedStyle(el).borderTopWidth))
    expect(rules).toEqual(["0px", "1px", "1px"])
  }
  await check(page.locator("[data-item]"))
  await page.screenshot({ path: info.outputPath("combo.png") })
  const print = page.getByRole("button", { name: "Imprimir comanda" })
  await (hasTouch ? print.tap() : print.click())
  await check(page.getByRole("dialog", { name: "Impressão térmica" }).frameLocator("iframe").locator("[data-item]"))
  await page.screenshot({ path: info.outputPath("combo-paper.png") })
})
