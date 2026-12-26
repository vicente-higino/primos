import { expect, test, type Locator } from "@playwright/test"

test("Entregas lists the next action first and filters by courier with buttons", async ({ page, hasTouch }, info) => {
  const activate = (locator: Locator) => hasTouch ? locator.tap() : locator.click()
  await page.goto("/tests/browser/deliveries.html")
  const rows = page.getByRole("article")
  await expect(rows.getByRole("heading")).toHaveText([/^#15/, /^#14/, /^#16/, /^#12/, /^#11/, /^#13/])
  await expect(page.getByRole("button", { name: /Em aberto/ })).toContainText("6")
  await expect(page.getByRole("button", { name: /Para acerto/ })).toContainText("1")
  await expect(rows.nth(4)).toContainText(/saiu há 2[12]\s*min/)
  await expect(rows.nth(4)).toContainText("atrasado")
  for (const [name, count] of [["Sem entregador", 1], ["Prontos para sair", 2], ["Na cozinha", 1], ["Em rota", 1], ["Para acerto", 1]] as const)
    await expect(page.getByRole("region", { name, exact: true }).getByRole("article")).toHaveCount(count)
  await expect(rows.filter({ hasText: "#16" })).toContainText("Paga com R$ 50,00 · Troco R$ 10,00")
  await expect(rows.first().getByRole("button", { name: /^Ana Teste/ })).toContainText("1 em rota")
  await expect(rows.first().getByRole("button", { name: /^Bruno Teste/ })).toContainText("2 para sair")
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  // The next order is in sight without scrolling.
  expect((await rows.first().boundingBox())!.y).toBeLessThan(hasTouch ? 620 : 300)
  if (!hasTouch) for (const row of await rows.all()) expect((await row.boundingBox())!.height).toBeLessThan(140)
  await page.screenshot({ path: info.outputPath("entregas.png"), fullPage: true })

  await expect(rows.first().getByRole("button", { name: "Cancelar pedido" })).toHaveCount(0)
  await activate(rows.first().getByRole("button", { name: "Mais ações de #15" }))
  await page.screenshot({ path: info.outputPath("mais.png") })
  const phone = rows.first().getByRole("link", { name: "(21) 99999-0015" })
  await expect(phone).toHaveAttribute("href", "tel:21999990015")
  expect((await phone.boundingBox())!.height).toBeGreaterThanOrEqual(48)

  const filter = page.getByRole("group", { name: "Entregador", exact: true })
  await expect(filter.getByRole("button")).toHaveText(["Todos", "Ana Teste", "Bruno Teste"])
  await expect(page.getByRole("combobox")).toHaveCount(0)
  await activate(filter.getByRole("button", { name: "Bruno Teste" }))
  await expect(rows.getByRole("heading")).toHaveText([/^#14/, /^#16/, /^#13/])
  await activate(page.getByRole("button", { name: "Limpar filtros" }))
  await expect(rows).toHaveCount(6)

  await activate(rows.first().getByRole("button", { name: "Mais ações de #15" }))
  const cancel = rows.first().getByRole("button", { name: "Cancelar pedido" })
  const edit = rows.first().getByRole("button", { name: "Editar pedido" })
  const [far, near] = [(await cancel.boundingBox())!, (await edit.boundingBox())!]
  expect(Math.max(far.y - near.y - near.height, far.x - near.x - near.width)).toBeGreaterThanOrEqual(24)

  const late = page.getByRole("button", { name: "1 fora do prazo" })
  expect((await late.boundingBox())!.height).toBeGreaterThanOrEqual(48)
  await activate(late)
  await expect(late).toHaveAttribute("aria-pressed", "true")
  await expect(rows.getByRole("heading")).toHaveText([/^#11/])
  await activate(late)
  await expect(rows).toHaveCount(6)
})

test("Entregas records a failure, and reassigns from Mais", async ({ page, hasTouch }) => {
  const activate = (locator: Locator) => hasTouch ? locator.tap() : locator.click()
  const sent: Record<string, unknown>[] = []
  await page.route("**/api/delivery", async route => {
    sent.push(route.request().postDataJSON())
    await route.fulfill({ json: { ok: true } })
  })
  await page.goto("/tests/browser/deliveries.html")
  const road = page.getByRole("article").filter({ hasText: "#11" })
  await activate(road.getByRole("button", { name: "Falhou", exact: true }))
  await expect(road.getByRole("button", { name: "Confirmar falha" })).toBeDisabled()
  await activate(road.getByRole("button", { name: "Cliente ausente" }))
  await activate(road.getByRole("button", { name: "Confirmar falha" }))
  await expect.poll(() => sent.at(-1)).toMatchObject({ orderId: "d11", version: 1, action: "fail", reason: "Cliente ausente" })
  await expect(page.getByText("Falha de #11 registrada")).toBeVisible()

  await activate(road.getByRole("button", { name: "Mais ações de #11" }))
  await activate(road.getByRole("button", { name: "Desfazer saída" }))
  await expect.poll(() => sent.at(-1)).toEqual({ action: "batch", step: "undo", orders: [{ orderId: "d11", version: 1 }] })
  await expect(page.getByText("Saída de #11 desfeita")).toBeVisible()

  const ready = page.getByRole("article").filter({ hasText: "#14" })
  await activate(ready.getByRole("button", { name: "Mais ações de #14" }))
  await expect(ready.getByRole("button", { name: "Desfazer saída" })).toHaveCount(0)
  await activate(ready.getByRole("button", { name: "Mais ações de #14" }))
  await activate(ready.getByRole("button", { name: "Mais ações de #14" }))
  await activate(ready.getByRole("button", { name: "Reatribuir" }))
  await expect(ready.getByRole("button", { name: /^Bruno Teste/ })).toHaveCount(0)
  await activate(ready.getByRole("button", { name: /^Ana Teste/ }))
  await expect.poll(() => sent.at(-1)).toEqual({ orderId: "d14", version: 1, action: "assign", courierId: 1 })
  await expect(page.getByText("#14 atribuído a Ana Teste")).toBeVisible()

  await activate(ready.getByRole("button", { name: "Mais ações de #14" }))
  await activate(ready.getByRole("button", { name: "Tirar entregador" }))
  await expect.poll(() => sent.at(-1)).toEqual({ action: "batch", step: "unassign", orders: [{ orderId: "d14", version: 1 }] })
  await expect(page.getByText("#14 sem entregador")).toBeVisible()

  const kitchen = page.getByRole("article").filter({ hasText: "#12" })
  await activate(kitchen.getByRole("button", { name: "Escolher entregador" }))
  // Past the pause that follows each choice.
  await page.waitForTimeout(650)
  const bruno = kitchen.getByRole("button", { name: /^Bruno Teste/ })
  expect((await bruno.boundingBox())!.height).toBeGreaterThanOrEqual(48)
  await activate(bruno)
  await expect.poll(() => sent.at(-1)).toEqual({ orderId: "d12", version: 1, action: "assign", courierId: 2 })
  // A second tap in the same moment, after the list moved, assigns nothing else.
  const count = sent.length
  await page.getByRole("article").filter({ hasText: "#15" }).getByRole("button", { name: /^Ana Teste/ }).evaluate((b: HTMLButtonElement) => b.click())
  await page.waitForTimeout(150)
  expect(sent).toHaveLength(count)
})

test("Entregadores renames, archives and restores couriers away from frequent actions", async ({ page, hasTouch }) => {
  const activate = (locator: Locator) => hasTouch ? locator.tap() : locator.click()
  const sent: Record<string, unknown>[] = []
  await page.route("**/api/delivery", async route => {
    sent.push(route.request().postDataJSON())
    await route.fulfill({ json: { ok: true } })
  })
  await page.goto("/tests/browser/deliveries.html")
  await expect(page.getByRole("group", { name: "Entregador", exact: true }).getByRole("button")).toHaveText(["Todos", "Ana Teste", "Bruno Teste"])
  await activate(page.getByRole("button", { name: "Entregadores" }))
  await expect(page.getByText("Dora Arquivada")).toBeHidden()

  // Caio is unavailable with no open work: Arquivar shows, below a rule. Ana has work: no Arquivar.
  const caio = page.getByRole("group", { name: "Caio Antigo" })
  const ana = page.getByRole("group", { name: "Ana Teste" })
  await expect(ana.getByRole("button", { name: "Arquivar" })).toHaveCount(0)
  const archive = caio.getByRole("button", { name: "Arquivar" })
  const toggle = caio.getByRole("button", { name: "Marcar disponível" })
  const gap = (await archive.boundingBox())!.y - ((await toggle.boundingBox())!.y + (await toggle.boundingBox())!.height)
  expect(gap).toBeGreaterThanOrEqual(56)
  await activate(archive)
  await expect.poll(() => sent.at(-1)).toEqual({ action: "archive", courierId: 3, archived: true })

  await activate(caio.getByRole("button", { name: "Renomear" }))
  const field = page.getByLabel("Novo nome")
  await field.fill("Caio Novo")
  await activate(page.getByRole("button", { name: "Salvar nome" }))
  await expect.poll(() => sent.at(-1)).toEqual({ action: "rename", courierId: 3, name: "Caio Novo" })
  await expect(field).toBeHidden()

  await activate(page.getByRole("group", { name: "Bruno Teste" }).getByRole("button", { name: "Acertar no caixa · 1" }))
  await expect(page).toHaveTitle("receive d13")

  await activate(page.getByText("Arquivados · 1"))
  await activate(page.getByRole("button", { name: "Restaurar" }))
  await expect.poll(() => sent.at(-1)).toEqual({ action: "archive", courierId: 4, archived: false })
})

test("Entregas assigns selected orders together and dispatches a courier's ready orders at once", async ({ page, hasTouch }) => {
  const activate = (locator: Locator) => hasTouch ? locator.tap() : locator.click()
  const sent: Record<string, unknown>[] = []
  await page.route("**/api/delivery", async route => {
    sent.push(route.request().postDataJSON())
    await route.fulfill({ json: { ok: true } })
  })
  await page.goto("/tests/browser/deliveries.html")
  const rows = page.getByRole("article")
  // On the road and delivered orders cannot be selected.
  await expect(rows.getByRole("checkbox", { name: /^Selecionar #/ })).toHaveCount(4)
  // Change the customer asked for is prefilled and goes with the group; #14 takes none.
  const leaving = page.getByRole("group", { name: "Saída de Bruno Teste" })
  const taken = rows.filter({ hasText: "#16" }).getByLabel("Troco levado (R$)")
  await expect(taken).toHaveValue("10,00")
  await taken.fill("abc")
  await expect(leaving.getByRole("button", { name: "Registrar saída de todos" })).toBeDisabled()
  await taken.fill("12,50")
  await expect(leaving).toContainText("Troco R$ 12,50")
  await activate(leaving.getByRole("button", { name: "Registrar saída de todos" }))
  await expect.poll(() => sent.at(-1)).toEqual({ action: "batch", step: "depart",
    orders: [{ orderId: "d14", version: 1, changeFloat: "" }, { orderId: "d16", version: 4, changeFloat: "12,50" }] })

  await activate(rows.getByRole("checkbox", { name: "Selecionar #15" }))
  await activate(rows.getByRole("checkbox", { name: "Selecionar #12" }))
  const bar = page.getByRole("form", { name: "Pedidos selecionados" })
  await expect(bar).toContainText("2 pedidos selecionados")
  const submit = bar.getByRole("button", { name: "Atribuir 2" })
  await expect(submit).toBeDisabled()
  await activate(bar.getByRole("button", { name: /^Ana Teste/ }))
  // The bar stays on screen while the list scrolls.
  await page.mouse.wheel(0, 2000)
  await expect(submit).toBeInViewport()
  await activate(submit)
  await expect.poll(() => sent.at(-1)).toEqual({ action: "batch", step: "assign", courierId: 1,
    orders: [{ orderId: "d12", version: 1 }, { orderId: "d15", version: 1 }] })
  await expect(bar).toBeHidden()
})

test("Entregas records the change float at departure and shows courier pay for the day", async ({ page, hasTouch }) => {
  const activate = (locator: Locator) => hasTouch ? locator.tap() : locator.click()
  const sent: Record<string, unknown>[] = []
  await page.route("**/api/delivery", async route => {
    sent.push(route.request().postDataJSON())
    await route.fulfill({ json: { ok: true } })
  })
  await page.goto("/tests/browser/deliveries.html")
  const row = page.getByRole("article").filter({ hasText: "#16" })
  const float = row.getByLabel("Troco levado (R$)")
  await expect(float).toHaveValue("10,00")
  await expect(float).toHaveAttribute("inputmode", "decimal")
  await float.fill("12,50")
  await activate(row.getByRole("button", { name: "Registrar saída", exact: true }))
  await expect.poll(() => sent.at(-1)).toEqual({ orderId: "d16", version: 4, action: "depart", changeFloat: "12,50" })
  await expect(page.getByRole("article").filter({ hasText: "#13" })).toContainText("Troco levado R$ 10,00")

  await activate(page.getByRole("button", { name: "Entregadores" }))
  const bruno = page.getByRole("group", { name: "Bruno Teste" })
  await expect(bruno).toContainText("Hoje · 1 entrega · a pagar R$ 6,00")
  await expect(bruno).toContainText("Troco levado · R$ 10,00")
  await activate(bruno.getByRole("button", { name: "Valor por entrega · R$ 6,00" }))
  await bruno.getByLabel("Valor por entrega (R$)").fill("7")
  await activate(bruno.getByRole("button", { name: "Salvar valor" }))
  await expect.poll(() => sent.at(-1)).toEqual({ action: "pay", courierId: 2, amount: "7" })
})

test("Entregas records the cash received at the door with one tap on a note", async ({ page, hasTouch }) => {
  const activate = (locator: Locator) => hasTouch ? locator.tap() : locator.click()
  const sent: object[] = []
  await page.route("**/api/delivery", async route => {
    sent.push(route.request().postDataJSON())
    await route.fulfill({ json: { ok: true } })
  })
  await page.goto("/tests/browser/deliveries.html")
  const row = page.getByRole("article").filter({ hasText: "#11" })
  await activate(row.getByRole("button", { name: "Registrar entrega", exact: true }))
  const notes = row.getByRole("group", { name: "Preencher dinheiro recebido" })
  await activate(notes.getByRole("button", { name: "Valor exato" }))
  await expect(row.getByLabel("Dinheiro recebido (R$)")).toHaveValue("40,00")
  const note = notes.getByRole("button", { name: "R$ 100", exact: true })
  expect((await note.boundingBox())!.height).toBeGreaterThanOrEqual(48)
  await activate(note)
  await expect(row).toContainText("Troco R$ 60,00")
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await row.screenshot({ path: test.info().outputPath("dinheiro.png") })
  await activate(row.getByRole("button", { name: /^Confirmar/ }))
  await expect.poll(() => sent.at(-1)).toMatchObject({ orderId: "d11", version: 1, action: "deliver", tendered: "100" })
})

test("Mapa pins open deliveries and a pin opens that order", async ({ page, hasTouch }) => {
  const activate = (locator: Locator) => hasTouch ? locator.tap() : locator.click()
  await page.route("**/api/map/**", route => route.fulfill({ status: 404, body: "" }))
  await page.goto("/tests/browser/deliveries.html")
  await activate(page.getByRole("button", { name: "Mapa", exact: true }))
  const section = page.getByRole("region", { name: "Mapa das entregas em aberto" })
  await expect(section).toContainText("2 no mapa · 4 sem ponto")
  const late = section.getByRole("button", { name: "#11 · Em rota · Ana Teste" })
  await expect(late).toBeVisible({ timeout: 15_000 })
  expect((await late.boundingBox())!.width).toBeGreaterThanOrEqual(48)
  await activate(section.getByRole("button", { name: /^#15/ }))
  await expect(page.getByRole("article")).toHaveCount(1)
  await expect(page.getByRole("article").getByRole("heading")).toHaveText(/^#15/)
})

test("Entregadores links a courier account with a tap", async ({ page, hasTouch }, info) => {
  const activate = (locator: Locator) => hasTouch ? locator.tap() : locator.click()
  let sent: unknown, free = ["ana.teste", "bruno.teste"], fail = true
  await page.route("**/api/delivery", async route => {
    sent = route.request().postDataJSON()
    await route.fulfill({ json: { ok: true } })
  })
  await page.route("**/api/delivery/logins", route => fail ? route.fulfill({ status: 503, json: { error: "x" } }) : route.fulfill({ json: free }))
  await page.goto("/tests/browser/deliveries.html")
  await activate(page.getByRole("button", { name: "Entregadores" }))
  const ana = page.getByRole("group", { name: "Ana Teste", exact: true })
  await activate(ana.getByRole("button", { name: "Login no celular" }))
  await expect(ana.getByRole("alert")).toHaveText("Não foi possível carregar as contas.")
  fail = false
  await activate(ana.getByRole("button", { name: "Tentar novamente" }))
  const choice = ana.getByRole("group", { name: "Login no celular" }).getByRole("button", { name: "ana.teste" })
  await expect(ana.getByRole("button", { name: "Salvar login" })).toBeDisabled()
  expect((await choice.boundingBox())!.height).toBeGreaterThanOrEqual(48)
  await activate(choice)
  await page.screenshot({ path: info.outputPath("login.png") })
  await activate(ana.getByRole("button", { name: "Salvar login" }))
  await expect.poll(() => sent).toEqual({ action: "login", courierId: 1, login: "ana.teste" })
  await expect(choice).toBeHidden()

  free = []
  await activate(ana.getByRole("button", { name: "Login no celular" }))
  await expect(ana.getByText("Nenhuma conta de entregador livre. Crie em Gestão → Equipe.")).toBeVisible()
  await expect(ana.getByRole("button", { name: "Salvar login" })).toHaveCount(0)

  // Bruno already has a login: it can be removed.
  const bruno = page.getByRole("group", { name: "Bruno Teste", exact: true })
  await activate(bruno.getByRole("button", { name: "Login no celular · bruno.antigo" }))
  await activate(bruno.getByRole("button", { name: "Sem login" }))
  await activate(bruno.getByRole("button", { name: "Salvar login" }))
  await expect.poll(() => sent).toEqual({ action: "login", courierId: 2, login: "" })
})
