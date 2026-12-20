import { test, expect, type Locator } from "@playwright/test"

for (const kitchen of [true, false]) test(kitchen ? "print outstanding packing work" : "print a split payment receipt", async ({ page, hasTouch }, info) => {
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click()
  await page.goto("/tests/browser/orders.html?scenario=" + (kitchen ? "kitchen" : "paid"))
  if (!kitchen) await tap(page.getByRole("button", { name: "Detalhes do pedido 999" }))
  await tap(page.getByRole("button", { name: kitchen ? "Imprimir comanda" : "Imprimir comprovante" }))
  const modal = page.getByRole("dialog", { name: "Impressão térmica" })
  const slip = modal.frameLocator("iframe").locator("main")
  await expect(slip).toContainText("SEM VALOR FISCAL")
  await expect(slip).toContainText("X-tudo")
  if (kitchen) {
    await expect(slip).toContainText("Embalagem")
    await expect(slip).toContainText("Revisão 1")
    await expect(slip).toContainText("Tudo sem sal")
    await expect(slip.locator("li")).toHaveCount(1)
    await expect(slip).not.toContainText(/R\$|Marina|Batata/)
  } else {
    await expect(slip).toContainText("Pix · R$ 10,00")
    await expect(slip).toContainText("Dinheiro · R$ 30,00")
    await expect(slip).toContainText("Pago")
  }
  for (const width of ["80", "58"]) {
    await tap(modal.getByRole("button", { name: width + " mm" }))
    expect(await slip.evaluate(el => el.scrollWidth)).toBeLessThanOrEqual(width === "80" ? 273 : 182)
    await page.screenshot({ path: info.outputPath(width + ".png") })
    expect(await modal.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  }
  await slip.evaluate(el => { window.print = () => el.setAttribute("data-printed", "yes") })
  await tap(modal.getByRole("button", { name: /^Imprimir #/ }))
  await expect(slip).toHaveAttribute("data-printed", "yes")
  await tap(modal.getByRole("button", { name: "Fechar" }))
  await expect(modal).toHaveCount(0)
  if (!kitchen) await expect(page.getByRole("dialog", { name: "Pedido 999" })).toBeVisible()
})
