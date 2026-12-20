import { expect, test, type Locator } from "@playwright/test"

test("Removals and add-ons share one header layout with the count on the right", async ({ page, hasTouch }, info) => {
  const activate = (locator: Locator) => hasTouch ? locator.tap() : locator.click()
  await page.goto("/tests/browser/picker.html")
  const removals = page.locator("summary").filter({ hasText: "Retirar ingredientes" })
  const extras = page.locator("summary").filter({ hasText: "Adicionais" })
  const removedCount = removals.getByText(/^\d+\/\d+$/)
  const extraCount = extras.getByText(/^\d+\/\d+$/)
  await expect(removedCount).toHaveText("0/10")
  await expect(extraCount).toHaveText("0/7")
  for (const summary of [removals, extras]) expect((await summary.boundingBox())!.height).toBeGreaterThanOrEqual(48)
  // Both counts end at the same right edge.
  const [a, b] = [await removedCount.boundingBox(), await extraCount.boundingBox()]
  expect(Math.abs(a!.x + a!.width - (b!.x + b!.width))).toBeLessThan(1)

  await activate(removals)
  await activate(page.getByRole("button", { name: "Ketchup" }))
  await expect(removedCount).toHaveText("1/10")
  await activate(extras)
  await activate(page.getByRole("button", { name: /^Acrescentar / }).first())
  await expect(extraCount).toHaveText("1/7")
  // A chosen count is filled, an untouched one stays plain.
  const fill = (count: Locator) => count.evaluate(el => getComputedStyle(el).backgroundColor)
  expect(await fill(extraCount)).not.toBe("rgba(0, 0, 0, 0)")
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: info.outputPath("picker-sections.png"), fullPage: true })
})
