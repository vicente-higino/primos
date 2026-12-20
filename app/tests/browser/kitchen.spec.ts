import { expect, test } from "@playwright/test"

test("reopened packing ticket shows only the extra unit", async ({ page }) => {
  await page.goto("/tests/browser/orders.html?scenario=kitchen")
  const lines = page.getByRole("listitem")
  await expect(lines).toHaveCount(1)
  await expect(lines).toContainText("1×")
  await expect(lines).toContainText("X-tudo")
})
