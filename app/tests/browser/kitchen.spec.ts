import { expect, test } from "@playwright/test"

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
