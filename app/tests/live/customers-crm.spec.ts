import { randomUUID } from "node:crypto"
import { expect, test, type Locator, type Page } from "@playwright/test"
import { menuVersion, session, signIn } from "./session"

test.use({ actionTimeout: 8_000 })
const areas: Record<string, string[]> = { "Visão geral": [], Cadastro: ["Clientes", "Repetidos", "Planilhas"], Segmentos: ["Segmentos", "Etiquetas"], Indicadores: ["Indicadores", "Oportunidades"], Fidelidade: ["Programas", "Recompensas", "Indicações", "Resultados"], Contato: [], Conferência: ["Casos", "Alterações"] }
const area = (page: Page, name: string) => page.getByRole("group", { name: "Áreas de Clientes" }).getByRole("button", { name, exact: true })
const section = (page: Page, group: string, name: string) => page.getByRole("navigation", { name: group }).getByRole("button", { name, exact: true })
const fits = async (page: Page, where: string) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), where + " scrolls sideways").toBe(true)

test("a customer from the quick form to segments, permissions and a joined duplicate", async ({ page, hasTouch }, info) => {
  test.setTimeout(120_000)
  const headers = await signIn(page), tap = (at: Locator) => hasTouch ? at.tap() : at.click(), dialog = page.getByRole("dialog"), tag = info.project.name, phone = tag === "desktop" ? "2197770" : "2196660"
  const errors: string[] = []
  page.on("pageerror", error => errors.push(error.message))
  const command = async (action: string, body: object) => { const reply = await page.request.post("/api/crm", { headers, data: { action, requestId: randomUUID(), ...body } }); expect(reply.ok(), action + ": " + await reply.text()).toBe(true) }
  await page.goto("/#/clientes")
  await tap(area(page, "Cadastro"))
  await tap(page.getByRole("button", { name: "Novo cliente", exact: true }))
  await dialog.getByLabel("Nome").fill("Marina Fictícia " + tag)
  await dialog.getByLabel("Telefone com DDD").fill(phone + "1111")
  await tap(dialog.getByRole("button", { name: "Cadastrar" }))
  await expect(page.getByRole("heading", { name: "Marina Fictícia " + tag })).toBeVisible()
  expect(page.url()).not.toContain("Marina")

  // Another person at the same number.
  await tap(page.getByRole("button", { name: "Voltar à lista" }))
  await tap(page.getByRole("button", { name: "Novo cliente", exact: true }))
  await dialog.getByLabel("Nome").fill("Marina F. " + tag)
  await dialog.getByLabel("Telefone com DDD").fill(phone + "1111")
  await tap(dialog.getByRole("button", { name: "Cadastrar" }))
  await tap(dialog.getByRole("button", { name: "É outra pessoa neste número" }))
  await expect(page.getByText("Pode ser a mesma pessoa")).toBeVisible()

  await tap(page.getByRole("button", { name: "Editar cadastro" }))
  await dialog.getByLabel("E-mail").fill("errado")
  await tap(dialog.getByRole("button", { name: "Salvar cadastro" }))
  await expect(dialog.getByRole("alert")).toHaveText("Confira o e-mail.")
  await dialog.getByLabel("E-mail").fill(`marina.${tag}@exemplo.com`)
  await dialog.getByLabel("Dia do aniversário").fill("29")
  await dialog.getByLabel("Mês do aniversário").selectOption("2")
  await page.screenshot({ path: info.outputPath("cadastro.png") })
  await tap(dialog.getByRole("button", { name: "Salvar cadastro" }))
  await expect(page.getByText("29/02")).toBeVisible()
  await page.getByLabel("Nova observação").fill("Prefere o portão lateral")
  await tap(page.getByRole("button", { name: "Salvar observação" }))
  await expect(page.getByText("Observação salva.")).toBeVisible()
  const part = (name: string) => tap(page.getByRole("group", { name: "Partes do cadastro" }).getByRole("button", { name }))
  await part("Endereços")
  for (const [i, street] of ["Rua das Acácias, 10", "Rua do Trabalho, 20"].entries()) {
    await tap(page.getByRole("button", { name: "Novo endereço" }))
    await dialog.getByLabel("Endereço completo").fill(street)
    await tap(dialog.getByRole("button", { name: "Salvar endereço" }))
    await expect(page.getByRole("list", { name: "Endereços" }).getByRole("listitem")).toHaveCount(i + 1)
  }
  await tap(page.getByRole("button", { name: "Tornar preferido" }))
  await expect(page.getByRole("list", { name: "Endereços" }).getByRole("listitem").first()).toContainText("Rua do Trabalho, 20")

  // A yes needs the text the customer was shown.
  const lists = await (await page.request.get("/api/crm/lists", { headers })).json(), { cashbackPolicy: _, ...config } = lists.config
  await command("settings", { ...config, policy: "Podemos avisar sobre ofertas?" })
  await tap(page.getByRole("button", { name: "Atualizar" }))
  await part("Permissões")
  await tap(page.getByRole("group", { name: "Ofertas pelo WhatsApp" }).getByRole("button", { name: "Permite", exact: true }))
  await tap(page.getByRole("button", { name: "Registrar permissões" }))
  await expect(page.getByRole("list", { name: "Histórico de permissões" })).toContainText("Ofertas pelo WhatsApp: permitiu")

  // Join the two.
  await tap(page.getByRole("button", { name: "Comparar" }))
  await expect(page.getByRole("region", { name: "Comparação" })).toBeVisible()
  await page.screenshot({ path: info.outputPath("unir.png"), fullPage: true })
  await fits(page, "unir")
  await tap(page.getByRole("button", { name: "Unir cadastros", exact: true }))
  await tap(page.getByRole("button", { name: "Confirmar união" }))
  await expect(page.getByText("Unido com ")).toBeVisible()
  await tap(page.getByRole("button", { name: "Desfazer união" }))
  await tap(page.getByRole("button", { name: "Separar cadastros" }))
  await expect(page.getByText("Pode ser a mesma pessoa")).toBeVisible()
  await page.screenshot({ path: info.outputPath("perfil.png"), fullPage: true })

  // A dynamic segment, counted before it is saved.
  await tap(area(page, "Segmentos"))
  await tap(page.getByRole("button", { name: "Novo segmento" }))
  await dialog.getByLabel("Começar de um modelo").selectOption("Novos clientes")
  await expect(dialog.getByText(/^\d+ clientes?$/)).toBeVisible()
  await dialog.getByLabel("Nome", { exact: true }).fill("Novos " + tag)
  await page.screenshot({ path: info.outputPath("segmento.png") })
  await tap(dialog.getByRole("button", { name: "Salvar segmento" }))
  await expect(page.getByRole("list", { name: "Segmentos" })).toContainText("Novos " + tag)

  // A spreadsheet: reviewed first, then imported.
  await tap(area(page, "Cadastro"))
  await tap(section(page, "Cadastro", "Planilhas"))
  await page.locator('input[type="file"]').setInputFiles({ name: "clientes.csv", mimeType: "text/csv", buffer: Buffer.from(`Nome;Telefone;Etiquetas\nLia Planilha;${phone}2222;Panfleto\nSem Telefone;12;\n`) })
  await expect(page.getByText("Clientes novos")).toBeVisible()
  await expect(page.getByRole("region", { name: "Linhas recusadas" })).toContainText("Confira o telefone com DDD.")
  await page.screenshot({ path: info.outputPath("planilha.png"), fullPage: true })
  await tap(page.getByRole("button", { name: "Importar", exact: true }))
  await expect(page.getByText("Clientes cadastrados")).toBeVisible()
  expect(errors).toEqual([])
})

test("history, habits and every section fit the screen", async ({ page, hasTouch }, info) => {
  test.setTimeout(90_000)
  const headers = await signIn(page), tap = (at: Locator) => hasTouch ? at.tap() : at.click(), tag = info.project.name, version = await menuVersion(page, headers)
  const saved = await page.request.post("/api/customers", { headers, data: { action: "save", profile: { name: "Otávio Histórico " + tag, phone: tag === "desktop" ? "21955501111" : "21955502222", addresses: [] } } }), customer = await saved.json()
  for (let i = 0; i < 2; i++) {
    const now = new Date().toISOString(), { id: _, chatMessageId: _c, ...draft } = session.draft as typeof session.draft & { chatMessageId?: number }
    const order = await page.request.post("/api/orders", { headers, data: { ...draft, id: randomUUID(), menuVersion: version, createdAt: now, promisedAt: now, customer: customer.name, customerId: customer.id, customerVersion: customer.version, lines: draft.lines.map(l => ({ ...l, id: randomUUID() })) } })
    expect(order.status(), await order.text()).toBe(201)
  }
  await page.goto("/#/clientes")
  await tap(area(page, "Cadastro"))
  await page.getByRole("searchbox", { name: "Buscar por nome ou telefone" }).fill("otavio historico " + tag)
  await tap(page.getByRole("button", { name: "Otávio Histórico " + tag }))
  const parts = page.getByRole("group", { name: "Partes do cadastro" })
  await tap(parts.getByRole("button", { name: "Histórico" }))
  await expect(page.getByRole("list", { name: "Histórico" }).getByRole("listitem")).toHaveCount(2)
  await expect(page.getByRole("list", { name: "Histórico" })).toContainText("Pedido novo")
  await page.screenshot({ path: info.outputPath("historico.png"), fullPage: true })
  await tap(parts.getByRole("button", { name: "Hábitos" }))
  await expect(page.getByText("Nenhuma compra finalizada")).toBeVisible()
  // Back undoes the tab, then the profile.
  await page.goBack()
  await expect(page.getByRole("list", { name: "Histórico" })).toBeVisible()

  const sizes = info.project.name === "phone" ? [[375, 720], [720, 375]] : [[1280, 800], [768, 1024]]
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height })
    for (const [name, sections] of Object.entries(areas)) {
      await tap(area(page, name))
      for (const s of sections.length ? sections : [""]) {
        if (s) await tap(section(page, name, s))
        await expect(page.getByText(/^(Consultando|Carregando|Calculando|Buscando) .*…$/)).toHaveCount(0)
        await expect(page.getByText(/^Falha/)).toHaveCount(0)
        await fits(page, `${name} ${s} ${width}`)
        if (height !== 375) await page.screenshot({ path: info.outputPath(`${width}-${name}-${s || "0"}.png`), fullPage: true })
      }
    }
  }
})
