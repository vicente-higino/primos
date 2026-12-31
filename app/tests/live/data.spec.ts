import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { expect, test, type Locator } from "@playwright/test"
import { session, signIn } from "./session"
import { openSection, openView } from "../management"

test("save, download, import and restore a copy, then sign in again", async ({ page, hasTouch }, info) => {
  test.setTimeout(150_000)
  const headers = await signIn(page)
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click()
  const button = (name: string | RegExp, scope: Locator = page.locator("body")) =>
    scope.getByRole("button", { name, exact: typeof name === "string" })
  const phone = info.project.name === "phone" ? "11955550002" : "11955550001"
  await openView(page, "Gestão", tap)
  await openSection(page, "Dados", tap)
  const copies = page.getByRole("region", { name: "Cópias de segurança" })
  await tap(button("Escolher horário", copies))
  await copies.getByLabel("Início", { exact: true }).fill("18:30")
  await copies.getByLabel("Fim", { exact: true }).fill("18:30")
  await expect(button("Salvar horário", copies)).toBeDisabled()
  await copies.getByLabel("Fim", { exact: true }).fill("01:15")
  await expect(copies.getByText(/01:15 do dia seguinte/)).toBeVisible()
  await tap(button("Salvar horário", copies))
  await expect(copies.getByText("Horário salvo.")).toBeVisible()
  await expect(copies.getByText(/cópias automáticas ficam desligadas/)).toBeVisible()
  await expect(button("Escolher horário", copies)).toHaveAttribute("aria-pressed", "true")
  await tap(button("Salvar cópia agora", copies))
  await expect(copies.getByText("Cópia salva.")).toBeVisible()
  await tap(button("Salvar e testar cópia", copies))
  await expect(copies.getByText("Concluído com sucesso", { exact: true })).toBeVisible({ timeout: 45_000 })
  await page.screenshot({ path: info.outputPath("rehearsal.png"), fullPage: true })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)

  const [file] = await Promise.all([page.waitForEvent("download"), tap(button(/^Baixar cópia/, copies).first())])
  const path = info.outputPath("copia.dump")
  await file.saveAs(path)
  expect(readFileSync(path).subarray(0, 5).toString()).toBe("PGDMP")

  const customers = page.getByRole("region", { name: "Importar clientes" })
  await customers.locator("input[type=file]").setInputFiles({ name: "clientes.csv", mimeType: "text/csv",
    buffer: Buffer.from(`Nome;Telefone;Endereço\r\nCliente fictício;${phone};Rua Teste, 10\r\nSem telefone;;`) })
  let dialog = page.getByRole("dialog")
  await expect(dialog.getByText("Linha 3 · Confira o telefone com DDD.")).toBeVisible()
  await page.screenshot({ path: info.outputPath("customers.png") })
  await tap(button("Importar 1", dialog))
  await expect(customers.getByText("1 cliente importado.")).toBeVisible()

  const exports = page.getByRole("region", { name: "Exportar planilhas" })
  const [csv] = await Promise.all([page.waitForEvent("download"), tap(button("Baixar CSV de Clientes", exports))])
  expect(csv.suggestedFilename()).toMatch(/^primos-clientes-.*\.csv$/)
  expect(readFileSync(await csv.path(), "utf8")).toContain("Cliente fictício")
  await tap(button("Escolher datas", exports))
  await exports.getByLabel("De", { exact: true }).fill("2020-01-01")
  await expect(button("Baixar CSV de Pedidos", exports)).toBeDisabled()
  await expect(button("Baixar CSV de Clientes", exports)).toBeEnabled()
  await tap(button("Este mês", exports))
  await expect(button("Baixar CSV de Pedidos", exports)).toBeEnabled()

  for (const target of await page.getByRole("region").getByRole("button").all())
    expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(48)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: info.outputPath("data.png"), fullPage: true })

  await copies.locator("input[type=file]").setInputFiles({ name: "x.dump", mimeType: "application/octet-stream", buffer: Buffer.from("texto") })
  await expect(copies.getByText("Este arquivo não é uma cópia completa do Primos.")).toBeVisible()
  await copies.locator("input[type=file]").setInputFiles(path)
  dialog = page.getByRole("dialog")
  await expect(dialog).toContainText(session.login)
  await expect(dialog).toContainText("endereços na rede")
  await expect(button("Substituir os dados", dialog)).toBeDisabled()
  await tap(dialog.getByRole("checkbox", { name: /só um servidor/ }))
  await expect(button("Substituir os dados", dialog)).toBeEnabled()
  await page.screenshot({ path: info.outputPath("restore.png") })
  await tap(button("Cancelar", dialog))
  await expect(copies.getByText(/Importada/).first()).toBeVisible()
  await tap(button(/^Restaurar cópia/, copies).first())
  await expect(dialog.getByRole("heading", { name: /^Restaurar cópia de/ })).toBeVisible()
  if (await dialog.getByRole("checkbox").count()) await tap(dialog.getByRole("checkbox"))
  await tap(button("Substituir os dados", page.getByRole("dialog")))

  await expect(page.getByText("Dados restaurados. Entre com uma conta da cópia.")).toBeVisible({ timeout: 60_000 })
  await page.screenshot({ path: info.outputPath("signin.png") })
  expect((await page.request.get("/api/queue", { headers })).status()).toBe(428)
  // signIn puts its first session back whenever this page loads without one, so sign in on another tab.
  const tab = await page.context().newPage()
  await tab.goto("/")
  await tab.getByLabel("Usuário").fill(session.login)
  await tab.locator("#staff-password").fill(session.secret)
  await tap(tab.getByRole("button", { name: "Entrar", exact: true }))
  await expect(tab.getByRole("heading", { name: "Escolha uma tela" })).toBeVisible()
  // The customer imported after the copy is gone again.
  const { token } = await (await page.request.post("/api/session", { headers: { authorization: headers.authorization },
    data: { login: session.login, secret: session.secret } })).json()
  const found = await page.request.post("/api/customers", { headers: { authorization: headers.authorization, "x-staff-session": token }, data: { action: "search", query: phone, offset: 0 } })
  expect((await found.json()).customers).toEqual([])
})

test("import only the menu of a copy and stay signed in", async ({ page, hasTouch }, info) => {
  test.setTimeout(90_000)
  const headers = await signIn(page)
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click()
  const button = (name: string | RegExp, scope: Locator = page.locator("body")) =>
    scope.getByRole("button", { name, exact: typeof name === "string" })
  type Item = { id: string; name: string; base: number }
  const menu = async (): Promise<{ version: number; items: Item[] }> => (await page.request.get("/api/menu", { headers })).json()
  const orders = async () => (await (await page.request.get("/api/queue", { headers })).json()).orders.length
  const publish = async (change: Partial<Item>) => {
    const { version, items } = await menu()
    const product = { ...items.find(item => item.name === "X-tudo")!, ...change }
    expect((await page.request.post("/api/menu", { headers, data: { version, product } })).ok()).toBe(true)
  }
  const before = (await menu()).items.find(item => item.name === "X-tudo")!
  // The first publication fills in optional fields, so the copy holds the menu as Cardápio saves it.
  await publish({})
  await openView(page, "Gestão", tap)
  await openSection(page, "Dados", tap)
  const copies = page.getByRole("region", { name: "Cópias de segurança" })
  await tap(button("Salvar cópia agora", copies))
  await expect(copies.getByText("Cópia salva.")).toBeVisible()
  await publish({ base: before.base + 7 })
  const total = await orders()

  await tap(button(/^Restaurar cópia/, copies).first())
  const dialog = page.getByRole("dialog")
  await tap(button("Escolher partes", dialog))
  const parts = dialog.getByRole("group", { name: "Partes da cópia" })
  // Reading the copy starts PostgreSQL's own programs, which are slow while other tests use the computer.
  await expect(button(/^Cardápio/, parts)).toBeEnabled({ timeout: 45_000 })
  await expect(button(/^Cardápio\s*\d+ agora · \d+ na cópia$/, parts)).toBeVisible()
  await expect(button(/^Clientes/, parts)).toBeDisabled()
  await expect(button("Importar", dialog)).toBeDisabled()
  await tap(button(/^Cardápio/, parts))
  await expect(button(/^Cardápio/, parts)).toHaveAttribute("aria-pressed", "true")
  await expect(dialog.getByRole("region", { name: "Cardápio" })).toHaveText(/Produtos alterados1$/)
  await expect(dialog.getByText("serão substituídos")).toHaveCount(0)
  for (const target of await dialog.getByRole("button").all()) expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(48)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.waitForTimeout(400) // Button colours fade in.
  await page.screenshot({ path: info.outputPath("parts.png") })
  await tap(button("Importar", dialog))
  await expect(copies.getByText("Importado: Cardápio.")).toBeVisible({ timeout: 20_000 })
  await expect(dialog).toHaveCount(0)
  await page.screenshot({ path: info.outputPath("imported.png") })

  const after = (await menu()).items.find(item => item.name === "X-tudo")!
  expect([after.id, after.base]).toEqual([before.id, before.base])
  expect(await orders()).toBe(total)
})

test("send an encrypted copy outside, open it with its password and turn it off", async ({ page, hasTouch }, info) => {
  await signIn(page)
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click()
  const folder = mkdtempSync(join(tmpdir(), "primos-fora-"))
  const password = "senha fictícia longa"
  await openView(page, "Gestão", tap)
  await openSection(page, "Dados", tap)
  const outside = page.getByRole("region", { name: "Cópia fora deste computador" })
  const button = (name: string, scope: Locator = outside) => scope.getByRole("button", { name, exact: true })
  try {
    await outside.getByLabel("Pasta").fill(folder)
    await outside.getByLabel("Senha", { exact: true }).fill("curta")
    await tap(button("Salvar e enviar"))
    await expect(outside.getByText("Use pelo menos 12 caracteres.")).toBeVisible()
    await expect(outside.getByText("As senhas não conferem.")).toBeVisible()
    await page.screenshot({ path: info.outputPath("outside-form.png"), fullPage: true })
    await outside.getByLabel("Senha", { exact: true }).fill(password)
    await outside.getByLabel("Repita a senha").fill(password)
    await tap(button("Salvar e enviar"))
    await expect(outside.getByText("Cópia enviada e conferida.")).toBeVisible()
    const [name] = readdirSync(folder)
    expect(name).toMatch(/\.primos$/)
    for (const target of await outside.getByRole("button").all()) expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(48)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await outside.scrollIntoViewIfNeeded()
    await page.screenshot({ path: info.outputPath("outside.png") })

    await page.getByRole("region", { name: "Cópias de segurança" }).locator("input[type=file]").setInputFiles(join(folder, name))
    const dialog = page.getByRole("dialog")
    await dialog.getByLabel("Senha").fill("senha errada mesmo")
    await tap(button("Abrir cópia", dialog))
    await expect(dialog.getByText("Senha incorreta ou arquivo danificado.")).toBeVisible()
    await page.screenshot({ path: info.outputPath("password.png") })
    await dialog.getByLabel("Senha").fill(password)
    await tap(button("Abrir cópia", dialog))
    await expect(dialog.getByRole("heading", { name: /^Restaurar cópia de/ })).toBeVisible()
    await tap(button("Cancelar", dialog))
    await tap(button("Desligar"))
    await tap(button("Desligar", page.getByRole("dialog")))
    await expect(outside.getByLabel("Pasta")).toHaveValue("")
    expect(readdirSync(folder)).toContain(name)
  } finally { rmSync(folder, { recursive: true, force: true }) }
})

test("find an update, install it and see a failed one", async ({ page, hasTouch }, info) => {
  await signIn(page)
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click()
  // The live server is not a Windows service, so its update answers are replaced. tests/updates.ps1 covers the real ones.
  const health = await (await page.request.get("/api/health")).json()
  const view = { version: health.version, ready: true, available: null as unknown, checkedAt: null as string | null, phase: "idle", step: null as string | null, percent: 0, activity: null as unknown, last: null as unknown }
  let started = "", again: unknown, published = "98.0.0", returned = false, confirmed = 0
  await page.route("**/api/data/update", route => {
    if (route.request().method() === "POST") {
      ({ version: started, again } = route.request().postDataJSON())
      Object.assign(view, { phase: "downloading", percent: 40 })
    }
    return route.fulfill({ json: view })
  })
  await page.route("**/api/data/update/install", route => {
    confirmed++
    Object.assign(view, { phase: "installing", step: "checking", activity: null })
    return route.fulfill({ json: view })
  })
  await page.route("**/api/data/update/check", route => {
    Object.assign(view, { checkedAt: new Date().toISOString(), available: { version: published, notes: "Correções na cozinha.", size: 1, returned } })
    return route.fulfill({ json: view })
  })
  const button = (name: string, scope: Locator = page.locator("body")) => scope.getByRole("button", { name, exact: true })
  await openView(page, "Gestão", tap)
  await openSection(page, "Dados", tap)
  const panel = page.getByRole("region", { name: "Versão do Primos" })
  const check = button("Procurar atualizações", panel)
  await tap(check)
  await expect(panel.getByText("Versão 98.0.0 disponível")).toBeVisible()
  // A version published after that replaces the one on offer.
  published = "99.0.0"
  expect((await check.boundingBox())!.height).toBeGreaterThanOrEqual(48)
  await tap(check)
  await expect(panel.getByText("Versão 99.0.0 disponível")).toBeVisible()
  expect((await button("Atualizar", panel).boundingBox())!.height).toBeGreaterThanOrEqual(48)
  await page.screenshot({ path: info.outputPath("update.png") })
  await tap(button("Atualizar", panel))
  await expect(page.getByRole("dialog")).toContainText("em andamento")
  await page.screenshot({ path: info.outputPath("update-review.png") })
  await tap(button("Atualizar agora", page.getByRole("dialog")))
  await expect(panel.getByText("Baixando 40%")).toBeVisible()
  expect(started).toBe("99.0.0")
  expect(again).toBeUndefined()
  // The download ended with orders in progress, so somebody chooses the moment.
  Object.assign(view, { phase: "waiting", activity: { orders: 2, charges: 1 } })
  await expect(panel.getByText("Atualização pronta para instalar")).toBeVisible()
  await expect(panel.getByText("2 pedidos em andamento · 1 cobrança aberta")).toBeVisible()
  expect((await button("Instalar agora", panel).boundingBox())!.height).toBeGreaterThanOrEqual(48)
  await page.screenshot({ path: info.outputPath("update-waiting.png") })
  await tap(button("Instalar agora", panel))
  await expect(panel.getByText("Conferindo os arquivos")).toBeVisible()
  expect(confirmed).toBe(1)
  Object.assign(view, { step: "assembling", percent: 43 })
  await expect(panel.getByText("Preparando os arquivos 43%")).toBeVisible()
  await expect(panel.getByText("O Primos continua aberto.")).toBeVisible()
  view.step = "switching"
  await expect(panel.getByText("Instalando. Não desligue este computador.")).toBeVisible()
  await page.screenshot({ path: info.outputPath("update-installing.png") })

  // The helper went back to this version, so the page reloads and tells why.
  Object.assign(view, { phase: "idle", step: null, last: { from: health.version, to: "99.0.0", at: new Date().toISOString(), outcome: "returned", cause: "start", kept: false, problem: "Veja primos.log" } })
  await page.waitForEvent("load")
  const alert = panel.getByRole("alert")
  await expect(alert).toContainText(`Atualização para 99.0.0 desfeita. A versão ${health.version} voltou.`)
  await expect(alert).toContainText("A versão nova não abriu.")
  await expect(alert).toContainText("Pedidos e pagamentos estão como antes da atualização.")
  await expect(alert.getByText("Veja primos.log")).toBeHidden()
  const details = alert.getByText("Detalhes para o suporte")
  expect((await details.boundingBox())!.height).toBeGreaterThanOrEqual(48)
  await tap(details)
  await expect(alert.getByText("Veja primos.log")).toBeVisible()
  await page.screenshot({ path: info.outputPath("update-returned.png") })
  // The same version again needs a second look.
  returned = true
  await tap(check)
  await tap(button("Atualizar", panel))
  await expect(page.getByRole("dialog")).toContainText("Esta versão já foi tentada neste computador")
  await page.screenshot({ path: info.outputPath("update-again.png") })
  await tap(button("Tentar de novo", page.getByRole("dialog")))
  await expect(panel.getByText("Baixando 40%")).toBeVisible()
  expect(again).toBe(true)
  // Nothing was changed: a reason, and the next step.
  Object.assign(view, { phase: "idle", available: null, last: { ...view.last as object, outcome: "failed", cause: "space", problem: "" } })
  await expect(alert).toContainText("Falta espaço no disco deste computador.")
  await expect(alert).toContainText("Apague arquivos que não são do Primos e tente de novo.")
  // Another version was installed by hand since, so that failure is over.
  Object.assign(view, { last: { ...view.last as object, from: "0.0.1" } })
  await page.reload()
  await expect(button("Procurar atualizações", panel)).toBeVisible()
  await expect(panel.getByRole("alert")).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test("a screen left open across an update offers to reload", async ({ page, context, hasTouch }) => {
  await signIn(page)
  await expect(page.locator("footer")).toContainText("versão")
  await page.route("**/api/health", async route => route.fulfill({ json: { ok: true, database: "connected", demo: true, version: "99.0.0", terminals: [] } }))
  await context.setOffline(true)
  await expect(page.getByText(/Conexão interrompida/).first()).toBeVisible({ timeout: 40_000 })
  await context.setOffline(false)
  const reload = page.getByRole("button", { name: "Atualizar tela" })
  await expect(reload).toBeVisible({ timeout: 40_000 })
  // The version is read again on reconnecting, so the pretended one has to last until then.
  await expect(page.getByText(/^(Servidor conectado|Conectado)$/).filter({ visible: true }).first()).toBeVisible()
  await expect(reload).toBeVisible()
  await page.unroute("**/api/health")
  await Promise.all([page.waitForEvent("load"), hasTouch ? reload.tap() : reload.click()])
  await expect(reload).toHaveCount(0)
})
