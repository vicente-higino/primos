import { expect, test } from "@playwright/test"

// Playwright hides scrollbars by default, which would also hide the shift.
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } })

test("Opening and closing an item does not move the controls sideways", async ({ page, hasTouch }, info) => {
  await page.goto("/tests/browser/picker.html?complete")
  if (hasTouch) await page.getByRole("button", { name: /^Pedido \(/ }).tap()
  const pane = page.getByRole("region", { name: "Itens do pedido" })
  const name = pane.getByRole("button", { name: /^X-teste/ })
  const more = pane.locator("#o1").getByRole("button", { name: /X-teste$/ }).last()
  const overflows = () => pane.evaluate(el => el.scrollHeight > el.clientHeight)
  const activate = () => hasTouch ? name.tap() : name.click()

  await expect(name).toHaveAttribute("aria-expanded", "false")
  expect(await overflows()).toBe(false)
  const before = (await more.boundingBox())!
  await activate()
  await expect(name).toHaveAttribute("aria-expanded", "true")
  expect(await overflows()).toBe(true)
  // Desktop scrollbars take up space; without one this test would prove nothing.
  if (!hasTouch) expect(await pane.evaluate(el => (el as HTMLElement).offsetWidth - el.clientWidth)).toBeGreaterThan(0)
  const open = (await more.boundingBox())!
  expect([open.x, open.width]).toEqual([before.x, before.width])
  await page.screenshot({ path: info.outputPath("picker-scrollbar.png") })
  await activate()
  await expect(name).toHaveAttribute("aria-expanded", "false")
  const closed = (await more.boundingBox())!
  expect([closed.x, closed.width]).toEqual([before.x, before.width])
})
