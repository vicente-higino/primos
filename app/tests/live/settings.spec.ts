import { expect, test, type Locator, type Page } from "@playwright/test"
import { signIn } from "./session"
import { openSection, openView } from "../management"

// A request still being answered here when a test ends would fail the test.
test.afterEach(({ context }) => Promise.all(context.pages().map(page => page.unrouteAll({ behavior: "ignoreErrors" }))))

const services = (page: Page) => page.getByRole("group", { name: "Integrações", exact: true })
const service = (page: Page, name: string) => services(page).getByRole("button", { name, exact: true })

test("save, replace and remove integration settings without exposing the key", async ({ page, hasTouch }, info) => {
  const headers = await signIn(page)
  const tap = (loc: Locator) => hasTouch ? loc.tap() : loc.click()
  const button = (name: string, scope: Locator = page.locator("body")) => scope.getByRole("button", { name, exact: true })
  const key = "fictional-key-for-" + info.project.name + "-test"
  await openView(page, "Gestão", tap)
  await openSection(page, "Integrações", tap)
  // Acesso às telas comes first where PRIMOS_HOME is set, as on the installed version.
  await expect(services(page).getByRole("heading")).toContainText(["Loja online", "Entregas", "Testes"])
  await expect(service(page, "Google Maps (demonstração)")).toContainText("Não configurado")
  await page.screenshot({ path: info.outputPath("list.png"), fullPage: true })
  for (const target of await services(page).getByRole("button").all()) expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(48)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await tap(service(page, "Google Maps (demonstração)"))
  const google = page.getByRole("region", { name: /Google Maps/ })
  const field = google.getByLabel("Chave da API", { exact: true })
  const limit = google.getByLabel("Limite de consultas por dia")
  await expect(google.getByText("Não configurado")).toBeVisible()
  await expect(button("Salvar", google)).toBeDisabled()
  await field.fill("curta")
  await tap(button("Salvar", google))
  await expect(google.getByText(/Confira a chave/)).toBeVisible()
  await field.fill(key)
  await limit.fill("50")
  await tap(button("Salvar", google))
  await expect(google.getByText("Configuração salva.")).toBeVisible()
  await expect(field).toHaveValue("")
  await page.screenshot({ path: info.outputPath("settings.png"), fullPage: true })
  expect(await (await page.request.get("/api/settings", { headers })).text()).not.toContain(key)
  await page.reload()
  await expect(limit).toHaveValue("50")
  await tap(button("Voltar para Integrações"))
  await expect(service(page, "Google Maps (demonstração)")).toContainText("Configurado")
  await tap(service(page, "Google Maps (demonstração)"))
  await tap(button("Remover Chave da API", google))
  const dialog = page.getByRole("dialog")
  await page.screenshot({ path: info.outputPath("remove.png") })
  await tap(button("Remover", dialog))
  await expect(google.getByText("Configuração removida.")).toBeVisible()
  await expect(google.getByText("Não configurado")).toBeVisible()
  await limit.fill("")
  await tap(button("Salvar", google))
  await expect(google.getByText("Padrão: 300")).toBeVisible()
  for (const target of await google.getByRole("button").all()) expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(48)
  // Back returns to the list, as the button does.
  await page.goBack()
  await tap(service(page, "OpenAI (simulação)"))
  const ai = page.getByRole("region", { name: /OpenAI/ })
  await expect(button("Simulada", ai)).toHaveAttribute("aria-pressed", "true")
  await tap(button("Desligada", ai))
  await ai.getByLabel("Limite mensal estimado (US$)").fill("2,50")
  await tap(button("Salvar", ai))
  await expect(ai.getByText("Configuração salva.")).toBeVisible()
  await expect(button("Desligada", ai)).toHaveAttribute("aria-pressed", "true")
  await page.screenshot({ path: info.outputPath("ai.png"), fullPage: true })
  await tap(button("Simulada", ai))
  await ai.getByLabel("Limite mensal estimado (US$)").fill("")
  await tap(button("Salvar", ai))
  await expect(ai.getByText("Padrão: 10")).toBeVisible()
  await tap(button("Voltar para Integrações"))
  await tap(service(page, "WhatsApp · teste de conexão"))
  await expect(page.getByRole("region", { name: /WhatsApp/ })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test("manager reviews simulated voice usage, disables assistance and removes only the review", async ({ page, hasTouch }, info) => {
  const headers = await signIn(page)
  const tap = (loc: Locator) => hasTouch ? loc.tap() : loc.click()
  const button = (name: string) => page.getByRole("button", { name, exact: true })
  const post = (path: string, data: object) => page.request.post("/api/" + path, { headers, data })
  const conversationId = hasTouch ? "bia" : "ana"
  const getChat = async () => (await (await page.request.get("/api/messaging", { headers })).json())
    .find((row: { id: string }) => row.id === conversationId)
  expect((await post("messaging", { action: "start" })).ok()).toBe(true)
  const initial = await getChat()
  if (initial.aiPause)
    expect((await post("messaging", { action: "resumeAi", conversationId, version: initial.version })).ok()).toBe(true)
  const body = "Dois xis tudo sem cebola"
  expect((await post("messaging", { action: "message", origin: "customer", kind: "voice", conversationId,
    body, eventId: "dashboard-" + conversationId })).ok()).toBe(true)
  const menu = await (await page.request.get("/api/menu", { headers })).json()
  const chat = await getChat()
  const command = { conversationId, version: chat.version, messageId: chat.messages[0].id,
    consent: true, menuVersion: menu.version, stockVersion: menu.stockVersion }
  expect((await post("messaging/ai", command)).ok()).toBe(true)
  expect((await post("messaging/ai", { ...command, apply: true })).ok()).toBe(true)
  await openView(page, "Gestão", tap)
  await openSection(page, "Integrações", tap)
  await tap(service(page, "OpenAI (simulação)"))
  const ai = page.getByRole("region", { name: "OpenAI (simulação)" })
  // The whole transcript: other tests leave reviews of longer messages that contain the same words.
  const transcript = ai.locator("blockquote").filter({ hasText: new RegExp("^Transcrição fictícia\\s*" + body + "$") })
  await expect(ai).toContainText("Áudio ·")
  await tap(button("Revisar conversas"))
  await tap(ai.locator("summary").first())
  await expect(transcript).toBeVisible()
  await expect(ai).toContainText("X-tudo · 0 → 2")
  await expect(ai).toContainText("Aplicada ao rascunho")
  await button("Remover revisão").scrollIntoViewIfNeeded()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: info.outputPath("ai-review.png") })
  const total = await ai.getByRole("progressbar").getAttribute("value")
  await tap(button("Remover revisão"))
  await tap(button("Confirmar remoção"))
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect(button("Fechar revisões")).toBeEnabled()
  await expect(transcript).toHaveCount(0)
  await tap(button("Atualizar consumo"))
  await expect(ai.getByRole("progressbar")).toHaveAttribute("value", total!)
  expect((await getChat()).messages[0].body).toBe(body)
  await tap(button("Desligar assistência agora"))
  await expect(button("Desligada")).toHaveAttribute("aria-pressed", "true")
  await expect(button("Desligar assistência agora")).toHaveCount(0)
  const disabled = await post("messaging/ai", command)
  expect(disabled.status()).toBe(409)
  expect(await disabled.text()).toContain("desativada")
  await tap(button("Simulada"))
  await tap(ai.getByRole("button", { name: "Salvar", exact: true }))
  await expect(ai.getByText("Configuração salva.")).toBeVisible()
})

test("monthly AI warning uses simulated minutes and the saved limit", async ({ page, hasTouch }) => {
  const headers = await signIn(page)
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click()
  const post = (path: string, data: object) => page.request.post("/api/" + path, { headers, data })
  const conversationId = hasTouch ? "bia" : "ana"
  await post("messaging", { action: "start" })
  const menu = await (await page.request.get("/api/menu", { headers })).json()
  const getChat = async () => (await (await page.request.get("/api/messaging", { headers })).json())
    .find((row: { id: string }) => row.id === conversationId)
  const initial = await getChat()
  if (initial.aiPause) await post("messaging", { action: "resumeAi", conversationId, version: initial.version })
  for (let i = 0; i < 2; i++) {
    const eventId = "minute-" + conversationId + i
    expect((await post("messaging", { action: "message", conversationId, origin: "customer", kind: "voice",
      eventId, body: "oi ".repeat(175) + "um xis tudo" })).ok()).toBe(true)
    const chat = await getChat()
    expect((await post("messaging/ai", { conversationId, version: chat.version, consent: true,
      messageId: chat.messages[0].id, menuVersion: menu.version, stockVersion: menu.stockVersion })).ok()).toBe(true)
  }
  expect((await post("settings", { values: { PRIMOS_AI_BUDGET_USD: "0,01" } })).ok()).toBe(true)
  try {
    await openView(page, "Gestão", tap)
    await openSection(page, "Integrações", tap)
    await tap(service(page, "OpenAI (simulação)"))
    await expect(page.getByText(/% do limite mensal|Limite mensal atingido/)).toBeVisible()
  } finally {
    expect((await post("settings", { values: { PRIMOS_AI_BUDGET_USD: null } })).ok()).toBe(true)
  }
})

test("set up the address other screens use", async ({ page, hasTouch }, info) => {
  await signIn(page)
  const tap = (loc: Locator) => hasTouch ? loc.tap() : loc.click()
  const network = { phase: "off", origin: null as string | null, lan: "192.168.0.10", ways: [] as object[], expiresAt: null as string | null, problem: "" }
  const tunnel = { phase: "off", origin: null, problem: "" }
  const fields: Record<string, object> = { NETWORK_DOMAIN: { state: "empty" }, NETWORK_ADAPTER: { state: "empty" }, CLOUDFLARE_TOKEN: { state: "empty" } }
  let sent: Record<string, string> = {}
  // Only the Windows package has this group. tests/network.integration.ts covers the server.
  await page.route("**/api/settings", async route => {
    if (route.request().method() === "POST") {
      sent = route.request().postDataJSON().values
      if (sent.CLOUDFLARE_TOKEN) fields.CLOUDFLARE_TOKEN = { state: "saved", updatedAt: new Date().toISOString() }
      else { fields.NETWORK_DOMAIN = { state: "saved", value: sent.NETWORK_DOMAIN, updatedAt: new Date().toISOString() }; network.phase = "working" }
    }
    return route.fulfill({ json: { local: true, fields, network, remote: false, tunnel, managerTunnel: tunnel, storeTunnel: tunnel, storeCopy: { phase: "off", problem: "", at: null } } })
  })
  // Windows is slow to list the addresses. The page must not wait for it.
  let answer = () => {}
  const asked = new Promise<void>(done => { answer = done })
  await page.route("**/api/settings/network", async route => { await asked; await route.fulfill({ json: { ways: [{ name: "Ethernet", address: "192.168.0.10" }, { name: "sing-box", address: "172.19.0.1" }] } }) })
  await page.route("**/api/settings/network/retry", route => {
    Object.assign(network, { phase: "ready", origin: "https://caixa.exemplo.com.br", expiresAt: "2027-03-20T12:00:00Z", problem: "" })
    return route.fulfill({ json: { local: true, fields, network, remote: false, tunnel, managerTunnel: tunnel, storeTunnel: tunnel, storeCopy: { phase: "off", problem: "", at: null } } })
  })
  const button = (name: string, scope: Locator = page.locator("body")) => scope.getByRole("button", { name, exact: true })
  await openView(page, "Gestão", tap)
  await openSection(page, "Integrações", tap)
  await expect(service(page, "Telas na rede (HTTPS)")).toContainText("Não configurado")
  await tap(service(page, "Telas na rede (HTTPS)"))
  const group = page.getByRole("region", { name: "Telas na rede (HTTPS)" })
  // The token is on a page of its own, and the address leads there while it is missing.
  await expect(group.getByLabel("Token da Cloudflare", { exact: true })).toHaveCount(0)
  await tap(button("Abrir Cloudflare", group))
  const cloudflare = page.getByRole("region", { name: "Cloudflare", exact: true })
  for (const permission of ["Zona → DNS → Editar", "Conta → Cloudflare Tunnel → Editar", "Zona → Workers Routes → Editar"]) await expect(cloudflare.getByText(permission)).toBeVisible()
  await expect(cloudflare.getByText("Em uso")).toHaveCount(0)
  await cloudflare.getByLabel("Token da Cloudflare", { exact: true }).fill("token-ficticio-de-teste-1234567890")
  await tap(button("Salvar", cloudflare)); await expect(cloudflare.getByText("Configuração salva.")).toBeVisible()
  expect(sent).toEqual({ CLOUDFLARE_TOKEN: "token-ficticio-de-teste-1234567890" })
  for (const target of [...await cloudflare.getByRole("button").all(), cloudflare.getByRole("link")]) expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(48)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: info.outputPath("cloudflare.png"), fullPage: true })
  await tap(button("Voltar para Integrações")); await expect(service(page, "Cloudflare")).toContainText("Configurado")
  await page.screenshot({ path: info.outputPath("services.png"), fullPage: true })
  await tap(service(page, "Telas na rede (HTTPS)")); await expect(group.getByText("Falta o token da Cloudflare.")).toHaveCount(0)
  await group.getByLabel("Endereço das telas").fill("https://caixa.exemplo.com.br")
  await tap(button("Salvar", group))
  await expect(group.getByText(/sem https/)).toBeVisible()
  const addresses = group.getByRole("group", { name: "Endereço deste computador na rede" })
  await expect(addresses.getByRole("button", { name: /Automático/ })).toHaveAttribute("aria-pressed", "true")
  await expect(addresses.getByRole("button", { name: /Automático/ })).toContainText("Procurando…")
  network.ways = [{ name: "Ethernet", address: "192.168.0.10" }, { name: "sing-box", address: "172.19.0.1" }]
  answer()
  await expect(addresses.getByRole("button", { name: /Automático/ })).toContainText("192.168.0.10")
  await expect(addresses.getByRole("button", { name: /sing-box/ })).toContainText("172.19.0.1")
  // The panel dims small text. On the dark selected button it must follow the button's own colour.
  const selected = addresses.getByRole("button", { name: /Automático/ })
  expect(await selected.locator("small").evaluate(small => getComputedStyle(small).color === getComputedStyle(small.parentElement!).color)).toBe(true)
  for (const option of await addresses.getByRole("button").all()) expect((await option.boundingBox())!.height).toBeGreaterThanOrEqual(48)
  await tap(addresses.getByRole("button", { name: /Ethernet/ }))
  await page.screenshot({ path: info.outputPath("network-address.png"), fullPage: true })
  await group.getByLabel("Endereço das telas").fill("caixa.exemplo.com.br")
  await tap(button("Salvar", group))
  await expect(group.getByText(/Preparando o endereço/)).toBeVisible()
  expect(sent).toEqual({ NETWORK_DOMAIN: "caixa.exemplo.com.br", NETWORK_ADAPTER: "Ethernet" })
  await tap(button("Voltar para Integrações")); await tap(service(page, "Cloudflare")); await expect(cloudflare.getByRole("region", { name: "Todos os endereços" }).getByText("Em uso")).toBeVisible(); await expect(cloudflare.getByText("Não usado")).toHaveCount(2)
  await tap(button("Voltar para Integrações")); await tap(service(page, "Telas na rede (HTTPS)"))
  Object.assign(network, { phase: "failed", problem: "O token não dá acesso a este domínio." })
  await expect(group.getByRole("alert")).toContainText("não dá acesso")
  await page.screenshot({ path: info.outputPath("network-failed.png"), fullPage: true })
  expect((await button("Tentar de novo", group).boundingBox())!.height).toBeGreaterThanOrEqual(48)
  await tap(button("Tentar de novo", group))
  await expect(group.getByText("https://caixa.exemplo.com.br")).toBeVisible()
  await group.scrollIntoViewIfNeeded()
  await page.screenshot({ path: info.outputPath("network-ready.png"), fullPage: true })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test("the store's internet address says where it stands", async ({ page, hasTouch }, info) => {
  await signIn(page)
  const tap = (loc: Locator) => hasTouch ? loc.tap() : loc.click()
  let storeCopy = { phase: "off", problem: "", at: null as string | null }
  const storeTunnel = { phase: "working", origin: null as string | null, problem: "" }
  await page.route("**/api/settings", async route => { if (route.request().method() !== "GET") return route.continue(); const reply = await route.fetch(); await route.fulfill({ response: reply, json: { ...await reply.json(), storeTunnel, storeCopy } }) })
  await openView(page, "Gestão", tap); await openSection(page, "Integrações", tap)
  await expect(service(page, "Endereço da loja online")).toContainText("Conectando…")
  await tap(service(page, "Endereço da loja online"))
  const group = page.getByRole("region", { name: "Endereço da loja online" })
  await expect(group.getByText("Conectando à Cloudflare…")).toBeVisible()
  Object.assign(storeTunnel, { phase: "ready", origin: "https://pedidos.exemplo.com.br" })
  await expect(group.getByText("https://pedidos.exemplo.com.br")).toBeVisible(); await expect(group.getByText(/entregador/)).toHaveCount(0)
  await group.scrollIntoViewIfNeeded(); await page.screenshot({ path: info.outputPath("store-ready.png") })
  // The copy of the menu for when this computer is off.
  await tap(group.getByRole("button", { name: "Mostrar o cardápio" })); await expect(group.getByText(/Pedidos só com este computador ligado/)).toBeVisible()
  storeCopy = { phase: "ready", problem: "", at: new Date().toISOString() }; await page.reload(); await expect(group.getByText("Cópia do cardápio conferida em")).toBeVisible()
  await group.scrollIntoViewIfNeeded(); await page.screenshot({ path: info.outputPath("store-copy.png"), fullPage: true })
  Object.assign(storeTunnel, { phase: "failed", origin: null, problem: "O token também precisa da permissão Conta → Cloudflare Tunnel → Editar." })
  await page.reload(); await expect(group.getByRole("alert")).toContainText("Cloudflare Tunnel → Editar")
  expect((await group.getByRole("button", { name: "Tentar de novo" }).boundingBox())!.height).toBeGreaterThanOrEqual(48)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test("managers' address: what it needs, a warning from outside and a visit that ended", async ({ page, hasTouch }, info) => {
  await signIn(page)
  const tap = (loc: Locator) => hasTouch ? loc.tap() : loc.click()
  const off = { phase: "off", origin: null, problem: "" }, saved = (value?: string) => ({ state: "saved", value, updatedAt: new Date().toISOString() })
  const fields: Record<string, object> = { MANAGER_DOMAIN: saved("gestao.exemplo.com.br"), MANAGER_TEAM: saved("exemplo.cloudflareaccess.com"), MANAGER_AUDIENCE: { state: "empty" } }
  let managerTunnel: object = { phase: "failed", origin: null, problem: "Informe a equipe e o código AUD do Cloudflare Access. Sem eles o endereço fica fechado." }
  let sent: Record<string, string> = {}
  await page.route("**/api/settings", async route => {
    if (route.request().method() === "POST") {
      sent = route.request().postDataJSON().values
      fields.MANAGER_AUDIENCE = saved(sent.MANAGER_AUDIENCE)
      managerTunnel = { phase: "ready", origin: "https://gestao.exemplo.com.br", problem: "" }
    }
    return route.fulfill({ json: { local: true, remote: true, fields, network: { ...off, lan: null, ways: [], expiresAt: null }, tunnel: off, managerTunnel, storeTunnel: off, storeCopy: { phase: "off", problem: "", at: null } } })
  })
  await openView(page, "Gestão", tap); await openSection(page, "Integrações", tap)
  await expect(service(page, "Gerência fora do restaurante")).toContainText("Com problema")
  await tap(service(page, "Gerência fora do restaurante"))
  const group = page.getByRole("region", { name: "Gerência fora do restaurante" })
  await expect(group.getByText(/fecha o seu acesso/)).toBeVisible()
  await expect(group.getByText(/Sem eles o endereço fica fechado/)).toBeVisible()
  await group.getByLabel("Código AUD do aplicativo").fill("curto")
  await tap(group.getByRole("button", { name: "Salvar" }))
  await expect(group.getByText(/64 letras e números/)).toBeVisible()
  await group.getByLabel("Código AUD do aplicativo").fill("ab".repeat(32))
  await tap(group.getByRole("button", { name: "Salvar" }))
  await expect(group.getByText("https://gestao.exemplo.com.br")).toBeVisible()
  expect(sent).toEqual({ MANAGER_AUDIENCE: "ab".repeat(32) })
  await group.scrollIntoViewIfNeeded(); await page.screenshot({ path: info.outputPath("managers-ready.png"), fullPage: true })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  // Cloudflare answers every request with its sign-in page, which a request cannot follow.
  await page.addInitScript(() => sessionStorage.setItem("reopened", "1"))
  await page.route("**/api/**", route => route.abort())
  await page.evaluate(() => {
    const real = window.fetch
    window.fetch = (input, init) => init?.redirect === "manual" ? Promise.resolve({ type: "opaqueredirect", status: 0 } as Response) : real(input, init)
    window.dispatchEvent(new Event("offline"))
  })
  await openView(page, "Pedidos", tap)
  await expect(page.getByText(/Confirme seu e-mail de novo/)).toBeVisible({ timeout: 20_000 })
  await page.screenshot({ path: info.outputPath("managers-visit-ended.png") })
  await tap(page.getByRole("button", { name: "Tentar novamente" }))
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem("reopened")).catch(() => null)).toBe("1")
})

test("save and clear the restaurant location for couriers", async ({ page, hasTouch }, info) => {
  await signIn(page)
  const tap = (loc: Locator) => hasTouch ? loc.tap() : loc.click()
  await openView(page, "Gestão", tap)
  await openSection(page, "Integrações", tap)
  await tap(service(page, "Localização do restaurante"))
  const area = page.getByRole("region", { name: "Localização do restaurante" })
  const field = area.getByLabel("Latitude e longitude do restaurante", { exact: true })
  const save = area.getByRole("button", { name: "Salvar", exact: true })
  await field.fill("91, 0")
  await tap(save)
  await expect(area.getByText(/Confira a latitude/)).toBeVisible()
  // As copied from Google Maps.
  await field.fill("-22.810123456789012, -43.32112345678901")
  await tap(save)
  await expect(area.getByText("Configuração salva.")).toBeVisible()
  await field.fill("-22.81, -43.321")
  await tap(save)
  await expect(area.getByText("Configuração salva.")).toBeVisible()
  await page.reload()
  await expect(field).toHaveValue("-22.81, -43.321")
  await expect(area.getByRole("button", { name: "Ver ponto" })).toBeVisible()
  await page.screenshot({ path: info.outputPath("restaurant.png"), fullPage: true })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await field.fill("")
  await tap(save)
  await expect(area.getByText("Configuração salva.")).toBeVisible()
  await expect(field).toHaveValue("")
})

test("mark the restaurant by tapping the local map", async ({ page, hasTouch }, info) => {
  await signIn(page)
  const tap = (loc: Locator) => hasTouch ? loc.tap() : loc.click()
  await openView(page, "Gestão", tap)
  await openSection(page, "Integrações", tap)
  const tile = page.waitForResponse(response => response.url().includes("/api/map/tiles/") && response.ok() && response.status() === 200)
  await tap(service(page, "Localização do restaurante"))
  const area = page.getByRole("region", { name: "Localização do restaurante" })
  const field = area.getByLabel("Latitude e longitude do restaurante", { exact: true })
  const map = area.getByRole("img", { name: "Mapa local com áreas de entrega" })
  await tile
  await tap(map)
  await expect(field).toHaveValue(/^-22\.\d+, -43\.\d+$/)
  const point = await field.inputValue()
  await tap(area.getByRole("button", { name: "Salvar", exact: true }))
  await expect(area.getByText("Configuração salva.")).toBeVisible()
  await page.screenshot({ path: info.outputPath("restaurant-map.png"), fullPage: true })
  await page.reload()
  await expect(field).toHaveValue(point)
  await expect(area.getByText("Carregando mapa…")).toHaveCount(0)
  await tap(area.getByText("Usar coordenadas", { exact: true }))
  // The map slides, and its center is known when it stops.
  const center = area.getByText(/^Centro -22/), before = await center.innerText()
  await tap(area.getByRole("button", { name: "Leste" }))
  await expect(center).not.toHaveText(before)
  await tap(area.getByRole("button", { name: "Marcar centro do mapa" }))
  await expect(field).not.toHaveValue(point)
  await tap(area.getByRole("button", { name: "Salvar", exact: true }))
  await expect(area.getByText("Configuração salva.")).toBeVisible()
  await field.fill("")
  await tap(area.getByRole("button", { name: "Salvar", exact: true }))
  await expect(area.getByText("Configuração salva.")).toBeVisible()
})
