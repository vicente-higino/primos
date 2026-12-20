import { expect, test, type Locator } from "@playwright/test"

const colorOf = (locator: Locator) => locator.evaluate(el => getComputedStyle(el).color)

test("Pedidos rows carry their status colour on the left border, and late wins over Em preparo", async ({ page }) => {
  await page.goto("/tests/browser/orders.html?scenario=colors")
  const row = (number: string) => page.getByRole("article").filter({ has: page.getByRole("heading", { name: new RegExp(`^#${number}\\b`) }) })

  // Em preparo and on time: blue, the colour of its status text.
  const cooking = row("996")
  const preparing = cooking.getByText("Em preparo (5 min)", { exact: true })
  await expect(cooking.getByText(/^Prazo /)).toBeVisible()
  await expect(cooking).toHaveCSS("border-left-width", "6px")
  await expect(cooking).toHaveCSS("border-left-color", await colorOf(preparing))

  // Em preparo and late: red, the colour of the delay.
  const late = page.locator("article[data-late]")
  await expect(late).toHaveCount(1)
  await expect(late.getByText("10 min de atraso", { exact: true })).toBeVisible()
  const blue = await colorOf(preparing)
  await expect(late).toHaveCSS("border-left-color", await colorOf(late.getByText(/min de atraso/)))
  expect(await late.evaluate(el => getComputedStyle(el).borderLeftColor)).not.toBe(blue)

  // Pronto: green, the colour of its status text.
  const ready = row("999")
  const readyLabel = ready.getByText("Pronto (2 min)", { exact: true })
  await expect(ready).toHaveCSS("border-left-color", await colorOf(readyLabel))
  expect(await ready.evaluate(el => getComputedStyle(el).borderLeftColor)).not.toBe(blue)

  const fresh = row("995").getByText("Novo (15 min)", { exact: true })
  await expect(row("995").getByText(/^Prazo /)).toBeVisible()
  await expect(row("995")).toHaveCSS("border-left-width", "6px")
  await expect(row("995")).toHaveCSS("border-left-color", await colorOf(fresh))
  await expect(fresh).toHaveCSS("color", await colorOf(page.getByRole("button", { name: /^Novo\s*1/ })))
  const labels = [readyLabel, preparing, fresh]
  const edges = await Promise.all(labels.map(label => label.evaluate(el => {
    const rect = el.getBoundingClientRect()
    return getComputedStyle(el).textAlign === "right" ? rect.right : rect.left
  })))
  expect(Math.max(...edges) - Math.min(...edges)).toBeLessThan(1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test("Pedidos shows no minutes for statuses under a minute old", async ({ page }) => {
  await page.goto("/tests/browser/orders.html?scenario=just")
  const row = (number: string) => page.getByRole("article").filter({ has: page.getByRole("heading", { name: new RegExp(`^#${number}\\b`) }) })
  await expect(row("994").getByText("Novo", { exact: true })).toBeVisible()
  await expect(row("993").getByText("Pronto", { exact: true })).toBeVisible()
  await expect(page.getByRole("article").filter({ hasText: /\(0\s*min\)|há 0/ })).toHaveCount(0)
})
