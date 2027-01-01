import { expect, test, type Locator } from "@playwright/test"
import type { HealthView } from "../../src/health"
import { openSection, openView } from "../management"

test("top bar keeps service one tap away and account actions apart", async ({ page, hasTouch }) => {
  const activate = (locator: Locator) => hasTouch ? locator.tap() : locator.click()
  await page.goto("/tests/browser/shell.html")
  const header = page.locator("header")
  const nav = page.getByRole("navigation", { name: "Visualização" })
  const account = header.getByRole("button", { name: /ana\.teste/ })
  await expect(nav.getByRole("button")).toHaveText(["Pedidos", "Cozinha", "Entregas", "Caixa", "Mais"])
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  for (const button of await header.getByRole("button").all()) {
    const box = (await button.boundingBox())!
    expect(box.height).toBeGreaterThanOrEqual(48)
    expect(box.width).toBeGreaterThanOrEqual(48)
  }
  // The connection status sits right beside the account button.
  const status = (await header.getByRole("status").boundingBox())!
  const accountBox = (await account.boundingBox())!
  expect(accountBox.x - (status.x + status.width)).toBeLessThan(40)
  expect(Math.abs(status.y + status.height / 2 - (accountBox.y + accountBox.height / 2))).toBeLessThan(4)
  const bar = (await header.boundingBox())!.height
  if (hasTouch) expect(bar).toBeLessThan(125)
  else {
    expect(bar).toBeLessThan(80)
    expect(Math.abs(accountBox.y - (await nav.getByRole("button").first().boundingBox())!.y)).toBeLessThan(12)
  }

  // Sair and PIN stay out of the bar until the account is opened.
  await expect(header.getByRole("button", { name: "Sair" })).toHaveCount(0)
  await expect(account).toHaveAttribute("aria-expanded", "false")
  await activate(account)
  const panel = page.getByRole("group", { name: "Conta" })
  await expect(panel).toContainText("Gerente")
  await expect(panel.getByRole("button", { name: "PIN" })).toBeVisible()
  const panelBox = (await panel.boundingBox())!
  expect(panelBox.x).toBeGreaterThanOrEqual(0)
  expect(panelBox.x + panelBox.width).toBeLessThanOrEqual(page.viewportSize()!.width)
  // The PIN dialog opens over the panel; closing it leaves the panel as it was.
  await activate(panel.getByRole("button", { name: "PIN" }))
  const pin = page.getByRole("dialog", { name: "PIN de aprovação" })
  await expect(pin).toBeVisible()
  if (hasTouch) await activate(pin.getByRole("button", { name: "Cancelar" }))
  else await page.keyboard.press("Escape")
  await expect(pin).toBeHidden()
  await expect(panel).toBeVisible()
  if (!hasTouch) {
    await page.keyboard.press("Escape")
    await expect(panel).toBeHidden()
    await expect(account).toBeFocused()
    await activate(account)
  }
  await activate(header.getByText("PRIMOS"))
  await expect(panel).toBeHidden()
  await activate(account)
  await activate(panel.getByRole("button", { name: "Sair" }))
  await expect(page.getByText("Saiu")).toBeVisible()

  await openView(page, "Gestão", activate)
  await expect(nav.getByRole("button", { name: "Mais telas · Gestão" })).toHaveAttribute("aria-pressed", "true")
  await expect(page.getByRole("heading", { name: "Gestão" })).toBeVisible()
})

test("the account panel stays on screen when a long login wraps the bar", async ({ page, hasTouch }) => {
  await page.goto("/tests/browser/shell.html?views=0&name=funcionario.de.nome.comprido")
  const account = page.getByRole("button", { name: /funcionario/ })
  await (hasTouch ? account.tap() : account.click())
  const box = (await page.getByRole("group", { name: "Conta" }).boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width)
})

test("a short menu needs no Mais button", async ({ page }) => {
  await page.goto("/tests/browser/shell.html?many=1&views=4")
  const nav = page.getByRole("navigation", { name: "Visualização" })
  await expect(nav.getByRole("button")).toHaveText(["Pedidos", "Pedidos online", "WhatsApp", "Financeiro"])
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test("service stays first as channels move between the bar and Mais", async ({ page, hasTouch }) => {
  const activate = (button: Locator) => hasTouch ? button.tap() : button.click()
  await page.goto("/tests/browser/shell.html?many=1")
  const nav = page.getByRole("navigation", { name: "Visualização" })
  const shown = nav.getByRole("button")
  const more = nav.getByRole("button", { name: /^Mais telas/ })
  const service = ["Pedidos", "Cozinha", "Entregas", "Caixa"]
  for (const width of [320, 375, 540, 740, 768, 992, 1024, 1280]) {
    await page.setViewportSize({ width, height: width === 740 ? 360 : 800 })
    const channels = width >= 992 ? ["Pedidos online", "WhatsApp"] : []
    await expect(shown).toHaveText([...service, ...channels, "Mais"])
    const header = page.getByRole("banner")
    expect((await header.boundingBox())!.height, width + " px").toBeLessThan(width < 730 ? 125 : 80)
    expect(await shown.evaluateAll(all => new Set(all.map(b => b.getBoundingClientRect().top)).size)).toBe(1)
    expect(await header.getByRole("button").evaluateAll(all => all.every(b =>
      b.getBoundingClientRect().height >= 48 && b.getBoundingClientRect().width >= 48 && b.scrollWidth <= b.clientWidth))).toBe(true)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  }
  if (hasTouch) await page.setViewportSize({ width: 320, height: 640 })
  await activate(more)
  await expect(more).toHaveAttribute("aria-expanded", "true")
  await expect(shown).toHaveCount(13)
  await expect(nav.getByRole("group", { name: "Canais" })).toHaveCount(hasTouch ? 1 : 0)
  await expect(nav.getByRole("group", { name: "Produtos" }).getByRole("button")).toHaveText(["Cardápio", "Estoque"])
  await expect(nav.getByRole("group", { name: "Administração" }).getByRole("button")).toHaveText(["Financeiro", "Gestão"])
  for (const button of await shown.all()) expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(48)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await activate(nav.getByRole("group", { name: "Clientes e ofertas" }).getByRole("button", { name: "Promoções" }))
  await expect(more).toHaveText("Mais")
  await expect(more).toHaveAccessibleName("Mais telas · Promoções")
  await expect(more).toHaveAttribute("aria-expanded", "false")
  await expect(page.getByRole("heading", { name: "Promoções" })).toBeVisible()
  await activate(more)
  await expect(nav.getByRole("button", { name: "Promoções", exact: true })).toHaveAttribute("aria-pressed", "true")
  await activate(page.getByText("PRIMOS"))
  await expect(more).toHaveAttribute("aria-expanded", "false")
})

test("Mais moves keyboard focus into the groups and returns it on Escape or selection", async ({ page }) => {
  await page.goto("/tests/browser/shell.html")
  const nav = page.getByRole("navigation", { name: "Visualização" })
  const more = nav.getByRole("button", { name: /^Mais telas/ })
  await more.press("Enter")
  await expect(nav.getByRole("button", { name: "Cardápio" })).toBeFocused()
  await page.keyboard.press("Tab")
  await expect(nav.getByRole("button", { name: "Estoque" })).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(more).toBeFocused()
  await expect(more).toHaveAttribute("aria-expanded", "false")
  await page.keyboard.press("Enter")
  await page.keyboard.press("Enter")
  await expect(more).toBeFocused()
  await expect(more).toHaveAccessibleName("Mais telas · Cardápio")
})

test("connection state stays readable on narrow screens", async ({ page, hasTouch }) => {
  await page.goto("/tests/browser/shell.html?state=offline")
  await expect(page.getByRole("status").getByText(hasTouch ? "Sem servidor" : "Servidor indisponível", { exact: true })).toBeVisible()
})

test("Back and Forward move between views, close dialogs first and keep each scroll position", async ({ page, hasTouch }) => {
  const activate = (locator: Locator) => hasTouch ? locator.tap() : locator.click()
  await page.goto("/tests/browser/shell.html?tall=1")
  const nav = page.getByRole("navigation", { name: "Visualização" })
  const heading = page.getByRole("heading", { level: 1 })
  const scrollY = () => page.evaluate(() => scrollY)
  await expect(page).toHaveURL(/#\/pedidos$/)

  await activate(nav.getByRole("button", { name: "Caixa" }))
  await expect(page).toHaveURL(/#\/caixa$/)
  await page.evaluate(() => scrollTo(0, 900))
  await expect.poll(scrollY).toBe(900)
  // A tap would first scroll the phone header back into view; this step is about history, so click in place.
  await openView(page, "Gestão", target => target.dispatchEvent("click"))
  await expect(heading).toHaveText("Gestão")
  await expect.poll(scrollY).toBe(0)

  await page.goBack()
  await expect(heading).toHaveText("Caixa")
  await expect(nav.getByRole("button", { name: "Caixa" })).toHaveAttribute("aria-pressed", "true")
  await expect.poll(scrollY).toBe(900)
  await page.goForward()
  await expect(heading).toHaveText("Gestão")
  await expect.poll(scrollY).toBe(0)

  // A reload stays on the view and its scroll position.
  await page.evaluate(() => scrollTo(0, 500))
  await page.reload()
  await expect(heading).toHaveText("Gestão")
  await expect.poll(scrollY).toBe(500)

  // Back closes an open dialog and stays on the view; the next Back leaves it.
  const account = page.locator("header").getByRole("button", { name: /ana\.teste/ })
  const pin = page.getByRole("dialog", { name: "PIN de aprovação" })
  await activate(account)
  await activate(page.getByRole("group", { name: "Conta" }).getByRole("button", { name: "PIN" }))
  await expect(pin).toBeVisible()
  await page.goBack()
  await expect(pin).toBeHidden()
  await expect(heading).toHaveText("Gestão")
  await expect(page).toHaveURL(/#\/gestao$/)

  // A dialog closed by its own button leaves no extra step behind.
  await activate(page.getByRole("group", { name: "Conta" }).getByRole("button", { name: "PIN" }))
  await expect(pin).toBeVisible()
  await activate(pin.getByRole("button", { name: "Cancelar" }))
  await expect(pin).toBeHidden()
  await page.goBack()
  await expect(heading).toHaveText("Caixa")
  await page.goBack()
  await expect(heading).toHaveText("Pedidos")
  await expect(page).toHaveURL(/#\/pedidos$/)
})

test("Back returns to the previous Gestão section, and a reload keeps the section", async ({ page, hasTouch }) => {
  const activate = (locator: Locator) => hasTouch ? locator.tap() : locator.click()
  await page.route("**/api/**", route => route.fulfill({ status: 503, json: { error: "offline" } }))
  await page.goto("/tests/browser/shell.html?manager=1")
  await openView(page, "Gestão", activate)
  const sections = page.getByRole("group", { name: "Seções da gestão" })
  // The fixture has its own heading above the panel.
  const title = page.locator("main").getByRole("heading", { level: 1 }).last()
  const back = page.getByRole("button", { name: /^Voltar para / }).filter({ visible: true })
  await expect(title).toHaveText("Painel do gerente")
  await expect(back).toHaveCount(0)
  await openSection(page, "Turnos", activate)
  await expect(title).toHaveText("Turnos")
  await page.reload()
  await expect(title).toHaveText("Turnos")
  // Phones pass through the area; a larger screen returns straight to the home page.
  await expect(back).toHaveText(hasTouch ? "‹ Relatórios" : "‹ Gestão")
  await activate(back)
  await expect(title).toHaveText(hasTouch ? "Relatórios" : "Painel do gerente")
  if (hasTouch) await activate(back)
  await expect(sections).toBeVisible()
  await openSection(page, "Equipe", activate)
  await expect(title).toHaveText("Equipe")
  await page.goBack()
  if (hasTouch) await page.goBack()
  await expect(title).toHaveText("Painel do gerente")
  await page.goForward()
  await expect(title).toHaveText(hasTouch ? "Equipe e acesso" : "Equipe")
  // Back past the home page leaves Gestão.
  await page.goBack()
  await page.goBack()
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Pedidos")
  await expect(sections).toHaveCount(0)
})

test("the footer stays at the bottom of the screen on short views and after the content on long ones", async ({ page, hasTouch }) => {
  const activate = (locator: Locator) => hasTouch ? locator.tap() : locator.click()
  await page.goto("/tests/browser/shell.html?tall=cash")
  const nav = page.getByRole("navigation", { name: "Visualização" })
  const footer = page.getByRole("contentinfo")
  const bottom = () => footer.evaluate(node => Math.round(node.getBoundingClientRect().bottom + scrollY))
  const pageHeight = () => page.evaluate(() => document.documentElement.scrollHeight)
  const screen = page.viewportSize()!.height
  await expect.poll(bottom).toBe(screen)
  expect(await pageHeight()).toBe(screen)

  await activate(nav.getByRole("button", { name: "Caixa" }))
  await expect.poll(bottom).toBeGreaterThan(screen)
  expect(await bottom()).toBe(await pageHeight())
  const last = (await page.getByText("Linha 80", { exact: true }).boundingBox())!
  expect(last.y + last.height).toBeLessThanOrEqual((await footer.boundingBox())!.y)

  await openView(page, "Estoque", activate)
  await expect.poll(bottom).toBe(screen)
})

/** Fictional readings with something wrong in every section. */
function health(changes: Partial<HealthView> = {}): HealthView {
  const at = "2026-12-20T12:00:00Z"
  const screen = { station: null, terminal: null, outsideLogin: null, lastSeenAt: at, signedOut: false }
  return {
    store: null, mercadoPago: null, now: at, startedAt: at, version: "0.7.6",
    devices: { list: [
      { ...screen, id: "1", name: "Tablet da chapa", station: "Grill", state: "disconnected" },
      { ...screen, id: "2", name: "Caixa principal", terminal: "Cashier", state: "active" },
      { ...screen, id: "5", name: "Navegador fechado", state: "disconnected" },
      { ...screen, id: "3", name: "Notebook antigo", state: "inactive" },
    ], revoked: [{ id: "4", name: "Celular perdido", at }] },
    printing: { printers: [{ id: 1, name: "Cozinha", virtual: false, state: "ok", note: "", lastAt: at, paper: { state: "low", at } }],
      issues: ["Cozinha · Pouco papel. Separe outra bobina."],
      agents: [{ id: 1, name: "Balcão", installed: true, state: "active", lastSeenAt: at, info: { version: 2, startup: "boot" } }],
      failed: 1, uncertain: 1, retry: 1, pending: 1 },
    data: { backups: { latest: at, latestTested: false, attempt: null, seconds: null, daily: true, dailyFailed: true, overdue: false, outside: null }, interruptedAt: null, disk: { free: 90 * 1024 ** 3, total: 200 * 1024 ** 3, low: false },
      update: { supported: true, available: null, checkedAt: null, phase: "idle", problem: "" } },
    ...changes,
  }
}

test("system health separates device states, links each warning and recovers", async ({ page, hasTouch }, info) => {
  const activate = (locator: Locator) => hasTouch ? locator.tap() : locator.click()
  let mode: "ok" | "database" | "server" | "recovered" = "ok"
  await page.route("**/api/**", route => route.fulfill({ status: 503, json: {} }))
  await page.route("**/api/manager/health", route => mode === "server" ? route.abort() : mode === "database" ? route.fulfill({ status: 503, json: {} })
    : route.fulfill({ json: mode === "ok" ? health({ store: { local: "running", tunnel: "failed" }, mercadoPago: { credentials: true, automaticPix: false } }) : health({ devices: { list: [], revoked: [] }, printing: { printers: [], agents: [], failed: 0, uncertain: 0, retry: 0, pending: 0 },
      data: { ...health().data!, backups: { latest: "2026-12-22T12:00:00Z", latestTested: false, attempt: null, seconds: null, daily: true, dailyFailed: false, overdue: false, outside: null } } }) }))
  await page.goto("/tests/browser/shell.html?manager=1&operations=1&can=devices.manage,printers.manage,data.manage,store.publish,settings.manage#/gestao")
  // The home page already counts what needs attention.
  await expect(page.getByRole("group", { name: "Seções da gestão" }).getByText("4 avisos").filter({ visible: true })).toHaveCount(1)
  const open = () => openSection(page, "Diagnóstico", activate)
  await open()
  const summary = page.getByRole("region", { name: "Situação agora" })
  const devices = page.getByRole("region", { name: "Dispositivos" })
  await expect(summary).toContainText("4 avisos")
  await expect(summary).toContainText("Confira no papel antes de repetir · 1")
  await expect(summary).toContainText("Cozinha · Pouco papel. Separe outra bobina.")
  await expect(summary).toContainText("Impressões com falha · 1")
  await expect(page.getByRole("region", { name: "Impressão" })).toContainText("Agente v2 · Inicia com o Windows")
  await expect(page.getByRole("region", { name: "Mercado Pago" })).toContainText("não foi testada")
  await expect(page.getByRole("region", { name: "Loja online" })).toContainText("Falhou")
  await expect(devices).toContainText("Ativos agora · 1")
  await expect(devices.getByText("Desconectado", { exact: true }).filter({ visible: true })).toBeVisible()
  await expect(devices.getByText("Navegador fechado")).toBeHidden()
  await activate(devices.getByText("Outras telas desconectadas · 1"))
  await expect(devices.getByText("Navegador fechado")).toBeVisible()
  await expect(devices.getByText("Notebook antigo")).toBeHidden()
  await activate(devices.getByText("Inativos há mais de 24 h · 1"))
  await expect(devices.getByText("Notebook antigo")).toBeVisible()
  await activate(devices.getByText("Revogados recentemente · 1"))
  await expect(devices.getByText("Celular perdido")).toBeVisible()
  await page.screenshot({ path: info.outputPath("health.png"), fullPage: true })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  for (const button of await page.getByRole("list", { name: "Avisos" }).getByRole("button").all()) expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(48)

  for (const [warning, section] of [["Tablet da chapa · Sem conexão", "Dispositivos"], ["Impressão precisa de atenção", "Impressoras"], ["Falha na cópia diária", "Dados"]]) {
    await activate(page.getByRole("button", { name: `Abrir ${section} · ${warning}` }))
    await expect(page.getByRole("heading", { level: 1, name: section, exact: true })).toBeVisible()
    await open()
  }
  for (const [action, heading] of [["Abrir Loja online · Falha na conexão da loja com a internet", "Situação"], ["Ver configuração", "Mercado Pago"]]) {
    await activate(page.getByRole("button", { name: action, exact: true }))
    await expect(page.getByRole("heading", { level: 1, name: heading, exact: true })).toBeVisible()
    await open()
  }
  const reload = page.getByRole("button", { name: "Atualizar painel" })
  mode = "database"
  await activate(reload)
  await expect(summary).toContainText("Banco de dadosIndisponível")
  await expect(summary).toContainText("ServidorDisponível")
  await expect(devices, "old readings are not shown as current").toHaveCount(0)
  mode = "server"
  await activate(reload)
  await expect(summary).toContainText("ServidorSem conexão")
  mode = "recovered"
  await activate(reload)
  await expect(summary).toContainText("Nenhum aviso")
})

test("system health hides what the role cannot manage", async ({ page }) => {
  let requested = 0
  await page.route("**/api/**", route => route.fulfill({ status: 503, json: {} }))
  await page.route("**/api/manager/health", route => { requested++; return route.fulfill({ json: health({ devices: null, data: null }) }) })
  await page.goto("/tests/browser/shell.html?manager=1&operations=1&can=printers.manage#/gestao")
  await openSection(page, "Diagnóstico")
  await expect(page.getByRole("region", { name: "Impressão" })).toBeVisible()
  for (const name of ["Dispositivos", "Dados e versão", "Loja online", "Mercado Pago"]) await expect(page.getByRole("region", { name })).toHaveCount(0)
  await expect(page.getByRole("list", { name: "Avisos" }).getByRole("button")).toHaveCount(1)
  requested = 0
  await page.goto("about:blank")
  await page.goto("/tests/browser/shell.html?manager=1&operations=1&can=reports.view,audit.view#/gestao")
  const areas = page.getByRole("group", { name: "Seções da gestão" })
  await expect(areas.getByRole("button", { name: /^(Registro|Equipe e acesso)$/ })).toBeVisible()
  await expect(areas.getByRole("button", { name: /^(Diagnóstico|Sistema)$/ })).toHaveCount(0)
  expect(requested).toBe(0)
})

test("live operations counts orders once and links to the relevant work", async ({ page, hasTouch }) => {
  const activate = (locator: Locator) => hasTouch ? locator.tap() : locator.click()
  const amount = { count: 0, amount: 0 }
  await page.route("**/api/manager", route => route.fulfill({ json: { report: {
    day: "2026-12-22", total: 0, sales: { cash: amount, pix: amount, card: amount },
  } } }))
  let failed = false
  await page.route("**/api/manager/health", route => route.fulfill({ status: failed ? 503 : 200, json: health() }))
  const shortage = (id: number, risk: string | null, state = "estimated") => ({ id, name: "Ingrediente " + id, risk, state, available: 1, doubts: [],
    projection: state === "insufficient" ? null : { shortage: ["2026-12-22", "2026-12-23"] } })
  const expiring = (days: number) => new Date(Date.now() + days * 86_400_000).toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" })
  const expiries = [{ id: 1, name: "Queijo", on: expiring(-1) }, { id: 1, name: "Queijo", on: expiring(1) }, { id: 2, name: "Alface", on: expiring(1) }, { id: 3, name: "Bacon", on: expiring(30) }]
  await page.route("**/api/inventory/forecast", route => route.fulfill({ status: failed ? 503 : 200, json: { version: 1, coverage: 7, today: "2026-12-22", next: "2026-12-22", expiries,
    gaps: { untracked: [], withoutRecipe: [] }, items: [shortage(1, "maybe"), shortage(2, "out"), shortage(3, "next"), shortage(4, "next"), shortage(5, "coverage"), shortage(6, null, "insufficient")] } }))
  await page.goto("/tests/browser/shell.html?manager=1&operations=1#/gestao")
  const day = page.getByRole("region", { name: "Resumo do dia" })
  for (const text of ["3 pedidos", "1 em atraso", "1 entrega"]) await expect(day).toContainText(text)
  await activate(day.getByRole("button", { name: "Ver o dia" }))
  const panel = page.getByRole("region", { name: "Operação agora" })
  for (const text of ["Cozinha · 3 pedidos ativos", "1 em preparo", "1 atrasado", "1 próximo do prazo",
    "#100", "#101", "Prontos aguardando · 2", "1 sem entregador", "1 aguardando saída", "#104", "2 ingredientes", "Comprar em breve · 4 podem faltar no próximo atendimento", "Ingrediente 2, Ingrediente 3, Ingrediente 4 e mais 1", "1 sem previsão", "Validade · 2 ingredientes vencendo", "Queijo · venceu ontem, Alface · vence amanhã", "Impressões para conferir · 3", "20/12/2026", "Falha na cópia diária", "Diagnóstico · 3 avisos"]) {
    await expect(panel).toContainText(text)
  }
  await expect(panel).not.toContainText("#102")
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await expect(panel.getByRole("list", { name: "Estações agora" }).getByRole("button", { name: /^Embalagem/ })).toContainText("3 aguardando outras estações")
  failed = true
  await activate(page.getByRole("button", { name: "Atualizar painel" }))
  await expect(panel).toContainText("Impressões para conferir · Indisponível")
  await expect(panel).toContainText("Comprar em breve · Indisponível")
  await activate(panel.getByRole("button", { name: "Ver diagnóstico" }))
  await expect(page.getByRole("region", { name: "Situação agora" })).toBeVisible()
  await page.goBack()
  for (const [action, heading] of [["Ver cozinha", "Cozinha"], ["Ver estoque", "Estoque"], ["Ver previsão", "Estoque"], ["Ver entregas", "Entregas"]]) {
    await activate(panel.getByRole("button", { name: action }))
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(heading)
    await page.goBack()
  }
  await expect(panel).toBeVisible()
  await panel.scrollIntoViewIfNeeded()
})

test("Tempos separates queue, preparation and total, and explains a missing estimate", async ({ page, hasTouch }, info) => {
  const good = { station: "Grill", finished: 40, usable: 36, together: 4, unstarted: 0, dropped: 0, bursts: 0.1,
    queue: 4, work: 6, total: 11, p90: 18, late: 0.12, tight: 0.2, parallel: 2 }
  const together = { ...good, station: "Fryer", finished: 40, usable: 2, together: 37, dropped: 1, bursts: 0.4, queue: 3, work: 5, total: 14 }
  const queries: string[] = []
  await page.route("**/api/manager/times?*", route => {
    const query = new URL(route.request().url()).searchParams
    queries.push(query.get("days")!)
    return route.fulfill({ json: {
      filter: { days: Number(query.get("days")), part: query.get("part"), week: query.get("week") }, first: "2026-11-25",
      orders: { count: 60, planned: 20, median: 16, p90: 25, late: 0.1, dropped: 0 },
      fulfilled: { count: 58, planned: null, median: 31, p90: 50, late: 0, dropped: 2 },
      stations: [{ ...good, before: { ...good, queue: 5, work: 8.5, total: 14 } }, { ...together, before: { ...good, station: "Fryer" } }],
      load: [good, together, { ...good, station: "Drinks", finished: 19, usable: 19, together: 0 }],
      products: [], areas: [], excluded: { canceled: 1, edited: 2 },
    } })
  })
  await page.goto("/tests/browser/shell.html?manager=1&operations=1#/gestao")
  const press = (name: string) => { const button = page.getByRole("button", { name, exact: true }); return hasTouch ? button.tap() : button.click() }
  await openSection(page, "Tempos", target => hasTouch ? target.tap() : target.click())
  const grill = page.getByRole("group", { name: "Chapa", exact: true })
  await expect(grill).toContainText("Medição confiável")
  await expect(grill.getByRole("row", { name: "Período 4 min 6 min 11 min" })).toBeVisible()
  await expect(grill.getByRole("row", { name: "28 dias antes 5 min 8,5 min 14 min" })).toBeVisible()
  await expect(grill.getByRole("row", { name: "Diferença -1 min -2,5 min -3 min" })).toBeVisible()
  await expect(grill).toContainText("20% nos últimos 5 min")
  const fryer = page.getByRole("group", { name: "Fritura", exact: true })
  await expect(fryer).toContainText("Medição não confiável")
  await expect(fryer).toContainText("Fila e preparo medidos em 2 de 40 pedidos")
  await expect(fryer.getByRole("row", { name: /^Diferença/ })).toHaveCount(0)
  const load = (name: string) => page.getByRole("listitem").filter({ hasText: name })
  await expect(load("Chapa")).toContainText("Ligado3 min por pedido na fila")
  await expect(load("Fritura")).toContainText("Iniciar preparo e Pronto tocados juntos em 37 de 40 pedidos.")
  await expect(load("Fritura")).toContainText("Faltam 18 preparos medidos.")
  await expect(load("Bebidas")).toContainText("Falta 1 preparo medido.")
  await expect(load("Pizza")).toContainText("Nenhum pedido concluído.")
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: info.outputPath("times.png"), fullPage: true })
  await press("7 dias")
  await expect(grill.getByRole("row", { name: /^7 dias antes/ })).toBeVisible()
  expect(queries.at(-1)).toBe("7")
})
