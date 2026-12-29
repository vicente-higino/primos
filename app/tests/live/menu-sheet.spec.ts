import { readFileSync } from "node:fs"
import { expect, test, type Locator, type Page } from "@playwright/test"
import { strFromU8, unzipSync } from "fflate"
import { menuVersion, signIn } from "./session"
import { openView } from "../management"

const tapWith = (hasTouch: boolean) => (target: Locator) => hasTouch ? target.tap() : target.click()

async function fits(page: Page, scope: Locator) {
  for (const button of await scope.getByRole("button").all()) if (await button.isVisible())
    expect((await button.boundingBox())!.height, await button.innerText()).toBeGreaterThanOrEqual(48)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
}

test("choose products, review a bulk change and publish it", async ({ page, hasTouch }, info) => {
  const headers = await signIn(page), tap = tapWith(hasTouch)
  const button = (name: string | RegExp, scope: Page | Locator = page) => scope.getByRole("button", { name, exact: typeof name === "string" })
  await openView(page, "Cardápio", tap)
  const before = await menuVersion(page, headers)
  await tap(button("Selecionar"))
  const bar = page.getByRole("region", { name: "Produtos selecionados" })
  await expect(button("Alterar", bar)).toBeDisabled()
  // Products no other live test sells, since they share this database.
  await page.getByLabel("Buscar produto, ingrediente, opção ou preço").fill("32g")
  const boxes = page.getByRole("main").getByRole("checkbox")
  await tap(boxes.nth(0))
  await tap(boxes.nth(1))
  await expect(bar.getByText("2 selecionados")).toBeVisible()
  await fits(page, page.getByRole("main"))
  await page.screenshot({ path: info.outputPath("select.png") })
  await tap(button("Alterar", bar))
  const form = page.getByRole("dialog", { name: "Alterar 2 produtos" })
  // One tap takes the products' own category, another leaves it unchanged.
  const own = form.getByRole("group", { name: "Usar do cardápio" }).getByRole("button").first(), field = form.getByLabel("Categoria", { exact: true })
  await tap(own)
  await expect(field).toHaveValue(await own.innerText())
  await tap(own)
  await expect(field).toHaveValue("")
  await expect(button("Conferir alterações", form)).toBeDisabled()
  await tap(button("Percentual", form))
  await form.getByLabel("Percentual (%)").fill("10,x")
  await expect(button("Conferir alterações", form)).toBeDisabled()
  await form.getByLabel("Percentual (%)").fill("10")
  await fits(page, form)
  await page.screenshot({ path: info.outputPath("bulk.png") })
  await tap(button("Conferir alterações", form))
  const review = page.getByRole("dialog", { name: "Conferir alterações" })
  await expect(review.getByText("Preço base").first()).toBeVisible()
  await fits(page, review)
  await page.screenshot({ path: info.outputPath("bulk-review.png") })
  expect(await menuVersion(page, headers)).toBe(before)
  await tap(button("Publicar em 2 produtos", review))
  await expect(review).toBeHidden()
  await expect(bar).toBeHidden()
  await expect(page.getByText(`Versão ${before + 1}`)).toBeVisible()
})

test("several products get their first price in a channel, and the list shows it", async ({ page, hasTouch }, info) => {
  await signIn(page)
  const tap = tapWith(hasTouch), button = (name: string | RegExp, scope: Page | Locator = page) => scope.getByRole("button", { name, exact: typeof name === "string" })
  const search = page.getByLabel("Buscar produto, ingrediente, opção ou preço"), channel = info.project.name === "phone" ? "Totem" : "Telefone"
  await openView(page, "Cardápio", tap)
  await expect(page.getByText("iFood R$ 16,00").first()).toBeVisible()
  await fits(page, page.getByRole("main"))
  await page.screenshot({ path: info.outputPath("list.png") })
  async function change(choose: (form: Locator) => Promise<void>) {
    await tap(button("Selecionar"))
    await search.fill("32g")
    const boxes = page.getByRole("main").getByRole("checkbox")
    await tap(boxes.nth(0))
    await tap(boxes.nth(1))
    await tap(button("Alterar", page.getByRole("region", { name: "Produtos selecionados" })))
    const form = page.getByRole("dialog", { name: "Alterar 2 produtos" })
    await tap(form.getByRole("group", { name: "Preço em" }).getByRole("button", { name: channel }))
    await choose(form)
    await fits(page, form)
    await page.screenshot({ path: info.outputPath("channel.png") })
    await tap(button("Conferir alterações", form))
    const review = page.getByRole("dialog", { name: "Conferir alterações" })
    await expect(review.getByText("Preço " + channel).first()).toBeVisible()
    await page.screenshot({ path: info.outputPath("channel-review.png") })
    await tap(button("Publicar em 2 produtos", review))
    await expect(review).toBeHidden()
  }
  await change(async form => {
    await tap(button("Preço fixo", form))
    await form.getByLabel("Novo preço (R$)").fill("9,90")
  })
  await expect(page.getByText(channel + " R$ 9,90")).toHaveCount(2)
  await change(form => tap(button("Usar o normal", form)))
  await expect(page.getByText(channel + " R$ 9,90")).toHaveCount(0)
})

test("export, edit and import the menu", async ({ page, hasTouch }, info) => {
  const headers = await signIn(page), tap = tapWith(hasTouch)
  const button = (name: string | RegExp, scope: Page | Locator = page) => scope.getByRole("button", { name, exact: typeof name === "string" })
  await openView(page, "Cardápio", tap)
  await tap(button("Planilha"))
  const dialog = page.getByRole("dialog", { name: "Planilha do cardápio" })
  await fits(page, dialog)
  await page.screenshot({ path: info.outputPath("sheets.png") })
  const save = async (name: string) => {
    const [file] = await Promise.all([page.waitForEvent("download"), tap(button(name, dialog))])
    return { name: file.suggestedFilename(), bytes: readFileSync(await file.path()) }
  }
  const template = await save("Baixar modelo vazio em XLSX")
  expect(template.name).toBe("primos-cardapio-modelo.xlsx")
  expect(strFromU8(unzipSync(template.bytes)["xl/workbook.xml"])).toContain("Como preencher")
  const xlsx = await save("Baixar cardápio em XLSX"), csv = await save("Baixar cardápio em CSV")
  const input = dialog.locator("input[type=file]"), review = page.getByRole("dialog", { name: "Conferir importação" })

  await input.setInputFiles({ name: xlsx.name, mimeType: "application/octet-stream", buffer: xlsx.bytes })
  await expect(review.getByText("Nada para alterar.")).toBeVisible()
  await expect(button(/^Publicar em/, review)).toBeDisabled()
  await tap(button("Voltar", review))

  await input.setInputFiles({ name: "x.xlsx", mimeType: "application/octet-stream", buffer: Buffer.from("PKlixo") })
  await expect(dialog.getByText("O arquivo XLSX está danificado.")).toBeVisible()
  await input.setInputFiles({ name: "x.csv", mimeType: "text/csv", buffer: Buffer.alloc(2_000_001, "x") })
  await expect(dialog.getByText("O arquivo passa de 2 MB.")).toBeVisible()
  const large = await page.request.post("/api/menu/sheet", { headers, data: Buffer.alloc(2_000_001, "x") })
  expect([large.status(), (await large.json()).error]).toEqual([400, "O arquivo passa de 2 MB."])
  expect((await page.request.get("/api/menu/sheet?format=csv")).status()).toBeGreaterThanOrEqual(401)

  const lines = csv.bytes.toString().split("\r\n"), cells = lines.find(line => line.includes(";Chokito 32g;"))!.split(";")
  const price = String(50 + (info.project.name === "phone" ? 1 : 0)) + ",25", name = "Novo " + info.project.name
  cells[8] = price
  const added = (text: string) => `Produto;;;${name};Testes;${text};;;12,50${";".repeat(11)}`
  const file = (station: string) => ({ name: "cardapio.csv", mimeType: "text/csv", buffer: Buffer.from([lines[0], cells.join(";"), added(station)].join("\r\n")) })
  await input.setInputFiles(file("Lua"))
  await expect(review.getByText(/Linha 3/)).toBeVisible()
  await expect(button(/^Publicar em/, review)).toBeDisabled()
  await page.screenshot({ path: info.outputPath("problems.png") })
  await tap(button("Voltar", review))
  await input.setInputFiles(file(cells[5]))
  await expect(review.getByText("Novas: 1 · Alteradas: 1 · Sem alteração: 0 · Problemas: 0")).toBeVisible()
  await expect(review.getByRole("region", { name: "Produtos novos" })).toContainText("Arquivado")
  await expect(review.getByRole("region", { name: "Alterações" })).toContainText("R$ " + price)
  await fits(page, review)
  await page.screenshot({ path: info.outputPath("review.png") })
  await tap(button("Publicar em 2 produtos", review))
  await expect(dialog.getByText(/Cardápio publicado na versão/)).toBeVisible()
  await tap(button("Fechar", dialog))
  await page.getByLabel("Buscar produto, ingrediente, opção ou preço").fill(name)
  // New products arrive archived, out of the everyday list.
  await expect(page.getByText("Arquivado · fora do cardápio")).toBeHidden()
  await tap(button(/^Arquivados/))
  await expect(page.getByText("Arquivado · fora do cardápio")).toBeVisible()
})

test("archive a product, find it under Arquivados and bring it back", async ({ page, hasTouch }, info) => {
  await signIn(page)
  const tap = tapWith(hasTouch), name = "Chokito 32g"
  const button = (label: string | RegExp, scope: Page | Locator = page) => scope.getByRole("button", { name: label, exact: typeof label === "string" })
  await openView(page, "Cardápio", tap)
  await page.getByLabel("Buscar produto, ingrediente, opção ou preço").fill(name)
  const edit = button("Editar " + name), state = page.getByRole("group", { name: "Disponibilidade de " + name })
  await tap(edit)
  const form = page.getByRole("dialog")
  await tap(form.getByLabel("Arquivar produto"))
  await tap(button("Publicar alterações", form))
  await expect(form).toBeHidden()
  await expect(edit).toBeHidden()
  await tap(button("Selecionar"))
  await expect(page.getByRole("checkbox", { name })).toBeHidden()
  await tap(button(/^Arquivados/))
  await tap(page.getByRole("checkbox", { name }))
  const bar = page.getByRole("region", { name: "Produtos selecionados" })
  await expect(bar.getByText("1 selecionado")).toBeVisible()
  // Changing lists drops the selection, so nothing hidden is changed.
  await tap(button(/^No cardápio/))
  await expect(bar.getByText("0 selecionados")).toBeVisible()
  await tap(button("Cancelar", bar))
  await tap(button(/^Arquivados/))
  await expect(edit).toBeVisible()
  await fits(page, page.getByRole("main"))
  await page.screenshot({ path: info.outputPath("archived.png") })
  await tap(button("Disponível", state))
  await expect(edit).toBeHidden()
  // The filter is gone when nothing else is archived.
  const menu = button(/^No cardápio/)
  if (await menu.count()) await tap(menu)
  await expect(edit).toBeVisible()
})
