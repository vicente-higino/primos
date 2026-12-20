import { expect, test, type Locator } from "@playwright/test"

test("Pedidos prioritizes ready tickets and keeps actions separate from details", async ({ page, hasTouch }) => {
  const activate = (locator: Locator) => hasTouch ? locator.tap() : locator.click()
  await page.goto("/tests/browser/orders.html")
  const first = page.getByRole("article").first()
  await expect(first.getByRole("heading")).toHaveText("#999")
  const summary = first.getByText("Balcão · No local · 3 itens", { exact: true })
  await expect(summary).toBeVisible()
  expect(await summary.evaluate(el => el.clientHeight <= Math.ceil(parseFloat(getComputedStyle(el).lineHeight)))).toBe(true)
  await expect(first).not.toContainText("Detalhes")
  await expect(first).toHaveCSS("border-left-width", "6px")
  await expect(first).toHaveCSS("border-left-color", await first.getByText("Pronto").evaluate(el => getComputedStyle(el).color))
  await expect(page.getByRole("article").last()).toContainText("min de atraso")

  const dialog = page.getByRole("dialog")
  const box = await first.boundingBox()
  if (!box) throw new Error("Missing ticket")
  const pointer = hasTouch ? page.touchscreen.tap.bind(page.touchscreen) : page.mouse.click.bind(page.mouse)
  await pointer(box.x + 35, box.y + 28)
  await expect(dialog).toBeVisible()
  await expect(dialog).not.toContainText("Mesa sem identificação")
  await expect(dialog).toContainText("X-tudo")
  await expect(dialog).toContainText("Total")
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await activate(dialog.getByRole("button", { name: "Fechar" }))
  await activate(first.getByText("Receber e finalizar"))
  await expect(page).toHaveTitle("payment ready")
  await expect(page.getByRole("button", { name: "Editar pedido" })).toHaveCount(0)
  await expect(dialog).toBeHidden()

  const preparing = page.getByRole("article").last()
  const green = await first.getByText("Pronto").evaluate(el => getComputedStyle(el).color)
  const receive = preparing.getByRole("button", { name: "Receber", exact: true })
  await expect(receive).toHaveCSS("background-color", green)
  await expect(receive).toHaveCSS("color", "rgb(255, 255, 255)")
  const details = preparing.getByRole("button", { name: /Detalhes/ })
  const heading = { position: { x: 35, y: 28 } }
  await (hasTouch ? details.tap(heading) : details.click(heading))
  const modalReceive = dialog.getByRole("button", { name: "Receber", exact: true })
  await expect(modalReceive).toHaveCSS("background-color", green)
  await activate(modalReceive)
  await expect(dialog).toBeHidden()
  await expect(page).toHaveTitle(/^collect /)

  await first.getByRole("button", { name: /Detalhes/ }).press("Enter")
  await expect(dialog).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(dialog).toBeHidden()
  await activate(page.getByText("Histórico", { exact: true }))
  // On one row, the search, day buttons and date field share a bottom edge and height.
  const controls = [page.getByRole("searchbox"), page.getByRole("button", { name: "Hoje" }),
    page.getByRole("button", { name: "Ontem" }), page.getByLabel("Outro dia")]
  const boxes = await Promise.all(controls.map(async control => (await control.boundingBox())!))
  if (boxes.every(box => Math.abs(box.y - boxes[1].y) < 20)) for (const box of boxes) {
    expect(Math.abs(box.y + box.height - (boxes[0].y + boxes[0].height))).toBeLessThan(1)
    expect(Math.abs(box.height - boxes[0].height)).toBeLessThan(1)
  }
  await activate(first.getByRole("button", { name: /Detalhes/ }))
  await expect(dialog.getByText("Repetir pedido")).toBeVisible()
  await expect(dialog.getByRole("button", { name: /editar|finalizar/i })).toHaveCount(0)
})

for (const paid of [false, true]) {
  test(`Pedidos highlights payment and keeps editing in details (paid=${paid})`, async ({ page, hasTouch }) => {
    const activate = (locator: Locator) => hasTouch ? locator.tap() : locator.click()
    await page.goto("/tests/browser/orders.html?scenario=" + (paid ? "paid" : "unpaid"))
    const ticket = page.getByRole("article").first()
    const dialog = page.getByRole("dialog")
    const details = ticket.getByRole("button", { name: /Detalhes/ })
    const name = paid ? "Finalizar pedido" : "Receber e finalizar"
    const handoff = ticket.getByRole("button", { name })
    await expect(handoff).toBeVisible()
    const price = ticket.getByText(/R\$/)
    const payment = ticket.getByText(paid ? "Pago" : "A receber", { exact: true })
    await expect(payment).toBeVisible()
    await expect(payment).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)")
    await expect(payment).toHaveCSS("font-weight", "700")
    const background = await payment.evaluate(el => getComputedStyle(el).backgroundColor)
    if (paid) {
      await expect(payment).toHaveCSS("color", await ticket.getByText("Pronto").evaluate(el => getComputedStyle(el).color))
      await expect(page.getByText("A receber", { exact: true })).not.toHaveCSS("background-color", background)
    }
    const receive = page.getByRole("button", { name: "Receber", exact: true })
    const handoffColor = paid ? "rgb(187, 53, 29)" : await receive.evaluate(el => getComputedStyle(el).backgroundColor)
    await expect(handoff).toHaveCSS("background-color", handoffColor)
    const rightEdge = (button: Locator) => button.evaluate(el => el.getBoundingClientRect().right)
    expect(await rightEdge(handoff)).toBeLessThan(await price.evaluate(el => el.getBoundingClientRect().left))
    expect(await rightEdge(handoff)).toBeCloseTo(await rightEdge(receive))
    const heading = { position: { x: 35, y: 28 } }
    const openDetails = () => hasTouch ? details.tap(heading) : details.click(heading)
    await openDetails()
    await expect(dialog.getByRole("button", { name })).toHaveCSS("background-color", handoffColor)
    expect(await rightEdge(dialog.getByRole("button", { name }))).toBeGreaterThan(
      await rightEdge(dialog.getByRole("button", { name: "Editar pedido" })))
    await expect(dialog.getByText(paid ? "Pago" : "A receber", { exact: true })).toHaveCSS("background-color", background)
    await activate(dialog.getByRole("button", { name: "Editar pedido" }))
    await expect(dialog).toBeHidden()
    await expect(page).toHaveTitle("edit ready")
    await openDetails()
    await activate(dialog.getByRole("button", { name }))
    await expect(dialog).toBeHidden()
    await expect(page).toHaveTitle(paid ? "finish ready" : "payment ready")
  })
}
