import { expect, test } from "@playwright/test"
import { ports } from "./ports"
import { addBurger, boss, press, session } from "./session"

const real = /R\$ \d/
// A request still being answered here when a test ends would fail the test.
test.afterEach(({ context }) => Promise.all(context.pages().map(page => page.unrouteAll({ behavior: "ignoreErrors" }))))

test("orders for pickup as a guest and follows it to the end", async ({ page }) => {
  const tap = press(page), errors: string[] = []
  page.on("pageerror", e => errors.push(e.message))
  await page.goto("/")
  await expect(page.getByRole("heading", { level: 1, name: "Primos Teste" })).toBeVisible()
  await tap(page.getByRole("radio", { name: /Retirada/ }))
  await page.getByRole("searchbox", { name: "Buscar no cardápio" }).fill("sanduba")
  await tap(page.getByRole("link", { name: new RegExp("^" + session.burger.name) }).first())
  // A removed ingredient stays through a step back and forth.
  const first = page.getByRole("checkbox", { name: /^Sem / }).first(), name = await first.getAttribute("aria-label")
  await tap(first); await expect(first).toBeChecked()
  await page.goBack(); await expect(page.getByRole("searchbox", { name: "Buscar no cardápio" })).toBeVisible(); await page.goForward()
  await expect(page.getByRole("checkbox", { name: name! })).toBeChecked()
  await page.getByLabel("Observação para este item").fill("Bem passado")
  await tap(page.getByRole("button", { name: "Mais " + session.burger.name }))
  await tap(page.getByRole("button", { name: /Adicionar ao carrinho/ }))
  await tap(page.getByRole("button", { name: /Ver carrinho/ }))
  await expect(page.getByText(name!)).toBeVisible()
  // The cart outlives a reload; a removal can be undone.
  await page.reload()
  await tap(page.getByRole("button", { name: "Retirar", exact: true })); await expect(page.getByRole("heading", { name: "Seu carrinho está vazio" })).toBeVisible()
  const way = (await page.getByRole("button", { name: "Ver o cardápio" }).boundingBox())!; expect(Math.abs(way.x + way.width / 2 - page.viewportSize()!.width / 2), "in the middle").toBeLessThan(10); await page.screenshot({ path: test.info().outputPath("empty.png") }); await tap(page.getByRole("button", { name: "Desfazer" }))
  await tap(page.getByRole("button", { name: /Continuar · R\$/ }))
  // Nothing is sent while something is missing, and the first gap gets the focus.
  await tap(page.getByRole("button", { name: "Enviar pedido" }))
  await expect(page.getByLabel("Nome", { exact: true })).toBeFocused()
  await page.getByLabel("Nome", { exact: true }).fill("Cliente Fictício"); await page.getByLabel("Telefone com DDD").fill("2199990" + (page.viewportSize()!.width < 600 ? "1111" : "2222"))
  await tap(page.getByRole("radio", { name: "Dinheiro" })); await tap(page.getByRole("radio", { name: "Preciso de troco", exact: true })); await page.getByLabel("Troco para quanto?").fill("1"); await page.screenshot({ path: test.info().outputPath("cash.png"), fullPage: true })
  await tap(page.getByRole("button", { name: "Enviar pedido" })); await expect(page.getByText("Informe um valor maior que o total.")).toBeVisible()
  await page.getByLabel("Troco para quanto?").fill("200")
  const send = page.getByRole("button", { name: "Enviar pedido" }); await expect(send).toBeEnabled()
  await send.dblclick()
  await expect(page.getByRole("heading", { name: "Aguardando o restaurante" })).toBeVisible()
  const code = (await page.getByRole("heading", { level: 1 }).textContent())!.replace("Pedido ", ""), staff = await boss(page)
  const { rows } = await staff.get("online"), mine = rows.filter((r: { code: string }) => r.code === code)
  expect(rows.filter((r: { details: { phone: string } }) => r.details.phone === mine[0].details.phone)).toHaveLength(1)
  await staff.post("online/accept", { id: mine[0].id })
  await expect(page.getByRole("heading", { name: "Pedido confirmado" })).toBeVisible()
  await page.reload(); await expect(page.getByText(/^Número/)).toBeVisible()
  // The secret stays out of what is sent as an address.
  expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe("/pedido")
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).not.toMatch(/Fictício|99990/)
  expect(errors).toEqual([])
})

// The store's service worker would answer before the stand-ins below.
test.describe(() => { test.use({ serviceWorkers: "block" })
test("asks for help on WhatsApp about this order, with the usual problems at each point", async ({ page }) => {
  const tap = press(page), token = "t".repeat(43), step = (key: string, done: boolean) => ({ key, label: key, at: null, done }), line = { productId: session.burger.id, quantity: 2, name: "X-Teste & Cia", changes: {}, notes: "Recado particular", cents: 4000, about: ["Sem cebola"] }
  const base = { code: "ACDE-FHJK", kind: "delivery", state: "accepted", steps: [step("sent", true), step("ready", false), step("dispatched", false), step("done", false)], title: "Em preparo", detail: "", number: "77", createdAt: "2026-12-24T22:32:00.000Z", updatedAt: "2026-12-24T22:40:00.000Z", deadline: null, expectedAt: null, slot: null, lines: [line], itemsCents: 4000, discountCents: 0, cashbackCents: 0, feeCents: 500, feeDiscountCents: 0, totalCents: 4500, offers: [], payment: "Pix na entrega", paid: false, pix: null, address: "Rua Particular, 10", table: "", canCancel: false, cancelAsked: false, canRate: false, canRepeat: false }
  let track: object = base, whatsapp = "21999990000"
  await page.route("**/api/store/menu*", async route => { const reply = await route.fetch(); return route.fulfill({ response: reply, json: { ...await reply.json(), whatsapp } }) })
  await page.route("**/api/store/track/live", route => route.fulfill({ status: 503, body: "" })); await page.route("**/api/store/track", route => route.fulfill({ json: track }))
  const ask = page.getByRole("button", { name: "Falar no WhatsApp" }), topics = page.locator(".topics").getByRole("link")
  await page.goto("/pedido#" + token); await expect(topics).toHaveCount(0); await tap(ask); await expect(ask).toHaveAttribute("aria-expanded", "true")
  await expect(topics).toHaveText(["Está demorando", "Mudar o pedido", "Mudar o endereço", "Cobrança errada", "Outro assunto"])
  for (const box of await topics.all()) expect((await box.boundingBox())!.height).toBeGreaterThanOrEqual(48)
  const message = async (name: string) => { const url = new URL((await topics.filter({ hasText: name }).getAttribute("href"))!); expect(url.origin + url.pathname).toBe("https://wa.me/5521999990000"); return url.searchParams.get("text")! }
  expect(await message("Está demorando")).toBe("Olá! Meu pedido está demorando.\n\n*Pedido ACDE-FHJK* · número 77\nFeito em 24/12 às 19:32\nEntrega · Em preparo\n\n2× X-Teste & Cia (Sem cebola)\n\nTotal: R$ 45,00 · Pix na entrega")
  await page.screenshot({ path: test.info().outputPath("help.png"), fullPage: true })
  // Delivered: other problems, a gap to complete, and nothing private in the address of the link.
  track = { ...base, title: "Pedido entregue", steps: base.steps.map(s => ({ ...s, done: true })), lines: Array.from({ length: 17 }, () => line) }
  await page.reload(); await tap(ask); await expect(topics).toHaveText(["Faltou um item", "Veio item errado", "Veio frio", "Problema na qualidade", "Não recebi o pedido", "Cobrança errada", "Outro assunto"])
  const missing = await message("Faltou um item"); expect(missing).toMatch(/e mais 2 itens[\s\S]*\n\nO que faltou: $/); expect(missing).not.toMatch(/Particular|particular|tttt/)
  await page.screenshot({ path: test.info().outputPath("done.png"), fullPage: true })
  track = { ...base, state: "canceled", title: "Pedido cancelado" }; await page.reload(); await tap(ask); await expect(topics).toHaveText(["Já paguei", "Saber o motivo", "Outro assunto"])
  // Without a WhatsApp number only the phone stays.
  whatsapp = ""; await page.reload(); await expect(page.getByRole("link", { name: /^Ligar/ })).toBeVisible(); await expect(ask).toHaveCount(0)
})
})

test("a lost answer never becomes a second order", async ({ page, context }) => {
  const tap = press(page), phone = "2198880" + (page.viewportSize()!.width < 600 ? "1111" : "2222")
  await addBurger(page); await page.goto("/finalizar")
  await tap(page.getByRole("radio", { name: /Retirada/ })); await page.getByLabel("Nome", { exact: true }).fill("Sem Resposta"); await page.getByLabel("Telefone com DDD").fill(phone); await tap(page.getByRole("radio", { name: "Pix" }))
  let sent = 0
  // The restaurant receives it, but the answer is lost on the way back.
  await page.route("**/api/store/orders", async route => { sent++; await route.fetch(); await route.abort() })
  await tap(page.getByRole("button", { name: "Enviar pedido" }))
  await expect(page.getByRole("heading", { name: "Não sabemos se o pedido chegou" })).toBeVisible()
  // Closed and opened again: it still asks before anything else, and sends nothing by itself.
  await page.reload(); await expect(page.getByRole("heading", { name: "Não sabemos se o pedido chegou" })).toBeVisible()
  expect(sent).toBe(1)
  await tap(page.getByRole("button", { name: "Verificar agora" }))
  await expect(page.getByRole("heading", { name: "Aguardando o restaurante" })).toBeVisible()
  const { rows } = await (await boss(page)).get("online")
  expect(rows.filter((r: { details: { phone: string } }) => r.details.phone === phone)).toHaveLength(1)
  await context.clearCookies()
})

test("a half and half pizza explains its price", async ({ page }) => {
  const tap = press(page), flavours = session.pizza.groups.find(g => g.halves)!.options
  await page.goto("/p/" + session.pizza.id)
  await tap(page.getByRole("button", { name: /Adicionar ao carrinho/ }))
  await expect(page.getByText("Escolha para continuar").first()).toBeVisible()
  await tap(page.getByRole("radio", { name: "Meio a meio" }))
  await tap(page.getByRole("radiogroup", { name: "Sabor da 1ª metade" }).getByRole("radio", { name: new RegExp("^" + flavours[0].label) }).first())
  const second = page.getByRole("radiogroup", { name: "Sabor da 2ª metade" })
  await expect(second.getByRole("radio", { name: /Na outra metade/ })).toBeDisabled()
  await tap(second.getByRole("radio", { name: new RegExp("^" + flavours[2].label) }).first())
  const total = (flavours[0].price + flavours[2].price).toFixed(2).replace(".", ",")
  await expect(page.getByText(`= R$ ${total}`)).toBeVisible()
  for (const mark of await page.locator("[data-missing]").all()) void mark
  await expect(page.getByRole("button", { name: /Adicionar ao carrinho/ })).toContainText(real)
})

test("options replace or add on tap, and add-ons only add, as in Novo pedido", async ({ page }) => {
  const tap = press(page), item = session.meats, group = item.groups.find(g => g.extraPrice !== undefined)!, max = group.max!, [first, second] = group.options
  await page.goto("/p/" + item.id); const box = page.getByRole("group", { name: group.label }), units = (label: string) => box.getByRole("group", { name: "Quantidade de " + label, exact: true }).getByRole("status")
  const take = (label: string) => box.getByRole("button", { name: new RegExp("^(Trocar para|Mais 1 ·) " + label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$") }), total = page.getByRole("button", { name: /Adicionar ao carrinho/ })
  await expect(units(first.label)).toHaveText("1")
  await tap(take(second.label)); await expect(units(second.label)).toHaveText("1"); await expect(units(first.label)).toHaveText("0")
  const one = await total.textContent()
  for (let n = 2; n <= max; n++) { await tap(take(second.label)); await expect(units(second.label)).toHaveText(String(n)) }
  await expect(take(second.label)).toBeDisabled(); expect(await total.textContent()).not.toBe(one)
  // The whole quantity moves, and the steppers still mix them.
  await tap(take(first.label)); await expect(units(first.label)).toHaveText(String(max)); await expect(units(second.label)).toHaveText("0")
  await tap(box.getByRole("button", { name: "Menos " + first.label, exact: true })); await tap(box.getByRole("button", { name: "Mais " + second.label, exact: true })); await expect(units(second.label)).toHaveText("1"); await expect(units(first.label)).toHaveText(String(max - 1))
  await page.screenshot({ path: test.info().outputPath("taps.png"), fullPage: true })
  await tap(page.getByText("Adicionais")); const [a, b] = item.extras, extra = (label: string) => page.getByRole("group", { name: "Quantidade de " + label, exact: true }).getByRole("status"), more = (label: string) => page.getByRole("button", { name: "Mais 1 · " + label, exact: true })
  await tap(more(a.label)); await tap(more(a.label)); await tap(more(b.label)); await expect(extra(a.label)).toHaveText("2"); await expect(extra(b.label)).toHaveText("1")
  for (let n = 3; n < item.limit; n++) await tap(more(b.label))
  await expect(more(a.label)).toBeDisabled(); await expect(extra(a.label)).toHaveText("2")
})

test("a combo keeps each part apart", async ({ page }) => {
  const tap = press(page)
  await page.goto("/p/" + session.combo.id)
  await tap(page.getByRole("checkbox", { name: /^Sem / }).first())
  await tap(page.getByRole("button", { name: /Adicionar ao carrinho/ })); await page.goto("/carrinho")
  await expect(page.getByText(/ · Sem /)).toBeVisible()
  await tap(page.getByRole("link", { name: "Editar" })); await expect(page.getByRole("checkbox", { name: /^Sem / }).first()).toBeChecked()
  await tap(page.getByRole("button", { name: /^Salvar/ })); await expect(page.getByRole("heading", { level: 1, name: "Carrinho" })).toBeVisible()
  await tap(page.getByText("Cupom de desconto")); await page.getByLabel("Código").fill("teste10"); await tap(page.getByRole("button", { name: "Aplicar" }))
  await expect(page.getByText("aplicado")).toBeVisible(); await expect(page.getByText("Dez por cento (TESTE10)")).toBeVisible()
})

test("delivers only where the restaurant goes", async ({ page }) => {
  const tap = press(page)
  await addBurger(page); await page.goto("/finalizar"); await tap(page.getByRole("radio", { name: /Entrega/ }).first())
  await page.getByLabel("Rua").fill("Rua Fictícia sem cadastro"); await page.getByLabel("Número").fill("10"); await page.getByLabel("Bairro").fill("Centro")
  await page.getByLabel("Nome", { exact: true }).fill("Entrega Fictícia"); await page.getByLabel("Telefone com DDD").fill("21977770" + (page.viewportSize()!.width < 600 ? "111" : "222")); await tap(page.getByRole("radio", { name: "Pix" }))
  await tap(page.getByRole("button", { name: "Enviar pedido" }))
  await expect(page.getByText("Marque no mapa onde fica a entrega.").first()).toBeVisible()
  const map = page.getByRole("application", { name: /Mapa/ }); await expect(map.locator("canvas")).toBeVisible()
  await expect(page.getByRole("button", { name: "Marcar o centro" })).toBeVisible()
  await page.route("**/api/store/streets", route => route.continue({ postData: JSON.stringify({ action: "point", point: { lat: -22.805, lng: -43.315 } }) }))
  await tap(page.getByRole("button", { name: "Marcar o centro" }))
  await expect(page.getByText(/Entregamos aí · Perto · taxa R\$ 5,00/)).toBeVisible()
})

test("the map opens near the restaurant and follows the chosen street", async ({ page }) => {
  const tap = press(page), seen: { lat: number; lng: number }[] = []
  // The map files are not in Git, so the test brings its own coverage and only watches which squares are asked for.
  await page.route("**/api/map/info", route => route.fulfill({ json: { bounds: [-44.1, -23.2, -42.45, -22.15], revision: 1 } }))
  await page.route("**/api/map/tiles/**", route => {
    const [z, x, y] = new URL(route.request().url()).pathname.split("/").slice(-3).map(Number), n = 2 ** z
    seen.push({ lng: (x + .5) / n * 360 - 180, lat: Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + .5) / n))) * 180 / Math.PI }); return route.fulfill({ status: 204 })
  })
  await page.route("**/api/store/streets", route => route.fulfill({ json: { available: true, rows: [{ street: "Rua Longe", district: "Bairro Teste", city: "Cidade Teste", number: "", point: { lat: -22.6, lng: -43.6 }, exact: false }] } }))
  const near = (lat: number, lng: number) => seen.length > 0 && seen.every(s => Math.hypot(s.lat - lat, s.lng - lng) < .08)
  await addBurger(page); await page.goto("/finalizar"); await tap(page.getByRole("radio", { name: /Entrega/ }).first())
  await tap(page.getByRole("button", { name: "Marcar no mapa" })); await expect(page.getByRole("application", { name: /Mapa/ }).locator("canvas")).toBeVisible()
  await expect.poll(() => near(-22.81, -43.323)).toBe(true)
  for (const name of ["Ampliar", "Reduzir"]) expect((await page.getByRole("button", { name, exact: true }).boundingBox())!.height).toBeGreaterThanOrEqual(48)
  seen.length = 0
  await page.getByLabel("Rua").fill("Rua Longe"); await tap(page.getByRole("button", { name: /Rua Longe/ }))
  await expect.poll(() => near(-22.6, -43.6)).toBe(true)
})

test("a tap on the map fills the address, but never replaces a house the customer typed", async ({ page }) => {
  const tap = press(page), street = page.getByLabel("Rua"), number = page.getByLabel("Número"), canvas = page.getByRole("application", { name: /Mapa/ }).locator("canvas"), cover = { name: "Perto", feeCents: 500, minimumCents: 0 }
  let near = { street: "Rua do Toque", district: "Bairro Teste", city: "Cidade Teste", number: "45" }
  await page.route("**/api/map/**", route => route.fulfill({ json: null }))
  await page.route("**/api/store/streets", route => { const { action, point } = route.request().postDataJSON(); return route.fulfill({ json: action === "point" ? { rows: [{ ...near, point, exact: false }], cover } : { available: true, rows: [] } }) })
  await addBurger(page); await page.goto("/finalizar"); await tap(page.getByRole("radio", { name: /Entrega/ }).first()); await tap(page.getByRole("button", { name: "Marcar no mapa" })); await expect(page.getByRole("button", { name: "Marcar o centro" })).toBeVisible()
  await tap(canvas); await expect(street).toHaveValue("Rua do Toque"); await expect(number).toHaveValue("45"); await expect(page.getByLabel("Bairro")).toHaveValue("Bairro Teste"); await expect(page.getByLabel("Cidade")).toHaveValue("Cidade Teste")
  // Another street without a known number: the old number goes, and the one typed next keeps the marked place.
  near = { ...near, street: "Rua Vizinha", number: "" }; await tap(page.getByRole("button", { name: "Mover para Norte" })); await expect(street).toHaveValue("Rua Vizinha"); await expect(number).toHaveValue("")
  await number.fill("12"); await number.blur(); await expect(page.getByText(/Entregamos aí · Perto/)).toBeVisible(); await expect(page.getByRole("button", { name: "Mover para Norte" })).toBeVisible()
  near = { ...near, street: "Rua Errada", number: "99" }; const answer = page.waitForResponse("**/api/store/streets"); await tap(page.getByRole("button", { name: "Mover para Sul" })); await answer
  await expect(street).toHaveValue("Rua Vizinha"); await expect(number).toHaveValue("12")
})

test("shows what is missing for free delivery", async ({ page }) => {
  const tap = press(page), footer = page.locator("footer").getByRole("button")
  await addBurger(page); await page.goto("/carrinho"); await tap(page.getByRole("radio", { name: /Entrega/ }))
  await expect(page.getByText(/^Faltam R\$ [\d,]+ para a entrega grátis\.$/)).toBeVisible(); await expect(page.getByRole("progressbar", { name: "Entrega grátis" })).toBeVisible(); await expect(footer).toContainText("+ entrega")
  await page.screenshot({ path: test.info().outputPath("missing.png"), fullPage: true })
  await tap(page.getByRole("button", { name: "Mais " + session.burger.name }))
  await expect(page.getByText("Entrega grátis neste pedido.")).toBeVisible(); await expect(footer).not.toContainText("+ entrega"); await expect(page.getByText("Pelo endereço")).toHaveCount(0)
  await tap(page.getByRole("radio", { name: /Retirada/ })); await expect(page.getByText(/entrega grátis/i)).toHaveCount(0)
})

test("the menu never pulls the page back while scrolling", async ({ page }) => {
  await page.goto("/"); const tabs = page.getByRole("navigation", { name: "Cardápio" }), current = tabs.locator('[aria-current="true"]'); await expect(current).toBeVisible()
  await page.mouse.move(180, 500)
  const at = () => page.evaluate(() => ({ y: Math.round(scrollY), left: document.documentElement.scrollHeight - innerHeight - scrollY })), names = new Set<string>()
  let before = await at()
  for (let i = 0; i < 80 && before.left > 1; i++) {
    await page.mouse.wheel(0, 120); await page.waitForTimeout(60); const now = await at()
    expect(now.y, "after " + before.y).toBeGreaterThanOrEqual(before.y - 2); before = now; names.add((await current.textContent())!)
  }
  expect(before.left, "reaches the end").toBeLessThanOrEqual(1); expect(names.size).toBeGreaterThan(2)
  // The marked category stays in sight in the bar.
  const box = (await current.boundingBox())!; expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width + 1)
  // Tapping one still leads to it.
  const first = tabs.locator(".tabs button").first(), name = (await first.textContent())!; await press(page)(first)
  await expect(page.getByRole("heading", { level: 2, name, exact: true })).toBeInViewport(); await expect(first).toHaveAttribute("aria-current", "true")
})

test("without signal the menu stays, and nothing can be sent", async ({ page, context }) => {
  await addBurger(page); await page.goto("/"); await page.evaluate(() => navigator.serviceWorker.ready); await page.reload(); await page.waitForTimeout(500)
  await context.setOffline(true); await page.reload()
  await expect(page.getByText(/^Sem conexão com o restaurante\.$/)).toBeVisible()
  await expect(page.getByRole("link", { name: new RegExp("^" + session.burger.name) }).first()).toBeVisible()
  await page.goto("/carrinho"); await expect(page.getByText(session.burger.name).first()).toBeVisible()
  await expect(page.locator("footer").getByRole("button")).toBeDisabled()
  await context.setOffline(false)
})

test("creates an account with a passkey, links it at the counter and repeats an order", async ({ page, context }) => {
  const tap = press(page), devtools = await context.newCDPSession(page)
  await devtools.send("WebAuthn.enable"); await devtools.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } })
  await page.goto("/conta"); await tap(page.getByRole("button", { name: "Criar conta" })); await page.getByLabel("Nome", { exact: true }).fill("Bia Fictícia"); await tap(page.getByRole("button", { name: "Criar chave de acesso" }))
  await expect(page.getByRole("heading", { name: "Olá, Bia" })).toBeVisible()
  expect((await context.cookies()).find(c => c.name === "primos_loja")).toMatchObject({ httpOnly: true, sameSite: "Lax" })
  await page.getByLabel("Código recebido no balcão").fill("ACDE-FHJK"); await tap(page.getByRole("button", { name: "Vincular" })); await expect(page.getByText(/Código inválido/)).toBeVisible()
  const { code } = await (await boss(page)).post("online/customers/code", { customerId: session.customerId })
  await page.getByLabel("Código recebido no balcão").fill(code); await tap(page.getByRole("button", { name: "Vincular" })); await expect(page.getByText("Quero receber ofertas e novidades")).toBeVisible()
  await expect(page.getByLabel("Quero receber ofertas e novidades")).not.toBeChecked()
  await tap(page.getByRole("button", { name: "Sair" })); await tap(page.getByRole("button", { name: "Entrar", exact: true })); await expect(page.getByRole("heading", { name: "Olá, Bia" })).toBeVisible()
  await addBurger(page); await page.goto("/finalizar"); await tap(page.getByRole("radio", { name: /Retirada/ })); await page.getByLabel("Nome", { exact: true }).fill("Bia"); await page.getByLabel("Telefone com DDD").fill("21966660000"); await tap(page.getByRole("radio", { name: "Pix" })); await tap(page.getByRole("button", { name: "Enviar pedido" }))
  await expect(page.getByRole("heading", { name: "Aguardando o restaurante" })).toBeVisible(); await tap(page.getByRole("button", { name: "Cancelar pedido" })); await tap(page.getByRole("button", { name: "Cancelar pedido" })); await expect(page.getByRole("heading", { name: "Pedido cancelado" })).toBeVisible()
  await page.goto("/conta"); await tap(page.getByRole("button", { name: "Pedir de novo" }).first()); await expect(page.getByRole("heading", { level: 1, name: "Carrinho" })).toBeVisible(); await expect(page.getByText(session.burger.name).first()).toBeVisible()
  await page.goto("/conta"); await tap(page.getByRole("button", { name: "Apagar minha conta" })); await tap(page.getByRole("button", { name: "Apagar conta", exact: true })); await expect(page.getByRole("button", { name: "Entrar", exact: true })).toBeVisible()
})

test("says in Portuguese why a passkey failed", async ({ page }) => {
  const tap = press(page), alert = page.getByRole("alert"), enter = page.getByRole("button", { name: "Entrar", exact: true })
  // A real refusal: browsers accept no passkey for an address made of numbers.
  await page.goto(`http://127.0.0.1:${ports.store}/conta`); await tap(enter)
  await expect(alert).toHaveText("As chaves de acesso não funcionam neste endereço. Abra a loja pelo endereço oficial.")
  await page.goto("/conta")
  for (const [name, text] of [["NotAllowedError", "Cancelado. Nada foi alterado."], ["UnknownError", "Não foi possível agora. Tente de novo."]]) {
    await page.evaluate(name => { navigator.credentials.get = () => Promise.reject(new DOMException("The operation failed in English", name)) }, name)
    await tap(enter); await expect(alert).toHaveText(text)
  }
})

test("a table orders only with the code from staff", async ({ page }) => {
  const tap = press(page)
  await page.goto("/mesa/" + session.table.code); await page.getByLabel(/Código de 4 números/).fill(session.table.pin === "1234" ? "4321" : "1234"); await tap(page.getByRole("button", { name: "Entrar" })); await expect(page.getByText(/Código incorreto/)).toBeVisible()
  await page.getByLabel(/Código de 4 números/).fill(session.table.pin); await tap(page.getByRole("button", { name: "Entrar" })); await expect(page.getByText("Mesa 4", { exact: true })).toBeVisible()
  await addBurger(page); await page.goto("/finalizar"); await tap(page.getByRole("button", { name: "Enviar pedido" })); await expect(page.getByRole("heading", { name: "Aguardando o restaurante" })).toBeVisible()
})

test("adds with one tap, and draws what was asked for", async ({ page }) => {
  const tap = press(page), card = page.locator(".entry").filter({ hasText: session.burger.name })
  await page.goto("/"); const plus = card.getByRole("button", { name: "Colocar " + session.burger.name + " no carrinho" }).first()
  await tap(plus); await expect(page.getByText(session.burger.name + " no carrinho", { exact: true })).toBeVisible(); await expect(card.getByRole("button", { name: /, 1 no carrinho$/ }).first()).toBeVisible()
  await tap(page.getByRole("button", { name: "Desfazer" })); await expect(plus).toBeVisible()
  // What still needs a choice opens instead of guessing.
  await tap(page.locator(".entry").filter({ hasText: session.pizza.name }).getByRole("button", { name: "Escolher " + session.pizza.name }).first()); await expect(page).toHaveURL(new RegExp("/p/" + session.pizza.id))
  await page.goto("/p/" + session.burger.id); const shapes = page.locator(".shown svg.drawing > *"), full = await shapes.first().waitFor({ state: "attached" }).then(() => shapes.count()), layer = session.burger.drawing!.pieces.find(p => p.name && ["sheet", "melt", "wavy", "rounds", "strips", "egg", "thick", "links", "crumbs"].includes(p.as))!, icon = session.burger.drawing!.pieces.find(p => p.name && ["drop", "grains", "ring", "shreds"].includes(p.as))!
  const without = (name: string) => page.getByRole("checkbox", { name: "Sem " + name.toLowerCase(), exact: true })
  await tap(without(layer.name!)); await expect(without(layer.name!)).toBeChecked(); await expect(shapes).toHaveCount(full - 1)
  const icons = page.locator(".around svg"), had = await icons.count(); await tap(without(icon.name!)); await expect(icons).toHaveCount(had - 1); await expect(shapes).toHaveCount(full - 1)
  await tap(without(layer.name!)); await expect(shapes).toHaveCount(full)
})

test("draws one more patty and cheese in the pattern of the sandwich", async ({ page }, info) => {
  const tap = press(page), inner = session.burger.drawing!.pieces.filter(p => ["thick", "sheet", "melt", "wavy", "rounds", "strips", "egg", "crumbs"].includes(p.as)), [cheese] = inner, meat = session.burger.groups.find(g => g.label === "Carne")!.options[0], patty = meat.look![0]
  const add = (like: typeof cheese) => session.burger.extras.find(e => e.look?.length === 1 && e.look[0].as === like.as && e.look[0].color === like.color)!.label
  await page.goto("/p/" + session.burger.id); const shapes = page.locator(".shown svg.drawing > *"), fills = () => shapes.evaluateAll(all => all.slice(1, 5).map(e => e.getAttribute("fill"))); await expect(shapes).toHaveCount(inner.length + 4)
  await tap(page.getByText("Adicionais", { exact: true })); await tap(page.getByRole("button", { name: "Mais 1 · " + add(cheese) })); await tap(page.getByRole("button", { name: "Mais 1 · " + meat.label, exact: true }))
  await expect(shapes).toHaveCount(inner.length + 6); await expect(page.locator(".shown .drops")).toHaveCount(2); expect(await fills()).toEqual([patty.color, cheese.color, patty.color, cheese.color]); await page.screenshot({ path: info.outputPath("pattern.png") }); await info.attach("pattern", { path: info.outputPath("pattern.png") })
})

test("draws the flavours of a pizza, and what is added to one half or the whole", async ({ page }, info) => {
  const tap = press(page); await page.goto("/p/" + session.pizza.id); await tap(page.getByRole("radio", { name: "Meio a meio" }))
  const bits = page.locator(".shown svg.drawing g[transform^='translate']"), sorts = page.getByRole("radiogroup", { name: /^Sabor da/ }); await tap(sorts.first().getByRole("radio").nth(1)); const one = await bits.count(); await tap(sorts.last().getByRole("radio").nth(2)); await expect.poll(() => bits.count()).toBeGreaterThan(one)
  const two = await bits.count(), extra = session.pizza.extras.find(e => !e.stockOut && /bacon/i.test(e.label))!, where = page.getByRole("radiogroup", { name: extra.label, exact: true }); await tap(page.getByText("Adicionais", { exact: true }))
  await tap(where.getByRole("radio", { name: "1ª metade" })); await expect.poll(() => bits.count()).toBeGreaterThan(two); const half = await bits.count(); await tap(where.getByRole("radio", { name: "inteira" })); await expect.poll(() => bits.count()).toBeGreaterThan(half)
  await page.screenshot({ path: info.outputPath("pizza.png") })
})

test("takes off a pizza what the customer leaves out", async ({ page }, info) => {
  const tap = press(page), bits = page.locator(".shown svg.drawing g[transform^='translate']"), without = (name: string) => page.getByRole("checkbox", { name: "Sem " + name, exact: true })
  await page.goto("/p/" + session.pizza.id); await tap(page.getByRole("radio", { name: "Meio a meio" }))
  const sorts = page.getByRole("radiogroup", { name: /^Sabor da/ }); await tap(sorts.first().getByRole("radio", { name: /^Calabresa/ }).first()); await tap(sorts.last().getByRole("radio", { name: /^Marguerita/ }))
  const full = await bits.count(), cheese = page.locator(".shown svg.drawing"), was = await cheese.innerHTML()
  await tap(without("cebola")); await expect(without("cebola")).toBeChecked(); await expect.poll(() => bits.count()).toBeLessThan(full); const noOnion = await bits.count()
  await tap(without("tomate")); await expect.poll(() => bits.count()).toBeLessThan(noOnion); await page.screenshot({ path: info.outputPath("without.png") })
  await tap(without("cebola")); await tap(without("tomate")); await expect(bits).toHaveCount(full); expect(await cheese.innerHTML()).toBe(was)
  await tap(without("mussarela")); await expect.poll(() => cheese.innerHTML()).not.toBe(was); await expect(bits).toHaveCount(full); await page.screenshot({ path: info.outputPath("no-cheese.png") })
  await tap(page.getByRole("button", { name: /Adicionar ao carrinho/ })); await expect(page).not.toHaveURL(/\/p\//); await page.goto("/carrinho"); await expect(page.getByText(/Sem mussarela/i).first()).toBeVisible()
})

test("shows the photo first, and the drawing once something changes", async ({ page }) => {
  const tap = press(page), id = "00000000-0000-4000-8000-000000000001"
  await page.addInitScript(() => { delete (Navigator.prototype as { serviceWorker?: unknown }).serviceWorker })
  await page.route("**/api/store/images/**", route => route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="48"><rect width="64" height="48" fill="#888"/></svg>' }))
  await page.route("**/api/store/menu*", async route => { const reply = await route.fetch(), menu = await reply.json(); for (const i of menu.items) if (i.id === session.burger.id) i.pictures = [{ id, alt: "Foto de teste", x: 50, y: 50 }]; return route.fulfill({ response: reply, json: menu }) })
  await page.goto("/p/" + session.burger.id); const photo = page.getByRole("img", { name: "Foto de teste" }), how = page.getByRole("group", { name: "Como ver" })
  await expect(photo).toBeVisible(); await tap(how.getByRole("button", { name: "Desenho" })); await expect(photo).toHaveCount(0); await tap(how.getByRole("button", { name: "Foto" })); await expect(photo).toBeVisible()
  await tap(page.getByRole("checkbox", { name: /^Sem / }).first()); await expect(photo).toHaveCount(0); await expect(how.getByRole("button", { name: "Desenho" })).toHaveAttribute("aria-pressed", "true")
  await page.screenshot({ path: test.info().outputPath("faces.png") }); await page.goto("/"); await expect(photo.first()).toBeVisible()
})
