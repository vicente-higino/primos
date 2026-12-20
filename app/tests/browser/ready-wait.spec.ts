import { expect, test, type Locator } from "@playwright/test"

const colorOf = (locator: Locator) => locator.evaluate(el => getComputedStyle(el).color)

test("Pedidos shows how long ready tickets have waited and flags the long wait", async ({ page, hasTouch }) => {
  await page.goto("/tests/browser/orders.html?scenario=wait")
  const rows = page.getByRole("article")
  // Longest wait first, then the other ready ticket, then the late one.
  await expect(rows.getByRole("heading")).toHaveText(["#997", "#998", /^#/])
  const [cold, recent] = [rows.nth(0), rows.nth(1)]

  const coldWait = cold.getByText("Pronto há 14 min")
  await expect(coldWait).toBeVisible()
  await expect(coldWait).toHaveCSS("font-weight", "700")
  await expect(cold).toHaveCSS("border-left-width", "6px")
  await expect(cold).toHaveCSS("border-left-color", await colorOf(coldWait))

  const recentWait = recent.getByText("Pronto há 3 min")
  await expect(recentWait).toBeVisible()
  await expect(recentWait).not.toHaveCSS("font-weight", "700")
  await expect(recent).toHaveCSS("border-left-color", await colorOf(recent.getByText("Pronto", { exact: true })))
  expect(await colorOf(coldWait)).not.toBe(await colorOf(recent.getByText("Pronto", { exact: true })))

  await expect(rows.nth(2)).toContainText("min de atraso")
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)

  // The handoff still works from the flagged ticket.
  const handoff = cold.getByText("Receber e finalizar")
  await (hasTouch ? handoff.tap() : handoff.click())
  await expect(page).toHaveTitle("payment cold")
})
