import { expect, test, type Locator, type Page } from "@playwright/test"
import { randomUUID } from "node:crypto"
import { signIn } from "./session"
import { openView } from "../management"

const areas: Record<string, string[]> = { Resumo: [], "A pagar": ["Contas", "Recorrentes", "Pessoal", "Empréstimos e sócios"], "A receber": ["Contas", "Repasses", "Fiado"], Dinheiro: ["Contas financeiras", "Movimentações", "Fluxo de caixa", "Conciliação"], Compras: ["Pedidos", "Fornecedores"],
  Resultados: ["DRE", "Custos e CMV", "Rentabilidade", "Ponto de equilíbrio", "Metas", "Projeções", "Vendas"], Fechamento: ["Mês", "Relatórios", "Histórico", "Configurações"] }
const area = (page: Page, name: string) => page.getByRole("group", { name: "Áreas do Financeiro" }).getByRole("button", { name, exact: true })
const section = (page: Page, group: string, name: string) => page.getByRole("navigation", { name: group }).getByRole("button", { name, exact: true })
const fits = async (page: Page, where: string) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), where + " scrolls sideways").toBe(true)

// A request still being answered here when a test ends would fail the test.
test.afterEach(({ context }) => Promise.all(context.pages().map(page => page.unrouteAll({ behavior: "ignoreErrors" }))))

test("an account, a quick expense, installments, a partial payment and the DRE", async ({ page, hasTouch }, info) => {
  test.setTimeout(60_000)
  const headers = await signIn(page), tap = (loc: Locator) => hasTouch ? loc.tap() : loc.click(), tag = info.project.name, dialog = page.getByRole("dialog")
  const errors: string[] = []
  page.on("pageerror", error => errors.push(error.message))
  await openView(page, "Financeiro", tap)
  await tap(area(page, "Dinheiro"))
  await tap(page.getByRole("button", { name: "Nova conta", exact: true }))
  await dialog.getByLabel("Nome").fill("Conta corrente " + tag)
  await dialog.getByLabel("Saldo inicial (R$)").fill("1.000")
  await expect(dialog).toContainText("Valor inválido")
  await dialog.getByLabel("Saldo inicial (R$)").fill("1000,00")
  await tap(dialog.getByRole("button", { name: "Salvar conta" }))
  const card = page.getByRole("region", { name: "Conta corrente " + tag })
  await expect(card).toContainText("R$ 1.000,00")
  await page.screenshot({ path: info.outputPath("contas.png"), fullPage: true })

  // Already paid: description, amount, category, account.
  await tap(page.getByRole("button", { name: "Nova despesa", exact: true }))
  await dialog.getByLabel("Descrição").fill("Detergente " + tag)
  await dialog.getByLabel("Valor (R$)").fill("35,90")
  await dialog.getByLabel("Categoria").selectOption("limpeza")
  await tap(dialog.getByRole("button", { name: "Conta corrente " + tag }))
  // The answer is lost on the way back. The same form sent again records nothing new.
  await page.route("**/api/financial", async route => { await route.fetch(); await route.abort() }, { times: 1 })
  await tap(dialog.getByRole("button", { name: /Registrar · / }))
  await expect(dialog.getByRole("alert")).toBeVisible()
  await page.screenshot({ path: info.outputPath("despesa.png") })
  await tap(dialog.getByRole("button", { name: /Registrar · / }))
  await expect(page.getByText("Despesa registrada.")).toBeVisible()
  await expect(card).toContainText("R$ 964,10")

  await tap(area(page, "A pagar"))
  await tap(page.getByRole("button", { name: "Nova despesa", exact: true }))
  await dialog.getByLabel("Descrição").fill("Freezer " + tag)
  await dialog.getByLabel("Valor (R$)").fill("1000")
  await dialog.getByLabel("Categoria").selectOption("equipamentos")
  await tap(dialog.getByRole("button", { name: "Pagar depois" }))
  await tap(dialog.getByRole("button", { name: "3×", exact: true }))
  await expect(dialog.getByLabel("Parcelas mensais")).toHaveValue("3")
  const due = dialog.getByLabel("Vencimento", { exact: true }), first = await due.inputValue()
  await tap(dialog.getByRole("button", { name: "15 dias", exact: true }))
  expect(Date.parse(await due.inputValue()) - Date.parse(first)).toBe(15 * 86_400_000)
  await tap(dialog.getByRole("button", { name: "Hoje", exact: true }))
  await expect(due).toHaveValue(first)
  await expect(dialog).toContainText("3× de R$ 333,33")
  await tap(dialog.getByRole("button", { name: /Registrar · / }))
  // The dialog covers the page until the bill is saved.
  await expect(dialog).toBeHidden()
  await page.getByRole("searchbox", { name: "Buscar conta" }).fill("Freezer " + tag)
  const rows = page.getByRole("list", { name: "Contas" }).getByRole("listitem")
  await expect(rows).toHaveCount(3)
  await tap(rows.first().getByRole("button"))
  await tap(dialog.getByRole("button", { name: "Pagar", exact: true }).first())
  await dialog.getByLabel("Quanto da conta foi pago (R$)").fill("100,34")
  await expect(dialog).toContainText("Continuam em aberto R$ 233,00")
  await tap(dialog.getByRole("button", { name: "Conta corrente " + tag }))
  await page.screenshot({ path: info.outputPath("pagar.png") })
  await tap(dialog.getByRole("button", { name: /Confirmar pagamento/ }))
  await expect(dialog).toContainText("Paga em parte", { timeout: 10_000 }).catch(() => expect(dialog).toContainText("Vence hoje"))
  await expect(dialog).toContainText("Em aberto")
  await tap(dialog.getByRole("button", { name: "Fechar" }))
  await tap(page.getByRole("button", { name: "Calendário" }))
  await expect(page.getByRole("button", { name: /1 contas, R\$ 233,00 em aberto/ })).toBeVisible()
  await fits(page, "calendário")

  await tap(area(page, "Compras"))
  await tap(area(page, "Resultados"))
  await expect(page.getByRole("region", { name: "DRE gerencial" })).toContainText("Resultado gerencial do período")
  await tap(page.getByText("Despesas fixas e operacionais").first())
  await expect(page.getByRole("button", { name: /Limpeza/ })).toBeVisible()
  await page.screenshot({ path: info.outputPath("dre.png"), fullPage: true })
  await tap(page.getByRole("button", { name: /Limpeza/ }))
  await expect(page.getByRole("region", { name: "Contas a pagar" })).toContainText("Detergente " + tag)
  const movements = await (await page.request.get("/api/financial/bills?side=pay&view=all&search=" + encodeURIComponent("Detergente " + tag), { headers })).json()
  expect(movements.rows).toHaveLength(1)
  // Back returns to the DRE, and a reload stays there.
  await page.goBack()
  await expect(page.getByRole("region", { name: "DRE gerencial" })).toBeVisible()
  await page.reload()
  await expect(page.getByRole("region", { name: "DRE gerencial" })).toBeVisible()
  expect(errors).toEqual([])
})

test("a purchase is received, and part of it refused, without typing", async ({ page, hasTouch }, info) => {
  const headers = await signIn(page), tap = (loc: Locator) => hasTouch ? loc.tap() : loc.click(), tag = info.project.name, dialog = page.getByRole("dialog")
  const run = async (action: string, body: object) => {
    const reply = await page.request.post("/api/financial", { headers, data: { action, requestId: randomUUID(), ...body } })
    expect(reply.ok(), action + " " + await reply.text()).toBe(true)
    return (await reply.json()).id as number
  }
  const supplierId = await run("supplier", { fields: { name: "Fornecedor " + tag, legalName: "", document: "", contact: "", phone: "", whatsapp: "", email: "", address: "", termDays: [30], leadDays: null, minimumCents: null, notes: "", active: true }, items: [] })
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" })
  const line = (description: string) => ({ ingredientId: null, categoryId: "limpeza", description, unit: "Unidade", packs: "3", perPack: "1", priceCents: 3_000 })
  const id = await run("order", { state: "draft", supplierId, expectedOn: today, freightCents: 0, otherCents: 0, discountCents: 0, invoice: "", notes: "", termDays: [30], lines: [line("Detergente " + tag), line("Esponja " + tag)] })
  await run("placeOrder", { id, version: 0, on: today })
  await openView(page, "Financeiro", tap)
  await tap(area(page, "Compras"))
  await tap(page.getByRole("button", { name: new RegExp("^#" + id + " ") }).or(page.getByRole("row", { name: new RegExp("#" + id + " ") }).getByRole("button")).first())
  await tap(dialog.getByRole("button", { name: "Receber mercadoria" }))
  const sponge = dialog.getByRole("group", { name: "Preencher Esponja " + tag })
  await expect(sponge.getByRole("button", { name: "Chegou tudo" })).toHaveAttribute("aria-pressed", "true")
  await tap(sponge.getByRole("button", { name: "Recusar tudo" }))
  await expect(dialog.getByRole("button", { name: /^Confirmar recebimento/ })).toBeDisabled()
  await tap(dialog.getByRole("button", { name: "Embalagem danificada" }))
  await expect(dialog.getByLabel("Motivo da recusa", { exact: true })).toHaveValue("Embalagem danificada")
  for (const b of await dialog.getByRole("button").all()) expect((await b.boundingBox())!.height, await b.innerText()).toBeGreaterThanOrEqual(48)
  await fits(page, "receber")
  await page.screenshot({ path: info.outputPath("receber.png") })
  await tap(dialog.getByRole("button", { name: /^Confirmar recebimento/ }))
  await expect(page.getByText("Mercadoria recebida.")).toBeVisible()
  await expect(dialog).toContainText("recusado 3")
})

test("every section opens, fits and keeps touch targets at phone, tablet, landscape and cashier sizes", async ({ page, hasTouch }, info) => {
  test.setTimeout(110_000)
  await signIn(page)
  const tap = (loc: Locator) => hasTouch ? loc.tap() : loc.click(), errors: string[] = []
  page.on("pageerror", error => errors.push(error.message))
  await openView(page, "Financeiro", tap)
  const sizes = info.project.name === "desktop" ? [[1366, 768], [1024, 640]] : [[390, 844], [844, 390], [768, 1024]]
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height })
    for (const [name, sections] of Object.entries(areas)) {
      await tap(area(page, name))
      for (const item of sections.length ? sections : [""]) {
        if (item) await tap(section(page, name, item))
        await expect(page.getByText(/^(Consultando|Carregando|Calculando|Buscando) .*…$/)).toHaveCount(0)
        await expect(page.getByText(/Falha ao consultar/), name + " " + item).toHaveCount(0)
        await fits(page, `${name} ${item} ${width}`)
        const small = await page.locator("main button:visible").evaluateAll(list => list.filter(b => !b.closest("table, [role=region] details") && b.getBoundingClientRect().height < 40).map(b => b.textContent))
        expect(small, `${name} ${item} ${width}`).toEqual([])
        if (width === sizes[0][0]) await page.screenshot({ path: info.outputPath(`${name}-${item || "geral"}.png`.replaceAll(" ", "-")), fullPage: true })
      }
    }
  }
  expect(errors).toEqual([])
})

test("an expense can be recorded with the keyboard alone on a short screen", async ({ page, hasTouch }) => {
  test.skip(hasTouch, "keyboard")
  await signIn(page)
  await page.setViewportSize({ width: 1024, height: 420 })
  await page.goto("/#/financeiro")
  await page.getByRole("button", { name: "Nova despesa", exact: true }).focus()
  await page.keyboard.press("Enter")
  const dialog = page.getByRole("dialog"), reach = async (target: Locator) => { for (let i = 0; i < 40 && !await target.evaluate(e => e === document.activeElement); i++) await page.keyboard.press("Tab"); await expect(target).toBeFocused(); await expect(target).toBeInViewport() }
  await reach(dialog.getByLabel("Descrição"))
  await page.keyboard.type("Conta de luz pelo teclado")
  await reach(dialog.getByLabel("Valor (R$)"))
  await page.keyboard.type("210,55")
  await reach(dialog.getByLabel("Categoria"))
  await page.keyboard.type("Energia")
  await reach(dialog.getByRole("button", { name: "Pagar depois" }))
  await page.keyboard.press("Space")
  await reach(dialog.getByRole("button", { name: /Registrar · R\$\s210,55/ }))
  await page.keyboard.press("Enter")
  await expect(page.getByText("Despesa registrada.")).toBeVisible()
})
