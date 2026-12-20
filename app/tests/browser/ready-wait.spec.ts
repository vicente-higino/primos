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
  await expect(cold).not.toHaveCSS("border-left-color", await colorOf(coldWait))

  const recentWait = recent.getByText("Pronto há 3 min")
  await expect(recentWait).toBeVisible()
  await expect(recentWait).toHaveCSS("font-weight", "700")
  await expect(recent).toHaveCSS("border-left-color", await colorOf(recentWait))
  await expect(coldWait).toHaveCSS("color", await colorOf(recentWait))
  await expect(rows.getByText("Pronto", { exact: true })).toHaveCount(0)

  await expect(rows.nth(2)).toContainText("min de atraso")
  await expect(rows.nth(2)).toContainText("Chapa")
  await expect(cold).not.toContainText("Chapa")
  await expect(recent).not.toContainText("Chapa")
  const details = recent.getByRole("button", { name: /Detalhes/ })
  const heading = { position: { x: 35, y: 28 } }
  await (hasTouch ? details.tap(heading) : details.click(heading))
  const dialog = page.getByRole("dialog")
  await expect(dialog).toContainText("Chapa")
  await expect(dialog).toContainText("Pronto há 3 min")
  await expect(dialog.getByText("Pronto", { exact: true })).toHaveCount(0)
  await page.keyboard.press("Escape")
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)

  // The handoff still works from the flagged ticket.
  const handoff = cold.getByText("Receber e finalizar")
  await (hasTouch ? handoff.tap() : handoff.click())
  await expect(page).toHaveTitle("payment cold")
})

test("Pedidos keeps the selected filter distinct from the status backgrounds", async ({ page, hasTouch }) => {
  await page.goto("/tests/browser/orders.html?scenario=wait")
  const filters = page.getByRole("group", { name: "Situação do pedido" })
  const all = filters.getByRole("button", { name: /Todos/ })
  const ready = filters.getByRole("button", { name: /Pronto/ })
  await expect(all).toHaveAttribute("aria-pressed", "true")
  const colors = await filters.getByRole("button").evaluateAll(nodes => nodes.map(el => getComputedStyle(el).backgroundColor))
  expect(new Set(colors).size).toBe(5)
  for (const button of [filters.getByText(/Atrasados/), filters.getByText(/Novo/), filters.getByText(/Em preparo/), all, ready]) {
    const tone = await colorOf(button)
    await (hasTouch ? button.tap() : button.click())
    await expect(button).toHaveCSS("background-color", tone)
    await expect(button).toHaveCSS("color", "rgb(255, 255, 255)")
  }
  await expect(page.getByRole("article")).toHaveCount(2)
})
