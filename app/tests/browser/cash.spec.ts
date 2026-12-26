import { expect, test, type Locator, type Page } from "@playwright/test"

const requestId = expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)

/** What the live list would bring from the server. */
const change = (page: Page, shift: object) => page.evaluate(next => (window as unknown as { setShift: (change: object) => void }).setShift(next), shift)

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
    orders: [{ orderId: "d21", revision: 0 }, { orderId: "d22", revision: 0 }, { orderId: "d23", revision: 0 }], requestId })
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
  await expect(dialog.getByRole("heading", { name: "Acerto · Ana Teste" })).toBeVisible()
  // Each delivery shows only there, and opens by itself.
  await expect(page.getByRole("group", { name: "Pedidos a receber" })).toHaveCount(0)
  await activate(dialog.getByRole("button", { name: /^#22/ }))
  await expect(dialog.getByRole("button", { name: "Acertar só #22 · R$ 30,00" })).toBeVisible()
  await activate(dialog.getByRole("button", { name: "Fechar" }))
  await activate(pending)
  await expect(dialog.getByLabel("Entregas para acerto")).toContainText("Recebido R$ 50,00 · Troco R$ 10,00")
  await expect(dialog.getByText("Dinheiro a conferir com o entregador")).toBeVisible()
  await activate(dialog.getByRole("button", { name: "Fechar" }))

  // Settled receipts: reversed ones stay out of the courier total; tapping the courier filters the list.
  const settled = page.getByRole("group", { name: "Filtrar recebimentos por entregador" }).getByRole("button")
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

test("Closing lists what is left unpaid and hides the expected cash until the count is confirmed", async ({ page, hasTouch }, info) => {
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
  await expect.poll(() => sent.at(-1)).toEqual({ action: "close", counted: "89,00", shiftId: 7, paymentCount: 4, correctionCount: 0, requestId })

  // The live list then brings the closed shift, and the difference and the remaining cash are asked about.
  await change(page, { closedAt: new Date().toISOString(), closedBy: "caixa", counted: 89, difference: -11 })
  const dialog = page.getByRole("dialog", { name: "Caixa #7 fechado" })
  await expect(dialog).toContainText("FaltaR$ 11,00")
  const save = dialog.getByRole("button", { name: "Salvar" })
  await expect(save).toBeDisabled()
  await activate(dialog.getByRole("button", { name: "Agora não" }))
  await activate(page.getByRole("button", { name: "Completar fechamento" }))
  await activate(dialog.getByRole("button", { name: "Troco errado" }))
  const kept = dialog.getByLabel("Fica na gaveta (R$)")
  await kept.fill("1.000,00")
  await expect(dialog).toContainText("Passa do dinheiro contado, R$ 89,00.")
  await expect(save).toBeDisabled()
  await kept.fill("50")
  await expect(dialog).toContainText("Retirar da gavetaR$ 39,00")
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await page.screenshot({ path: info.outputPath("follow.png"), animations: "disabled" })
  await activate(save)
  await expect.poll(() => sent.at(-1)).toEqual({ action: "follow", shiftId: 7, kept: "50", reason: "Troco errado", requestId })
  await expect(dialog).toHaveCount(0)
  await change(page, { kept: 50, differenceReason: "Troco errado", differenceBy: "caixa" })
  await expect(page.locator("#statement")).toContainText("Ficou na gavetaR$ 50,00")
  await expect(page.getByRole("button", { name: "Completar fechamento" })).toHaveCount(0)
})

test("A payment recorded elsewhere during the count keeps the amount and asks for another check", async ({ page, hasTouch }, info) => {
  const activate = (locator: Locator) => hasTouch ? locator.tap() : locator.click()
  await page.goto("/tests/browser/cash.html?order=")
  await activate(page.getByRole("button", { name: "Fechar caixa" }))
  const dialog = page.getByRole("dialog", { name: "Fechar caixa #7" })
  await dialog.getByLabel("Dinheiro contado (R$)").fill("1.234,50")
  await activate(dialog.getByRole("button", { name: "Conferir valor" }))
  await expect(dialog.getByRole("button", { name: "Confirmar fechamento" })).toBeVisible()
  await page.evaluate(() => {
    const { drawer, setShift } = window as unknown as { drawer: { receipts: object[] }; setShift: (change: object) => void }
    setShift({ receipts: [{ ...drawer.receipts[0], id: 99, number: "99", amount: 35 }, ...drawer.receipts] })
  })
  await expect(dialog.getByRole("alert")).toContainText("Entrou recebimento durante a contagem#99 · DinheiroR$ 35,00")
  await expect(dialog.getByRole("button", { name: "Confirmar fechamento" })).toHaveCount(0)
  await expect(dialog.getByLabel("Dinheiro contado (R$)")).toHaveValue("1.234,50")
  await page.screenshot({ path: info.outputPath("late.png"), animations: "disabled" })
  await activate(dialog.getByRole("button", { name: "Conferir valor" }))
  await expect(dialog.getByRole("button", { name: "Confirmar fechamento" })).toBeVisible()
})

test("Sangria takes a common reason, refunds have their own list, and the result shows at the top", async ({ page, hasTouch }, info) => {
  const activate = (locator: Locator) => hasTouch ? locator.tap() : locator.click()
  const sent: object[] = []
  await page.route("**/api/cash", async route => {
    sent.push(route.request().postDataJSON())
    await route.fulfill({ json: { ok: true } })
  })
  await page.goto("/tests/browser/cash.html?order=&refunds")
  await page.screenshot({ path: info.outputPath("caixa.png"), animations: "disabled", fullPage: true })
  const move = page.getByRole("button", { name: "Sangria ou suprimento" })
  await expect(move).toHaveCount(1)
  for (const button of [move, page.getByRole("button", { name: "Fechar caixa" })]) {
    const box = (await button.boundingBox())!
    expect(box.height).toBeGreaterThanOrEqual(48)
    expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize()!.height)
  }
  await activate(move)
  const dialog = page.getByRole("dialog")
  await dialog.getByLabel("Retirada de dinheiro (R$)").fill("30")
  await activate(dialog.getByRole("button", { name: "Cofre" }))
  // A reason of the other kind does not follow.
  await activate(dialog.getByRole("button", { name: "Suprimento", exact: true }))
  await expect(dialog.getByRole("button", { name: "Confirmar suprimento" })).toBeDisabled()
  await activate(dialog.getByRole("button", { name: "Sangria", exact: true }))
  await activate(dialog.getByRole("button", { name: "Cofre" }))
  await activate(dialog.getByRole("button", { name: "Confirmar sangria" }))
  await expect(dialog).toHaveCount(0)
  expect(sent).toEqual([{ action: "move", shiftId: 7, correctionCount: 0, kind: "withdrawal", amount: "30", reason: "Cofre", requestId }])
  await expect(page.getByRole("status").filter({ hasText: "Sangria registrada · R$ 30,00" })).toBeInViewport()

  await activate(page.getByRole("button", { name: "Reembolsar pedido" }))
  await activate(page.getByRole("dialog").getByRole("button", { name: /^#50/ }))
  expect(await page.evaluate(() => (window as unknown as { corrected: string[] }).corrected)).toEqual(["f0", "refund"])
  await expect(dialog).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test("Opening compares the count with the cash left, and the history filters", async ({ page, hasTouch }, info) => {
  const activate = (locator: Locator) => hasTouch ? locator.tap() : locator.click()
  await page.goto("/tests/browser/cash.html?order=&left")
  await change(page, { closedAt: new Date().toISOString(), closedBy: "caixa", counted: 100, difference: 0, kept: 100 })
  await expect(page.getByText("Deixado no turno #6")).toBeVisible()
  const opening = page.getByLabel("Fundo inicial (R$)")
  await expect(opening).toHaveValue("")
  await opening.fill("190")
  await expect(page.getByRole("status").filter({ hasText: "FaltaR$ 10,00" })).toBeVisible()
  await opening.fill("200,00")
  await expect(page.getByRole("status").filter({ hasText: "Falta" })).toHaveCount(0)

  const asked: string[] = []
  await page.route("**/api/cash/history**", route => { asked.push(new URL(route.request().url()).search); return route.fulfill({ json: { shifts: [], more: false, people: ["ana", "caixa"] } }) })
  await activate(page.getByRole("button", { name: "Histórico de turnos" }))
  await activate(page.getByRole("button", { name: "Com diferença" }))
  await activate(page.getByRole("button", { name: "ana", exact: true }))
  await page.getByLabel("De", { exact: true }).fill("2026-12-10")
  await expect.poll(() => asked.at(-1)).toBe("?who=ana&from=2026-12-10&difference=1")
  await expect(page.getByText("Nenhum turno encontrado.")).toBeVisible()
  await page.getByLabel("Até", { exact: true }).fill("2026-12-09")
  await expect(page.getByText("Antes da data inicial.")).toBeVisible()
  await page.screenshot({ path: info.outputPath("filters.png"), animations: "disabled" })
  await activate(page.getByRole("button", { name: "Limpar filtros" }))
  await expect.poll(() => asked.at(-1)).toBe("")
  await expect(page.getByText("Nenhum turno fechado.")).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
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
    promisedAt: new Date().toISOString(), receipt: { id: 14, method: "cash", name: "Dinheiro", remaining: 12 } } } }))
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

test("A payment whose answer was lost survives a refresh and is never charged again", async ({ page, hasTouch }) => {
  const activate = (locator: Locator) => hasTouch ? locator.tap() : locator.click()
  const sent: { requestId: string }[] = []
  let answer: "lost" | "absent" | "saved" = "lost"
  await page.route("**/api/cash", async route => {
    sent.push(route.request().postDataJSON())
    await (answer === "lost" ? route.abort("connectionreset") : route.fulfill({ json: { ok: true } }))
  })
  await page.route("**/api/cash/requests/*", route => answer === "lost" ? route.abort("connectionreset")
    : route.fulfill({ json: { recorded: answer === "saved" } }))
  await page.goto("/tests/browser/cash.html?counter")
  await activate(page.getByRole("button", { name: /^#30/ }))
  const dialog = page.getByRole("dialog")
  await activate(dialog.getByRole("button", { name: "Dinheiro", exact: true }))
  await activate(dialog.getByRole("button", { name: "R$ 20", exact: true }))
  await expect(dialog.getByRole("status")).toContainText("RecebidoR$ 20,00TrocoR$ 8,00")
  await activate(dialog.getByRole("button", { name: /^Registrar Dinheiro/ }))

  const panel = page.getByRole("alert", { name: "Situação: Pagamento" })
  await expect(panel).toContainText("Pagamento sem confirmação")
  await expect(panel).toContainText("#30 · Dinheiro R$ 12,00 · Troco R$ 8,00")
  await expect(panel).toContainText("Não cobre de novo")
  expect((await panel.getByRole("button", { name: "Verificar agora" }).boundingBox())!.height).toBeGreaterThanOrEqual(48)
  await expect(page.getByRole("button", { name: /^#30/ })).toBeDisabled()
  expect(await page.evaluate(() => Object.values(sessionStorage).join().includes("Cliente"))).toBe(false)

  await page.reload()
  await expect(panel).toContainText("Pagamento sem confirmação")
  answer = "absent"
  await activate(panel.getByRole("button", { name: "Verificar agora" }))
  await expect(panel).toContainText("não registrado")
  expect(sent).toHaveLength(1)
  await activate(panel.getByRole("button", { name: "Registrar agora" }))
  const saved = page.getByRole("status", { name: "Situação: Pagamento" })
  await expect(saved).toContainText("registrado no servidor")
  expect(sent).toHaveLength(2)
  expect(sent[1]).toEqual(sent[0])
  await activate(saved.getByRole("button", { name: "Entendi" }))
  await expect(saved).toHaveCount(0)
  expect(await page.evaluate(() => sessionStorage.length === 0 || !Object.keys(sessionStorage).some(key => key.startsWith("primos-pending")))).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test("Rapid taps send one payment, and a very large change needs its own confirmation", async ({ page, hasTouch }, info) => {
  const activate = (locator: Locator) => hasTouch ? locator.tap() : locator.click()
  const sent: object[] = []
  await page.route("**/api/cash", async route => {
    sent.push(route.request().postDataJSON())
    await new Promise(done => setTimeout(done, 300))
    await route.fulfill({ json: { ok: true } })
  })
  await page.goto("/tests/browser/cash.html?counter")
  await activate(page.getByRole("button", { name: /^#30/ }))
  const dialog = page.getByRole("dialog")
  await expect(dialog.getByText("A receber", { exact: true }).locator("..")).toContainText("R$ 12,00")
  await activate(dialog.getByRole("button", { name: "Dinheiro", exact: true }))
  const received = dialog.getByLabel("Valor recebido (R$)")
  const submit = dialog.getByRole("button", { name: /^Registrar Dinheiro/ })
  await received.fill("10")
  await expect(dialog.getByRole("status")).toContainText("FaltaR$ 2,00")
  await expect(submit).toBeDisabled()
  await received.fill("5000")
  await expect(submit).toBeDisabled()
  await dialog.getByLabel(/Troco alto/).check()
  await expect(submit).toBeEnabled()
  // The confirmation belongs to that amount only.
  await received.fill("6000")
  await expect(submit).toBeDisabled()
  await received.fill("50")
  await expect(submit).toBeEnabled()
  await page.screenshot({ path: info.outputPath("payment.png"), animations: "disabled" })
  await submit.evaluate((button: HTMLButtonElement) => { button.click(); button.click(); button.click() })
  await expect(page.getByText("Pagamento registrado · #30 · Dinheiro R$ 12,00 · Troco R$ 38,00")).toBeVisible()
  expect(sent).toHaveLength(1)
})

test("An order paid on another screen closes its payment form with a warning", async ({ page, hasTouch }) => {
  const activate = (locator: Locator) => hasTouch ? locator.tap() : locator.click()
  await page.goto("/tests/browser/cash.html?counter")
  await activate(page.getByRole("button", { name: /^#30/ }))
  await expect(page.getByRole("button", { name: /^Registrar/ })).toBeVisible()
  await page.evaluate(() => (window as unknown as { payElsewhere: () => void }).payElsewhere())
  const alert = page.getByRole("dialog").getByRole("alert")
  await expect(alert).toContainText("Pedido já pago. Não cobre de novo.")
  await expect(alert).toContainText("Pix · R$ 12,00")
  await expect(page.getByRole("button", { name: /^Registrar/ })).toHaveCount(0)
  await activate(page.getByRole("button", { name: "Entendi" }))
  await expect(page.getByRole("dialog")).toHaveCount(0)
})

test("A manager corrects the method of a completed payment without losing it; an operator cannot", async ({ page, hasTouch }, info) => {
  const activate = (locator: Locator) => hasTouch ? locator.tap() : locator.click()
  const sent: object[] = []
  let refuse = true
  await page.route("**/api/cash/receipts/*/items", route => route.fulfill({ json: { demo: false, lines: [] } }))
  await page.route("**/api/cash", async route => {
    sent.push(route.request().postDataJSON())
    if (refuse) { refuse = false; return route.fulfill({ status: 409, json: { error: "O caixa mudou." } }) }
    await route.fulfill({ json: { ok: true } })
  })
  await page.goto("/tests/browser/cash.html?order=")
  await activate(page.getByRole("button", { name: /^#12/ }))
  const dialog = page.getByRole("dialog")
  const fix = dialog.getByRole("button", { name: "Corrigir forma de pagamento" })
  expect((await fix.boundingBox())!.height).toBeGreaterThanOrEqual(48)
  await activate(fix)
  const confirm = dialog.getByRole("button", { name: "Confirmar correção" })
  await expect(dialog.getByRole("button", { name: "Pix", exact: true })).toHaveCount(0)
  await activate(dialog.getByRole("button", { name: "Dinheiro", exact: true }))
  await activate(dialog.getByRole("button", { name: "Valor exato" }))
  await expect(confirm).toBeDisabled()
  await activate(dialog.getByRole("button", { name: "Forma errada" }))
  await page.screenshot({ path: info.outputPath("correction.png"), animations: "disabled" })
  await activate(confirm)
  await expect(dialog.getByRole("alert")).toHaveText("O caixa mudou.")
  await activate(confirm)
  await expect(page.getByText("Pagamento corrigido · #12 · Pix → Dinheiro · R$ 18,00")).toBeVisible()
  expect(sent.at(-1)).toEqual({ action: "replace", shiftId: 7, correctionCount: 0, paymentId: 12, method: "cash", methodVersion: 0, tendered: "18,00", reason: "Forma errada", requestId })

  await page.goto("/tests/browser/cash.html?order=&operator")
  await activate(page.getByRole("button", { name: /^#12/ }))
  await expect(page.getByRole("dialog")).toBeVisible()
  await expect(fix).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Estornar recebimento" })).toHaveCount(0)
})

test("A long refund list scrolls without cutting its rows, and a table without a name shows only its number", async ({ page, hasTouch }, info) => {
  await page.goto("/tests/browser/cash.html?order=&refunds")
  const open = page.getByRole("button", { name: "Reembolsar pedido" })
  await (hasTouch ? open.tap() : open.click())
  const list = page.getByRole("group", { name: "Pedidos concluídos" })
  const rows = list.getByRole("button")
  await expect(rows).toHaveCount(12)
  expect(await list.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true)
  expect(await rows.evaluateAll(all => all.filter(el => el.scrollHeight > el.clientHeight).length)).toBe(0)
  await expect(rows.nth(1)).toHaveText(/^#51Agora/)
  await list.scrollIntoViewIfNeeded()
  await page.screenshot({ path: info.outputPath("refunds.png") })
})

test("Receber fiado shows while Fiado is on or someone still owes", async ({ page }) => {
  let balance = 0, down = false
  await page.route("**/api/credit", route => down ? route.fulfill({ status: 503, json: { error: "x" } })
    : route.fulfill({ json: { enabled: false, accounts: [{ customerId: 1, name: "Cliente Teste", balance, overdue: 0 }] } }))
  const repay = page.getByRole("button", { name: "Receber fiado" })
  const load = async (more = "") => {
    const answer = more ? undefined : page.waitForResponse("**/api/credit")
    await page.goto("/tests/browser/cash.html?order=" + more)
    await answer
    await expect(page.getByRole("heading", { name: "Receber pedido" })).toBeVisible()
  }
  await load()
  await page.waitForTimeout(300)
  await expect(repay).toHaveCount(0)
  balance = 1500
  await load()
  await expect(repay).toBeVisible()
  // A debt that could not be checked must not be impossible to receive.
  down = true
  await load()
  await expect(repay).toBeVisible()
  await load("&fiado")
  await expect(repay).toBeVisible()
})
