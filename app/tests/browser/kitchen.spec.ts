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

test("a pizza's drink leads the ticket of a station the restaurant created", async ({ page, hasTouch }, info) => {
  await page.goto("/tests/browser/orders.html?scenario=drink")
  const check = async (lines: Locator) => {
    await expect(lines).toHaveCount(2)
    await expect(lines.nth(0)).toHaveText("2×Coca-Cola 2 LCom Pizza Gigante 45cm")
    await expect(lines.nth(1)).toHaveText("4×Guaraná 1,5 LCom Pizza Média 30cmBem gelado")
  }
  await check(page.getByRole("listitem"))
  await page.screenshot({ path: info.outputPath("drink.png") })
  const print = page.getByRole("button", { name: "Imprimir comanda" })
  await (hasTouch ? print.tap() : print.click())
  await check(page.getByRole("dialog", { name: "Impressão térmica" }).frameLocator("iframe").getByRole("listitem"))
})

for (const scenario of ["board", "station"]) {
  test("deadline warnings on " + scenario, async ({ page, hasTouch }) => {
    await page.route("**/api/**", route => route.fulfill({ json: [] }))
    await page.goto("/tests/browser/orders.html?scenario=" + scenario)
    const tickets = page.getByRole("article")
    await expect(tickets).toHaveCount(3)
    await expect(page.getByText("1 próximo do prazo", { exact: true }).last()).toBeVisible()
    await expect(page.getByText(/^1 atrasado/).last()).toBeVisible()
    await expect(tickets.nth(0)).toContainText("10 min de atraso")
    await expect(tickets.nth(1)).toContainText("Prazo em 5 min")
    await expect(tickets.nth(2)).toContainText(/Prazo \d\d:\d\d/)
    const colors = await tickets.evaluateAll(items => items.map(item => getComputedStyle(item).borderTopColor))
    expect(new Set(colors).size).toBe(3)
    if (scenario === "board") {
      const choose = (button: Locator) => hasTouch ? button.tap() : button.click()
      await choose(page.getByRole("button", { name: /Fritura/ }))
      await expect(page.getByText("0 na fila")).toBeVisible()
      await choose(page.getByRole("button", { name: /Chapa/ }))
      await expect(page.getByText("1 próximo do prazo").last()).toBeVisible()
    }
    await tickets.nth(1).scrollIntoViewIfNeeded()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  })
}
