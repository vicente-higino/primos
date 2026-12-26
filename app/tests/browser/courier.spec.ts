import { expect, test, type Locator, type Page, type Route } from "@playwright/test"

const id = expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
const owner = { login: "ana", device: "d1" }
const accept = (route: Route) => route.fulfill({ json: { ok: true, id: route.request().postDataJSON().id, state: "delivered" } })

test("courier screen records delivery and failure for the courier's own stops", async ({ page, hasTouch }) => {
  const activate = (locator: Locator) => hasTouch ? locator.tap() : locator.click()
  const box = async (locator: Locator) => (await locator.boundingBox())!
  const sent: Record<string, unknown>[] = []
  await page.route("**/api/delivery", async route => {
    sent.push(route.request().postDataJSON())
    await accept(route)
  })
  await page.goto("/tests/browser/courier.html")
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Entregas · Ana Teste")
  await expect(page.getByText("4 em aberto")).toBeVisible()
  const fallback = page.getByRole("region", { name: "Rota sugerida" })
  await expect(fallback).toContainText("Sem ponto no mapa: #34")
  await expect(fallback.getByRole("link")).toHaveCount(0)
  const stops = page.getByRole("article")
  // On the road first, latest arrival first; then failed attempts; then stops still at the restaurant.
  await expect(stops.getByRole("heading")).toHaveText([/^#34/, /^#32/, /^#33/, /^#31/])
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)

  const road = stops.filter({ hasText: "#32" })
  await expect(road).toContainText("Em rota")
  await expect(road).toContainText("Cobrar R$ 40,00 · Dinheiro")
  await expect(road).toContainText("Paga com R$ 50,00 · Troco R$ 10,00")
  await expect(road).toContainText("Troco levado R$ 10,00")
  const call = road.getByRole("link", { name: "Ligar · (21) 98888-0032" })
  await expect(call).toHaveAttribute("href", "tel:21988880032")
  expect((await box(call)).height).toBeGreaterThanOrEqual(48)
  // Orders that came in by WhatsApp open the chat with the customer; others offer only the call.
  const chat = road.getByRole("link", { name: "WhatsApp" })
  await expect(chat).toHaveAttribute("href", "https://wa.me/5521988880032")
  expect((await box(chat)).height).toBeGreaterThanOrEqual(48)
  expect((await box(chat)).width).toBeGreaterThanOrEqual(48)
  await expect(stops.filter({ hasText: "#33" }).getByRole("link", { name: "WhatsApp" })).toHaveCount(0)
  await expect(stops.filter({ hasText: "#34" }).getByRole("link", { name: /Ligar|WhatsApp/ })).toHaveCount(0)
  // The marked point when there is one, or else the address without the flat. Never the customer.
  const route = (number: string) => stops.filter({ hasText: number }).getByRole("link", { name: "Abrir rota no mapa" })
  const goesTo = async (number: string) => { const url = new URL((await route(number).getAttribute("href"))!); expect(url.origin + url.pathname).toBe("https://www.google.com/maps/dir/"); return Object.fromEntries(url.searchParams) }
  expect(await goesTo("#32")).toEqual({ api: "1", destination: "-22.805,-43.315", travelmode: "two-wheeler" })
  expect((await goesTo("#31")).destination).toBe("Rua Fictícia, 31, Centro, Nova Iguaçu"); expect((await goesTo("#34")).destination).toBe("Rua Fictícia, 34")
  await expect(route("#32")).toHaveAttribute("target", "_blank"); await expect(route("#32")).toHaveAttribute("rel", "noreferrer")
  expect((await box(route("#32"))).height).toBeGreaterThanOrEqual(48)
  // After a failed attempt the way is back to the restaurant.
  await expect(route("#33")).toHaveCount(0)
  await page.screenshot({ path: test.info().outputPath("route.png"), fullPage: true })
  const deliver = road.getByRole("button", { name: "Registrar entrega" })
  const fail = road.getByRole("button", { name: "Tentativa falhou" })
  expect((await box(deliver)).height).toBeGreaterThanOrEqual(48)
  expect((await box(fail)).height).toBeGreaterThanOrEqual(48)
  // The failure button sits well apart from the main action.
  expect((await box(fail)).y - (await box(deliver)).y - (await box(deliver)).height).toBeGreaterThanOrEqual(24)
  await activate(deliver)
  const cash = road.getByLabel("Dinheiro recebido (R$)")
  await expect(cash).toBeFocused()
  await expect(cash).toHaveValue("50,00")
  await expect(cash).toHaveAttribute("inputmode", "decimal")
  await expect(road).toContainText("Troco R$ 10,00")
  await cash.fill("30")
  await expect(road).toContainText("Confira o valor recebido.")
  await expect(road.getByRole("button", { name: "Confirmar entrega" })).toBeDisabled()
  const notes = road.getByRole("group", { name: "Preencher dinheiro recebido" })
  await activate(notes.getByRole("button", { name: "Valor exato" }))
  await expect(cash).toHaveValue("40,00")
  await activate(notes.getByRole("button", { name: "R$ 50", exact: true }))
  await activate(road.getByRole("button", { name: "Confirmar entrega" }))
  await expect.poll(() => sent.at(-1)).toEqual({ id, owner, age: expect.any(Number), orderId: "c32", version: 2, action: "deliver", tendered: "50" })

  const late = stops.filter({ hasText: "#34" })
  await expect(late).toContainText("6 min de atraso")
  await expect(late).toContainText("Já pago")
  await activate(late.getByRole("button", { name: "Tentativa falhou" }))
  // One tap on a common reason is enough; typing stays possible.
  const reason = late.getByRole("button", { name: "Endereço não encontrado" })
  expect((await reason.boundingBox())!.height).toBeGreaterThanOrEqual(48)
  await activate(reason)
  await expect(late.getByLabel("Motivo da falha", { exact: true })).toHaveValue("Endereço não encontrado")
  await activate(late.getByRole("button", { name: "Voltar" }))
  await expect(late.getByRole("button", { name: "Registrar entrega" })).toBeVisible()
  await activate(late.getByRole("button", { name: "Tentativa falhou" }))
  await late.getByLabel("Motivo da falha", { exact: true }).fill("Ninguém atendeu")
  await activate(late.getByRole("button", { name: "Confirmar falha" }))
  await expect.poll(() => sent.at(-1)).toEqual({ id, owner, age: expect.any(Number), orderId: "c34", version: 2, action: "fail", reason: "Ninguém atendeu" })

  const failed = stops.filter({ hasText: "#33" })
  await expect(failed).toContainText("Tentativa falhou")
  await expect(failed).not.toContainText("min de atraso")
  await expect(failed).toContainText("Cobrar R$ 40,00 · Cartão")
  await activate(failed.getByRole("button", { name: "Registrar retorno" }))
  await failed.getByLabel("Motivo do retorno", { exact: true }).fill("Cliente ausente")
  await activate(failed.getByRole("button", { name: "Confirmar retorno" }))
  await expect.poll(() => sent.at(-1)).toEqual({ id, owner, age: expect.any(Number), orderId: "c33", version: 2, action: "return", reason: "Cliente ausente" })

  const waiting = stops.filter({ hasText: "#31" })
  await expect(waiting).toContainText("Aguardando saída")
  await expect(waiting.getByRole("button")).toHaveCount(0)
  await expect(waiting.getByRole("link", { name: /^Ligar/ })).toBeVisible()
})

test("courier stops sit side by side in landscape without horizontal scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 740, height: 360 })
  await page.goto("/tests/browser/courier.html")
  const stops = page.getByRole("article")
  await expect(stops).toHaveCount(4)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  const [first, second] = [(await stops.nth(0).boundingBox())!, (await stops.nth(1).boundingBox())!]
  expect(second.y).toBe(first.y)
  expect(second.x).toBeGreaterThan(first.x + first.width)
})

/** Opens the screen with a server that answers as told. */
async function start(page: Page, answer: (route: Route) => Promise<void>, query = "") {
  const sent: { id: string; action: string; version: number; orderId: string }[] = []
  // The page before this one keeps retrying until it is closed. It must not reach the new answers.
  await page.goto("about:blank")
  await page.unroute("**/api/delivery")
  await page.route("**/api/delivery", async route => { sent.push(route.request().postDataJSON()); await answer(route) })
  await page.goto("/tests/browser/courier.html" + query)
  await expect(page.getByRole("article")).toHaveCount(4)
  const panel = page.getByRole("region", { name: "Registros neste telefone" })
  return { sent, panel, row: (text: string) => panel.getByRole("listitem").filter({ hasText: text }) }
}
const refuse = (code: string, error: string) => (route: Route) => route.fulfill({ status: 409, json: { error, code } })
const lost = (route: Route) => route.abort("connectionfailed")

test("a step without an answer waits, survives a reload and is sent again with the same id", async ({ page, hasTouch }, info) => {
  const activate = (locator: Locator) => hasTouch ? locator.tap() : locator.click()
  const first = await start(page, lost)
  const stop = page.getByRole("article").filter({ hasText: "#32" })
  await activate(stop.getByRole("button", { name: "Registrar entrega" }))
  await activate(stop.getByRole("button", { name: "Confirmar entrega" }))
  await expect(first.row("#32 · Entrega")).toContainText("Aguardando envio")
  await expect(first.row("#32 · Entrega")).toContainText("Sem resposta do servidor")
  // Never shown as delivered, and no second step for the same delivery.
  await expect(stop).toContainText("Em rota")
  await expect(stop).toContainText("Aguardando envio")
  await expect(page.getByText(/Confirmado|Entregue/)).toHaveCount(0)
  await expect(stop.getByRole("button")).toHaveCount(0)
  expect((await page.getByRole("button", { name: "Tentar enviar agora" }).boundingBox())!.height).toBeGreaterThanOrEqual(48)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: info.outputPath("pending.png"), fullPage: true })

  // What the phone keeps has no customer in it.
  const kept = await page.evaluate(() => new Promise<string>(done => {
    const request = indexedDB.open("primos-courier")
    request.onsuccess = () => { const all = request.result.transaction("steps").objectStore("steps").getAll(); all.onsuccess = () => done(JSON.stringify(all.result)) }
  }))
  expect(kept).toContain("50,00")
  for (const secret of ["Cliente 32", "98888", "Fictícia", "Portão"]) expect(kept).not.toContain(secret)

  let release = () => {}
  const gate = new Promise<void>(done => { release = done })
  const again = await start(page, async route => { await gate; await accept(route) })
  await expect(again.row("#32 · Entrega")).toContainText("Enviando…")
  release()
  await expect(again.row("#32 · Entrega")).toContainText("Confirmado")
  expect(new Set([...first.sent, ...again.sent].map(step => step.id)).size).toBe(1)
  await expect(page.getByRole("button", { name: "Tentar enviar agora" })).toHaveCount(0)
})

test("only a complete answer from Primos confirms a step", async ({ page, hasTouch }) => {
  const activate = (locator: Locator) => hasTouch ? locator.tap() : locator.click()
  const answers = [
    (route: Route) => route.fulfill({ status: 200, contentType: "text/html", body: "<h1>Wi-Fi grátis</h1>" }),
    (route: Route) => route.fulfill({ json: { ok: true, id: "outro" } }),
    (route: Route) => route.fulfill({ status: 530, contentType: "text/html", body: "error 1033" }),
    (route: Route) => route.fulfill({ status: 409, contentType: "text/html", body: "proxy" }),
    accept,
  ]
  let current = 0
  const { sent, row } = await start(page, route => answers[current](route))
  const stop = page.getByRole("article").filter({ hasText: "#34" })
  await activate(stop.getByRole("button", { name: "Registrar entrega" }))
  await activate(stop.getByRole("button", { name: "Confirmar entrega" }))
  const retry = page.getByRole("button", { name: "Tentar enviar agora" })
  for (; current < answers.length - 1; current++) {
    const before = sent.length
    await activate(retry)
    await expect.poll(() => sent.length).toBeGreaterThan(before)
    await expect(retry).toBeEnabled()
    await expect(row("#34")).toContainText("Aguardando envio")
  }
  await activate(retry)
  await expect(row("#34")).toContainText("Confirmado")
  expect(new Set(sent.map(step => step.id)).size).toBe(1)
})

test("a refused step stays visible until the courier has told the restaurant", async ({ page, hasTouch }, info) => {
  const activate = (locator: Locator) => hasTouch ? locator.tap() : locator.click()
  const { sent, row, panel } = await start(page, lost)
  const stop = page.getByRole("article").filter({ hasText: "#32" })
  await activate(stop.getByRole("button", { name: "Tentativa falhou" }))
  await activate(stop.getByRole("button", { name: "Cliente ausente" }))
  await activate(stop.getByRole("button", { name: "Confirmar falha" }))
  // Without signal the return can follow, one version later and with its own reason.
  await activate(stop.getByRole("button", { name: "Registrar retorno" }))
  await expect(stop.getByLabel("Motivo do retorno", { exact: true })).toHaveValue("")
  await activate(stop.getByRole("button", { name: "Devolvido à loja" }))
  await activate(stop.getByRole("button", { name: "Confirmar retorno" }))
  await expect(panel.getByRole("listitem")).toHaveCount(2)
  await expect.poll(() => sent.length).toBeGreaterThan(0)
  expect(sent.every(step => step.action === "fail"), "the return never goes before the failure").toBe(true)

  const later = await start(page, refuse("canceled", "O restaurante cancelou este pedido."))
  await expect(row("Tentativa falhou")).toContainText("Conflito")
  await expect(row("Tentativa falhou")).toContainText("O restaurante cancelou este pedido. Avise o restaurante.")
  await expect(row("Retorno")).toContainText("O registro anterior desta entrega não foi aceito.")
  expect(later.sent.map(step => step.action)).toEqual(["fail"])
  await page.screenshot({ path: info.outputPath("conflict.png"), fullPage: true })
  await page.reload()
  await expect(panel.getByRole("listitem")).toHaveCount(2)
  await activate(row("Retorno").getByRole("button", { name: "Já avisei" }))
  await activate(row("Tentativa falhou").getByRole("button", { name: "Já avisei" }))
  await expect(panel).toHaveCount(0)
  expect(later.sent).toHaveLength(1)
})

test("waiting steps belong to one account on one registration of the phone", async ({ page, hasTouch }) => {
  const activate = (locator: Locator) => hasTouch ? locator.tap() : locator.click()
  await start(page, lost)
  const stop = page.getByRole("article").filter({ hasText: "#34" })
  await activate(stop.getByRole("button", { name: "Registrar entrega" }))
  await activate(stop.getByRole("button", { name: "Confirmar entrega" }))
  await expect(stop).toContainText("Aguardando envio")

  const other = await start(page, accept, "?login=bia")
  await expect(stop.getByRole("button", { name: "Registrar entrega" })).toBeVisible()
  await page.waitForTimeout(500)
  await expect(other.panel).toHaveCount(0)
  expect(other.sent).toEqual([])

  // The same courier on a phone approved again: shown, never sent under the new registration.
  const again = await start(page, accept, "?device=d2")
  await expect(again.row("#34")).toContainText("Registrado em um acesso anterior deste telefone e não enviado.")
  await page.waitForTimeout(500)
  expect(again.sent).toEqual([])

  const back = await start(page, accept)
  await expect(back.row("#34")).toContainText("Confirmado")
  expect(back.sent).toHaveLength(1)
})

test("a double tap and a second tab leave one step", async ({ page, context }) => {
  // No signal at first. Then both tabs send before either hears back.
  let signal = false
  const applied: string[] = []
  let release = () => {}
  const both = new Promise<void>(done => { release = done })
  const answer = async (tab: Page, route: Route) => { if (!signal) return lost(route); applied.push(route.request().postDataJSON().id); tabs.add(tab); if (tabs.size === 2) release(); await both; await accept(route) }
  const tabs = new Set<Page>()
  await start(page, route => answer(page, route))
  const second = await context.newPage()
  await start(second, route => answer(second, route))
  for (const tab of [page, second]) await tab.getByRole("article").filter({ hasText: "#34" }).getByRole("button", { name: "Registrar entrega" }).click()
  await page.getByRole("button", { name: "Confirmar entrega" }).dblclick()
  await expect(page.getByRole("region", { name: "Registros neste telefone" }).getByRole("listitem")).toHaveCount(1)
  // The other tab hears about it and offers no second step.
  await expect(second.getByRole("article").filter({ hasText: "#34" })).toContainText("Aguardando envio")
  signal = true
  // The automatic retry of both tabs may finish first and take the button away.
  await Promise.all([page, second].map(tab => tab.getByRole("button", { name: "Tentar enviar agora" }).click({ timeout: 1000 }).catch(() => {})))
  for (const tab of [page, second]) await expect(tab.getByRole("listitem").filter({ hasText: "#34" })).toContainText("Confirmado")
  expect(applied.length).toBeGreaterThanOrEqual(2)
  expect(new Set(applied).size).toBe(1)
})

test("local route and optional restaurant return send only destinations", async ({ page, context, hasTouch }) => {
  const activate = (locator: Locator) => hasTouch ? locator.tap() : locator.click()
  await context.grantPermissions(["geolocation"])
  await context.setGeolocation({ latitude: -22.81, longitude: -43.321, accuracy: 5 })
  await page.goto("/tests/browser/courier.html?pins")
  const planner = page.getByRole("region", { name: "Rota sugerida" })
  const link = planner.getByRole("link", { name: "Abrir rota no Google Maps" })
  const params = async () => Object.fromEntries(new URL((await link.getAttribute("href"))!).searchParams)
  await expect(planner).toContainText("#32 → #34")
  await activate(planner.getByRole("button", { name: "Marcar restaurante aqui" }))
  await expect(planner).toContainText("#34 → #32")
  expect(await params()).toEqual({ api: "1", travelmode: "two-wheeler", waypoints: "-22.81,-43.32", destination: "-22.805,-43.315" })
  const back = planner.getByRole("button", { name: "Voltar ao restaurante" })
  await activate(back)
  await expect(back).toHaveAttribute("aria-pressed", "true")
  expect((await back.boundingBox())!.height).toBeGreaterThanOrEqual(48)
  expect(await params()).toEqual({ api: "1", travelmode: "two-wheeler", waypoints: "-22.805,-43.315|-22.81,-43.32", destination: "-22.81,-43.321" })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: test.info().outputPath("planned.png") })
  await activate(back)
  await context.setGeolocation({ latitude: -22.805, longitude: -43.315, accuracy: 5 })
  await activate(planner.getByRole("button", { name: "Recalcular daqui" }))
  await expect(planner).toContainText("#32 → #34")
  await activate(back)
  expect((await params()).destination).toBe("-22.81,-43.321")
})

test("a saved restaurant plans the trip without asking for location", async ({ page, hasTouch }) => {
  await page.goto("/tests/browser/courier.html?pins&home")
  const planner = page.getByRole("region", { name: "Rota sugerida" })
  await expect(planner).toContainText("#34 → #32")
  await expect(planner.getByRole("button", { name: "Marcar restaurante aqui" })).toHaveCount(0)
  const back = planner.getByRole("button", { name: "Voltar ao restaurante" })
  if (hasTouch) await back.tap()
  else await back.click()
  const link = new URL((await planner.getByRole("link").getAttribute("href"))!)
  expect(link.searchParams.get("destination")).toBe("-22.81,-43.321")
  await page.reload()
  await expect(planner).toContainText("#34 → #32")
})
