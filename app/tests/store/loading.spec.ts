import { expect, test } from "@playwright/test"

test("a slow store shows a centred wheel and says what is happening", async ({ page }, info) => {
  let release = () => {}
  const wait = new Promise<void>(done => { release = done })
  await page.route(/\/api\/store\/(menu|account)$/, async route => { await wait; await route.continue().catch(() => {}) })
  await page.goto("/")
  const status = page.getByRole("status").filter({ hasText: "Abrindo o cardápio…" }), wheel = status.locator(".spin")
  await expect(status).toBeVisible()
  const box = (await wheel.boundingBox())!, size = page.viewportSize()!
  expect(Math.abs(box.x + box.width / 2 - size.width / 2)).toBeLessThan(10)
  expect(Math.abs(box.y + box.height / 2 - size.height / 2)).toBeLessThan(60)
  await page.screenshot({ path: info.outputPath("cardapio.png") })
  release()
  await expect(status).toHaveCount(0)
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
})
