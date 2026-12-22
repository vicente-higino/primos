import { expect, test, type Locator } from "@playwright/test"

test("Caixa settles all of a courier's delivered orders in one step", async ({ page, hasTouch }) => {
  const activate = (locator: Locator) => hasTouch ? locator.tap() : locator.click()
  const sent: Record<string, unknown>[] = []
  await page.route("**/api/cash", async route => {
    sent.push(route.request().postDataJSON())
    await route.fulfill({ json: { ok: true } })
  })
  await page.goto("/tests/browser/cash.html")
  const dialog = page.getByRole("dialog")
  await expect(dialog.getByText("Acerto · Ana Teste")).toBeVisible()
  const list = dialog.getByLabel("Entregas para acerto")
  await expect(list).toContainText("3 entregas para acerto")
  await expect(list).not.toContainText("#24")
  const all = dialog.getByRole("button", { name: "Acertar todas · R$ 95,00" })
  const one = dialog.getByRole("button", { name: "Acertar só #22 · R$ 30,00" })
  await expect(one).toBeVisible()
  expect((await all.boundingBox())!.height).toBeGreaterThanOrEqual(48)
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await activate(all)
  await expect.poll(() => sent.at(-1)).toEqual({ action: "settle", shiftId: 7, courierId: 1,
    orders: [{ orderId: "d21", revision: 0 }, { orderId: "d22", revision: 0 }, { orderId: "d23", revision: 0 }] })
  await expect(page.getByText("Acerto registrado · 3 pedidos")).toBeVisible()
})

test("Caixa lists pending settlements per courier and receipt details load outside the live list", async ({ page, hasTouch }) => {
  const activate = (locator: Locator) => hasTouch ? locator.tap() : locator.click()
  let fail = true
  await page.route("**/api/cash/receipts/*/items", async route => {
    if (fail) { fail = false; return route.fulfill({ status: 503, json: { error: "x" } }) }
    await route.fulfill({ json: { demo: false, lines: [{ id: "l1", name: "X-Teste", quantity: 2, stations: ["Grill"], notes: "Sem picles" }] } })
  })
  await page.goto("/tests/browser/cash.html?order=")
  const pending = page.getByRole("group", { name: "Acertos pendentes" }).getByRole("button")
  await expect(pending).toHaveCount(1)
  await expect(pending).toContainText("Ana Teste · 3 entregas")
  await expect(pending).toContainText("Dinheiro R$ 40,00 · Pix R$ 30,00 · Cartão R$ 25,00")
  expect((await pending.boundingBox())!.height).toBeGreaterThanOrEqual(48)
  await activate(pending)
  const dialog = page.getByRole("dialog")
  await expect(dialog.getByText("Acerto · Ana Teste")).toBeVisible()
  await expect(dialog.getByLabel("Entregas para acerto")).toContainText("Recebido R$ 50,00 · Troco R$ 10,00")
  await expect(dialog.getByText("Dinheiro a conferir com o motoboy")).toBeVisible()
  await activate(dialog.getByRole("button", { name: "Fechar" }))

  // Settled receipts: reversed ones stay out of the courier total; tapping the courier filters the list.
  const settled = page.getByRole("group", { name: "Filtrar recebimentos por motoboy" }).getByRole("button")
  await expect(settled).toContainText("Ana Teste · 2 entregas")
  await expect(settled).toContainText("Dinheiro R$ 42,50 · Pix R$ 18,00")
  await expect(settled).toContainText("R$ 60,50")
  await activate(settled)
  await expect(settled).toHaveAttribute("aria-pressed", "true")
  await expect(page.getByRole("heading", { name: "Recebimentos · Ana Teste (3)" })).toBeVisible()
  await expect(page.getByRole("button", { name: /^#14/ })).toHaveCount(0)
  await activate(page.getByRole("button", { name: /^#11/ }))
  const receipt = page.getByRole("dialog")
  await expect(receipt.getByRole("alert")).toHaveText("Não foi possível carregar os itens.")
  await activate(receipt.getByRole("button", { name: "Tentar novamente" }))
  await expect(receipt.getByLabel("Itens do pedido")).toContainText("2×X-Teste")
  await expect(receipt.getByText("Sem picles")).toBeVisible()
  await expect(receipt.getByText("Itens indisponíveis nesta tela.")).toHaveCount(0)
  expect(await receipt.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
})

test("Histórico de turnos is a Back step, and Voltar ao caixa steps back rather than adding one", async ({ page, hasTouch }) => {
  const activate = (locator: Locator) => hasTouch ? locator.tap() : locator.click()
  await page.route("**/api/cash/history**", route => route.fulfill({ json: { shifts: [], more: false } }))
  await page.goto("/tests/browser/cash.html?order=")
  const heading = page.getByRole("heading", { level: 1 })
  await expect(heading).toHaveText("Caixa")
  const start = await page.evaluate(() => history.length)
  await activate(page.getByRole("button", { name: "Histórico de turnos" }))
  await expect(heading).toHaveText("Histórico de turnos")
  await page.reload()
  await expect(heading).toHaveText("Histórico de turnos")
  await page.goBack()
  await expect(heading).toHaveText("Caixa")
  await page.goForward()
  await expect(heading).toHaveText("Histórico de turnos")

  await activate(page.getByRole("button", { name: "Voltar ao caixa" }))
  await expect(heading).toHaveText("Caixa")
  expect(await page.evaluate(() => history.length)).toBe(start + 1)
  // Forward returns to the list Voltar left, as the browser's own Back would allow.
  await page.goForward()
  await expect(heading).toHaveText("Histórico de turnos")
})

test("Closing lists what is left unpaid and hides the expected cash until the count is confirmed", async ({ page, hasTouch }) => {
  const activate = (locator: Locator) => hasTouch ? locator.tap() : locator.click()
  const sent: Record<string, unknown>[] = []
  await page.route("**/api/cash", async route => {
    sent.push(route.request().postDataJSON())
    await route.fulfill({ json: { ok: true } })
  })
  await page.goto("/tests/browser/cash.html?order=")
  await expect(page.getByText("Dinheiro esperado").locator("..")).toContainText("R$ 100,00")
  await activate(page.getByRole("button", { name: "Fechar caixa" }))
  const open = page.getByRole("region", { name: "Pendências do turno" })
  await expect(open).toContainText("Acerto · Ana Teste#21, #22, #23R$ 95,00")
  await expect(open).toContainText("Em rota, a receber#24R$ 50,00")
  await expect(page.getByText("Dinheiro esperado").locator("..")).toContainText("Após o fechamento")
  await page.getByLabel("Dinheiro contado (R$)").fill("98,00")
  await expect(page.getByText("Diferença")).toHaveCount(0)
  await activate(page.getByRole("button", { name: "Conferir valor" }))
  expect(sent).toHaveLength(0)
  await expect(page.getByText("Diferença")).toHaveCount(0)
  // A mistyped count can still be corrected, and focus follows for keyboards.
  await expect(page.getByRole("button", { name: "Corrigir valor" })).toBeFocused()
  await activate(page.getByRole("button", { name: "Corrigir valor" }))
  await expect(page.getByLabel("Dinheiro contado (R$)")).toBeFocused()
  await page.getByLabel("Dinheiro contado (R$)").fill("89,00")
  await activate(page.getByRole("button", { name: "Conferir valor" }))
  await activate(page.getByRole("button", { name: "Confirmar fechamento" }))
  await expect.poll(() => sent.at(-1)).toEqual({ action: "close", counted: "89,00", shiftId: 7, paymentCount: 4, correctionCount: 0 })
})

test("An operator without access to every shift never sees the expected cash of the open one", async ({ page }) => {
  await page.goto("/tests/browser/cash.html?order=&operator")
  await expect(page.getByText("Dinheiro esperado").locator("..")).toContainText("Após o fechamento")
  await expect(page.locator("#statement dt").filter({ hasText: /^Dinheiro$/ })).toHaveCount(0)
})

test("Closed shifts print the closing summary and older receipts", async ({ page, hasTouch }) => {
  const activate = (locator: Locator) => hasTouch ? locator.tap() : locator.click()
  await page.goto("/tests/browser/cash.html?order=")
  const shift = await page.evaluate(() => (window as unknown as { drawer: object }).drawer)
  await page.route("**/api/cash/history**", route => route.fulfill({ json: { more: false, shifts: [{ ...shift, id: 6,
    closedAt: new Date().toISOString(), closedBy: "caixa", counted: 98, difference: -2 }] } }))
  const lines = [{ id: "l1", name: "X-Teste", quantity: 2, stations: ["Grill"] }]
  await page.route("**/api/cash/receipts/*/items", route => route.fulfill({ json: { demo: false, lines, order: { id: "old4", number: "14", source: "Counter",
    orderType: "Pickup", customer: "", status: "completed", paid: true, total: 12, revision: 0, lines, stationTasks: [], createdAt: new Date().toISOString(),
    promisedAt: new Date().toISOString(), receipt: { id: 14, method: "cash", remaining: 12 } } } }))
  await activate(page.getByRole("button", { name: "Histórico de turnos" }))
  await activate(page.getByRole("button", { name: "Imprimir fechamento" }))
  const paper = page.frameLocator('iframe[title="Prévia da impressão"]')
  await expect(paper.getByText("Turno #6")).toBeVisible()
  await expect(paper.getByText("Diferença").locator("..")).toContainText("R$ 2,00")
  await expect(page.getByRole("button", { name: "Imprimir turno #6" })).toBeEnabled()
  await activate(page.getByRole("button", { name: "Fechar" }))
  await activate(page.getByRole("button", { name: /^#14/ }))
  await activate(page.getByRole("button", { name: "Imprimir comprovante" }))
  await expect(paper.getByText("Total · R$ 12,00")).toBeVisible()
  await expect(paper.getByText("X-Teste")).toBeVisible()
})
