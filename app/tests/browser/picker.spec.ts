import { expect, test, type Locator } from "@playwright/test"

test("Removals and add-ons share one header layout with the count on the right", async ({ page, hasTouch }, info) => {
  const activate = (locator: Locator) => hasTouch ? locator.tap() : locator.click()
  await page.goto("/tests/browser/picker.html")
  const removals = page.locator("summary").filter({ hasText: "Retirar ingredientes" })
  const extras = page.locator("summary").filter({ hasText: "Adicionais" })
  const removedCount = removals.getByText(/^\d+\/\d+$/)
  const extraCount = extras.getByText(/^\d+\/\d+$/)
  await expect(removedCount).toHaveText(/^0\/\d+$/)
  await expect(extraCount).toHaveText("0/7")
  for (const summary of [removals, extras]) expect((await summary.boundingBox())!.height).toBeGreaterThanOrEqual(48)
  // Both counts end at the same right edge.
  const [a, b] = [await removedCount.boundingBox(), await extraCount.boundingBox()]
  expect(Math.abs(a!.x + a!.width - (b!.x + b!.width))).toBeLessThan(1)

  await activate(removals)
  await activate(page.getByRole("button", { name: "Ketchup" }))
  await expect(removedCount).toHaveText(/^1\/\d+$/)
  await activate(extras)
  await activate(page.getByRole("button", { name: /^Acrescentar / }).first())
  await expect(extraCount).toHaveText("1/7")
  // A chosen count is filled, an untouched one stays plain.
  const fill = (count: Locator) => count.evaluate(el => getComputedStyle(el).backgroundColor)
  expect(await fill(extraCount)).not.toBe("rgba(0, 0, 0, 0)")
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: info.outputPath("picker-sections.png"), fullPage: true })
})

test("Option names swap meats, add one more of the chosen meat and add add-ons", async ({ page, hasTouch }, info) => {
  const activate = (locator: Locator) => hasTouch ? locator.tap() : locator.click()
  const button = (name: string) => page.getByRole("button", { name, exact: true })
  await page.goto("/tests/browser/picker.html")
  const legend = page.locator("legend").filter({ hasText: "Carnes" })
  await expect(legend).toHaveText("Carnes · 2/3 (mín. 2)")
  await activate(button("Trocar para Frango"))
  await expect(legend).toHaveText("Carnes · 2/3 (mín. 2)")
  await expect(button("Diminuir Bovina")).toBeDisabled()
  // Frango now holds both units, so its name adds a third, up to the maximum.
  await activate(button("Mais 1 · Frango"))
  await expect(legend).toHaveText("Carnes · 3/3 (mín. 2)")
  await expect(button("Mais 1 · Frango")).toBeDisabled()
  await activate(button("Trocar para Premium"))
  await expect(legend).toHaveText("Carnes · 3/3 (mín. 2)")
  await expect(button("Diminuir Frango")).toBeDisabled()

  await activate(page.locator("summary").filter({ hasText: "Adicionais" }))
  const extra = page.locator("details").filter({ hasText: "Adicionais" }).getByRole("button", { name: /^Mais 1 · / }).first()
  expect((await extra.boundingBox())!.height).toBeGreaterThanOrEqual(48)
  await activate(extra)
  await activate(extra)
  await expect(page.locator("summary").filter({ hasText: "Adicionais" })).toContainText("2/7")

  const note = page.getByLabel(/^Observação ·/)
  const empty = (await note.boundingBox())!.height
  await note.fill("Sem sal na carne")
  await expect(page.getByText("16/140")).toBeVisible()
  expect((await note.boundingBox())!.height).toBe(empty)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: info.outputPath("picker-names.png"), fullPage: true })
})
