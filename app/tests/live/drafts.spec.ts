import { expect, test, type Locator, type Page } from "@playwright/test"
import type { MenuItem } from "../../src/catalog"
import type { RestaurantOrder } from "../../src/domain"
import { session, signIn } from "./session"

// Novo pedido after a refresh, a lost connection, a new employee or a second tab. Every signIn is a new screen.
test.use({ actionTimeout: 5000 })

type Headers = Record<string, string>
const button = (scope: Page | Locator, name: string | RegExp) => scope.getByRole("button", { name, exact: true })
const resume = (page: Page) => page.getByRole("button", { name: /^Continuar pedido ·/ })
const discard = (page: Page) => page.getByRole("button", { name: /^Descartar ·/ })
const connected = (page: Page) => expect(page.getByText(/^(Servidor conectado|Conectado)$/).filter({ visible: true }).first()).toBeVisible()
const drafts = async (page: Page, headers: Headers) => (await (await page.request.get("/api/drafts", { headers })).json()).drafts as { id: string; items: number }[]
const ordersOf = async (page: Page, headers: Headers, customer: string) =>
  ((await (await page.request.get("/api/orders", { headers })).json()) as RestaurantOrder[]).filter(order => order.customer === customer)

let touch = false
test.beforeEach(({ hasTouch }) => { touch = !!hasTouch })
const tap = (target: Locator) => touch ? target.tap() : target.click()

/** A burger for a named customer, saved as a draft and still open. */
async function begin(page: Page, headers: Headers, customer: string) {
  const count = (await drafts(page, headers)).length
  const dialog = page.getByRole("dialog")
  await tap(button(page, "Novo pedido"))
  await tap(button(dialog, "Adicionar X-duplo"))
  await tap(button(dialog, "Dados"))
  await tap(button(dialog, "Mesa 4"))
  await expect(dialog.getByLabel("Nome ou identificação")).toHaveValue("Mesa 4")
  await dialog.getByLabel("Nome ou identificação").fill(customer)
  await expect.poll(async () => (await drafts(page, headers)).length).toBe(count + 1)
  return dialog
}
const submit = async (dialog: Locator) => {
  await tap(dialog.getByRole("button", { name: /^Pedido \(/ }))
  await tap(button(dialog, "Adicionar à fila"))
}

// A request still being answered here when a test ends would fail the test.
test.afterEach(({ context }) => Promise.all(context.pages().map(page => page.unrouteAll({ behavior: "ignoreErrors" }))))

test("A refresh keeps the whole order, half-made choices included", async ({ page }, info) => {
  const headers = await signIn(page)
  const name = "Rui " + info.project.name
  const dialog = await begin(page, headers, name)
  await tap(button(dialog, "Levar"))
  await tap(button(dialog, "Pedido (1)"))
  await tap(dialog.getByRole("button", { name: /^X-duplo/ }).first())
  if (!await button(dialog, "Cebola crua").isVisible()) await tap(dialog.getByRole("button", { name: /^X-duplo/ }).first())
  await tap(button(dialog, "Cebola crua"))
  await tap(button(dialog, "Mais 1 · Bacon"))
  await dialog.getByLabel("Observação · X-duplo").fill("Bem passado")
  if (await button(dialog, "Cardápio").isVisible()) await tap(button(dialog, "Cardápio"))
  await tap(button(dialog, "Pizzas"))
  await tap(button(dialog, "Adicionar Pizza Gigante 45cm"))
  await tap(button(dialog, "Meio a meio"))
  await tap(dialog.getByRole("group", { name: "1ª metade" }).getByRole("button", { name: /^Calabresa(?! com)/ }))
  await tap(button(dialog, "Mandar talheres"))
  await expect(dialog.getByLabel("Observação do pedido")).toHaveValue("Mandar talheres")
  await dialog.getByLabel("Observação do pedido").fill("Mesa do fundo")
  // At once: the last change goes out as the page leaves.
  await page.reload()
  await connected(page)
  await expect(resume(page)).toBeVisible()
  await expect(page.getByText(`${name} · 2 itens · Levar`)).toBeVisible()
  expect((await resume(page).boundingBox())!.height).toBeGreaterThanOrEqual(48)
  expect((await discard(page).boundingBox())!.height).toBeGreaterThanOrEqual(48)
  await page.screenshot({ path: info.outputPath("banner.png") })
  // Nothing about the order stays in the browser.
  expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]))).not.toMatch(/Rui|duplo|Calabresa|fundo/i)
  await tap(resume(page))
  await expect(dialog.getByText("Sem cebola crua", { exact: true })).toBeVisible()
  await expect(dialog.getByText("+ 1× Bacon")).toBeVisible()
  await expect(dialog.getByText("Obs. · Bem passado")).toBeVisible()
  await expect(dialog.getByLabel("Observação do pedido")).toHaveValue("Mesa do fundo")
  await expect(dialog.getByText("Pedido recuperado")).toHaveCount(0)
  await page.screenshot({ path: info.outputPath("restored.png") })
  await tap(button(dialog, "Completar item"))
  await expect(dialog.getByRole("group", { name: "1ª metade" }).getByRole("button", { name: /^Calabresa(?! com)/ })).toHaveAttribute("aria-pressed", "true")
  await tap(dialog.getByRole("group", { name: "2ª metade" }).getByRole("button", { name: /^Portuguesa/ }))
  await tap(dialog.getByRole("button", { name: /^Sem refrigerante/ }))
  await tap(button(dialog, "Adicionar à fila"))
  await expect(dialog).toHaveCount(0)
  const [order, ...more] = await ordersOf(page, headers, name)
  expect(more).toEqual([])
  expect(order).toMatchObject({ orderType: "Pickup", notes: "Mesa do fundo" })
  expect(order.lines[0]).toMatchObject({ changes: { "-Cebola crua": "remove", "+Bacon": "1" }, notes: "Bem passado" })
  expect(await drafts(page, headers)).toEqual([])
  await page.reload()
  await connected(page)
  await page.waitForTimeout(500)
  await expect(resume(page)).toHaveCount(0)
})

test("A delivery keeps its phone, address and payment choice", async ({ page }) => {
  const headers = await signIn(page)
  const dialog = page.getByRole("dialog")
  await tap(button(page, "Entregas"))
  await tap(button(page, "Nova entrega"))
  await dialog.getByLabel(/^Telefone/).fill("21955550000")
  await dialog.getByLabel("Referência (opcional)").fill("Portão azul")
  await expect.poll(async () => (await drafts(page, headers)).length).toBe(1)
  await page.reload()
  await connected(page)
  await tap(resume(page))
  await expect(dialog.getByLabel(/^Telefone/)).toHaveValue("21955550000")
  await expect(dialog.getByLabel("Referência (opcional)")).toHaveValue("Portão azul")
  await tap(button(dialog, "Fechar"))
  page.once("dialog", question => question.dismiss())
  await tap(discard(page))
  await expect(discard(page)).toBeVisible()
  page.once("dialog", question => question.accept())
  await tap(discard(page))
  await expect(discard(page)).toHaveCount(0)
  await expect(button(page, "Nova entrega")).toBeVisible()
  expect(await drafts(page, headers)).toEqual([])
})

/** Holds something until `release` is called. */
function gate() {
  let release = () => {}
  const opened = new Promise<void>(done => { release = done })
  return { opened, release }
}
async function confirmDiscard(page: Page) {
  page.once("dialog", question => question.accept())
  await tap(discard(page))
}

test("A change made while the server discards does not bring the order back", async ({ page }, info) => {
  const headers = await signIn(page)
  const name = "Ari " + info.project.name
  const dialog = await begin(page, headers, name)
  await tap(button(dialog, "Fechar"))
  const answer = gate()
  // The server has discarded the order, but this screen does not know yet.
  await page.route("**/api/drafts/*", async route => {
    if (route.request().method() !== "DELETE") return route.continue()
    const response = await route.fetch()
    await answer.opened
    await route.fulfill({ response })
  })
  await confirmDiscard(page)
  await tap(resume(page))
  await tap(button(dialog, "Dados"))
  await dialog.getByLabel("Nome ou identificação").fill(name + " B")
  await tap(button(dialog, "Fechar"))
  // Longer than the autosave waits.
  await page.waitForTimeout(800)
  answer.release()
  await expect(discard(page)).toHaveCount(0)
  // Longer than the list takes to load again.
  await page.waitForTimeout(700)
  await expect(discard(page)).toHaveCount(0)
  expect(await drafts(page, headers)).toEqual([])
})

test("A save sent as the tab was hidden does not bring a discarded order back", async ({ page }, info) => {
  const headers = await signIn(page)
  const name = "Bel " + info.project.name
  const dialog = await begin(page, headers, name)
  const arrival = gate()
  let saves = 0
  await page.route("**/api/drafts/*", async route => {
    if (route.request().method() === "PUT" && !saves++) await arrival.opened
    await route.continue()
  })
  await dialog.getByLabel("Nome ou identificação").fill(name + " B")
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { value: true, configurable: true })
    document.dispatchEvent(new Event("visibilitychange"))
    Reflect.deleteProperty(document, "hidden")
  })
  await expect.poll(() => saves).toBeGreaterThan(0)
  await tap(button(dialog, "Fechar"))
  await confirmDiscard(page)
  await page.waitForTimeout(800)
  const late = page.waitForResponse(response => response.request().method() === "PUT")
  arrival.release()
  await late
  await expect(discard(page)).toHaveCount(0)
  await page.waitForTimeout(700)
  await expect(discard(page)).toHaveCount(0)
  expect(await drafts(page, headers)).toEqual([])
})

test("A discarded order leaves the screen before the list loads again", async ({ page }, info) => {
  const headers = await signIn(page)
  const dialog = await begin(page, headers, "Caio " + info.project.name)
  await tap(button(dialog, "Fechar"))
  const list = gate()
  await page.route("**/api/drafts", async route => { await list.opened; await route.continue() })
  await confirmDiscard(page)
  await expect(discard(page)).toHaveCount(0)
  list.release()
})

test("A discard without an answer keeps the order and saves its next change", async ({ page }, info) => {
  const headers = await signIn(page)
  const name = "Davi " + info.project.name
  const dialog = await begin(page, headers, name)
  await tap(button(dialog, "Fechar"))
  await page.route("**/api/drafts/*", route => route.request().method() === "DELETE" ? route.abort() : route.continue())
  await confirmDiscard(page)
  await expect(page.getByText("Não foi possível descartar o pedido. Tente novamente.")).toBeVisible()
  await page.unroute("**/api/drafts/*")
  await tap(resume(page))
  await tap(button(dialog, "Dados"))
  await dialog.getByLabel("Nome ou identificação").fill(name + " B")
  await expect.poll(async () => (await (await page.request.get("/api/drafts", { headers })).json()).drafts[0]?.customer).toBe(name + " B")
  await tap(button(dialog, "Fechar"))
  await confirmDiscard(page)
  await expect(discard(page)).toHaveCount(0)
  expect(await drafts(page, headers)).toEqual([])
})

test("A submission without an answer never makes two orders", async ({ page }, info) => {
  const headers = await signIn(page)
  const name = "Lia " + info.project.name
  let dialog = await begin(page, headers, name)
  await test.step("the request never arrives", async () => {
    await page.route("**/api/orders", route => route.request().method() === "POST" ? route.abort() : route.continue())
    await submit(dialog)
    await expect(dialog.getByText("Envio não confirmado.")).toBeVisible()
    await page.screenshot({ path: info.outputPath("unconfirmed.png") })
    // The items cannot change until the answer is known, and the order cannot be thrown away.
    expect(await dialog.getByRole("region", { name: "Itens do pedido", includeHidden: true }).evaluate(element => !!element.closest("[inert]"))).toBe(true)
    await tap(button(dialog, "Fechar"))
    await expect(page.getByText("Envio não confirmado")).toBeVisible()
    await expect(discard(page)).toHaveCount(0)
    await tap(resume(page))
    await page.unroute("**/api/orders")
    await tap(button(dialog, "Tentar novamente"))
    await expect(dialog).toHaveCount(0)
    expect(await ordersOf(page, headers, name)).toHaveLength(1)
    expect(await drafts(page, headers)).toEqual([])
  })
  await test.step("the answer is lost and the page is refreshed", async () => {
    const lost = "Noa " + info.project.name
    dialog = await begin(page, headers, lost)
    await page.route("**/api/orders", async route => {
      if (route.request().method() !== "POST") return route.continue()
      await route.fetch()
      await route.abort()
    })
    await submit(dialog)
    await expect.poll(async () => (await ordersOf(page, headers, lost)).length).toBe(1)
    await page.reload()
    await connected(page)
    await page.waitForTimeout(500)
    await expect(resume(page)).toHaveCount(0)
    expect(await ordersOf(page, headers, lost)).toHaveLength(1)
  })
  await page.unroute("**/api/orders")
  await test.step("a lost answer is retried before live updates arrive", async () => {
    const again = "Ivo " + info.project.name
    // Without the live list, only the repeated submission can settle it.
    await page.route("**/api/queue", async route => {
      const response = await route.fetch()
      const queue = await response.json()
      await route.fulfill({ json: { ...queue, orders: queue.orders.filter((order: RestaurantOrder) => order.customer !== again) } })
    })
    dialog = await begin(page, headers, again)
    let sent = 0
    await page.route("**/api/orders", async route => {
      if (route.request().method() !== "POST" || sent++) return route.continue()
      await route.fetch()
      await route.abort()
    })
    await submit(dialog)
    await tap(button(dialog, "Tentar novamente"))
    await expect(dialog).toHaveCount(0)
    expect(sent).toBe(2)
    expect(await ordersOf(page, headers, again)).toHaveLength(1)
  })
})

test("Signing out keeps the draft for its employee only", async ({ page }, info) => {
  const headers = await signIn(page)
  const roles = await (await page.request.get("/api/manager", { headers })).json()
  const login = "turno-" + info.project.name
  const added = await page.request.post("/api/manager", { headers, data: { action: "add", login,
    roleId: roles.roles.find((role: { name: string }) => role.name === "Atendente").id } })
  expect(added.ok(), await added.text()).toBe(true)
  const { secret } = await added.json()
  const dialog = await begin(page, headers, "Gil " + info.project.name)
  await tap(button(dialog, "Fechar"))
  async function change(user: string, password: string) {
    await tap(page.getByRole("button", { name: /▼|gerente|turno-/ }).first())
    await tap(button(page, "Sair"))
    await page.getByLabel("Usuário").fill(user)
    await page.getByLabel("Senha", { exact: true }).fill(password)
    await tap(button(page, "Entrar"))
    await tap(page.getByRole("navigation", { name: "Telas disponíveis" }).getByRole("button", { name: "Pedidos", exact: true }))
    await connected(page)
    await page.waitForTimeout(500)
  }
  await change(login, secret)
  await expect(button(page, "Novo pedido")).toBeVisible()
  await expect(page.getByText("Pedido não finalizado")).toHaveCount(0)
  await change(session.login, session.secret)
  await tap(resume(page))
  await expect(dialog.getByText(/Gil/).first()).toBeVisible()
})

test("A menu published meanwhile is checked when the order comes back", async ({ page }, info) => {
  const headers = await signIn(page)
  const dialog = await begin(page, headers, "Eva " + info.project.name)
  if (await button(dialog, "Cardápio").isVisible()) await tap(button(dialog, "Cardápio"))
  await dialog.getByLabel("Buscar produto").fill("X-egg")
  await tap(dialog.getByRole("button", { name: /^Adicionar X-egg/ }).first())
  await expect.poll(async () => (await drafts(page, headers))[0]?.items).toBe(2)
  // The server's own menu stays as it is for the other tests.
  await page.route("**/api/menu", async route => {
    const menu = await (await route.fetch()).json()
    await route.fulfill({ json: { ...menu, items: menu.items.map((item: MenuItem) => item.name === "X-duplo" ? { ...item, base: item.base + 2 }
      : /^X-egg/i.test(item.name) ? { ...item, availability: "soldOut" } : item) } })
  })
  await page.reload()
  await connected(page)
  await tap(resume(page))
  const notice = dialog.getByRole("alert").filter({ hasText: "Pedido recuperado" })
  await expect(notice).toContainText(/Indisponível, ficou de fora: 1× X-egg/i)
  await expect(dialog.getByText(/^Confira · Preço: R\$/)).toBeVisible()
  await page.screenshot({ path: info.outputPath("changed.png") })
})

test("Each tab has its own order", async ({ page, context }, info) => {
  const headers = await signIn(page)
  const [one, two] = ["Um " + info.project.name, "Dois " + info.project.name]
  await begin(page, headers, one)
  const second = await context.newPage()
  await second.addInitScript(values => { for (const [key, value] of Object.entries(values)) localStorage.setItem(key, value) },
    { "primos-device-token-v1": headers.authorization.slice(7), "primos-staff": headers["x-staff-session"] })
  await second.goto("/")
  await connected(second)
  await second.waitForTimeout(500)
  // An order open in another tab is not offered here.
  await expect(second.getByText("Pedido não finalizado")).toHaveCount(0)
  await begin(second, headers, two)
  expect(await drafts(page, headers)).toHaveLength(2)
  // Closing the first tab leaves its order to the one still open.
  await page.close({ runBeforeUnload: false })
  await second.bringToFront()
  await tap(button(second.getByRole("dialog"), "Fechar"))
  await second.evaluate(() => document.dispatchEvent(new Event("visibilitychange")))
  const other = second.getByRole("button", { name: new RegExp("^Continuar pedido · " + one) })
  await tap(other)
  const dialog = second.getByRole("dialog")
  await expect(dialog.getByText(new RegExp(one)).first()).toBeVisible()
  await tap(button(dialog, "Fechar"))
  // The order that was on screen waits as a draft.
  await expect(second.getByRole("button", { name: new RegExp("^Continuar pedido · " + two) })).toBeVisible()
  expect(await drafts(second, headers)).toHaveLength(2)

  // A tab that hears nothing from the others takes the order over; the first one lets go at its next change.
  const third = await context.newPage()
  await third.addInitScript(() => { BroadcastChannel.prototype.postMessage = () => {} })
  await third.goto("/")
  await connected(third)
  await tap(third.getByRole("button", { name: new RegExp("^Continuar pedido · " + one) }))
  await expect(third.getByRole("dialog").getByText(new RegExp(one)).first()).toBeVisible()
  await second.bringToFront()
  await tap(second.getByRole("button", { name: new RegExp("^Continuar pedido · " + one) }))
  await tap(button(dialog, "Pedido (1)"))
  await tap(button(dialog, "Adicionar à fila"))
  await expect(second.getByText("O pedido foi aberto em outra aba.")).toBeVisible()
  expect(await ordersOf(second, headers, one)).toHaveLength(0)
  await third.bringToFront()
  await submit(third.getByRole("dialog"))
  await expect(third.getByRole("dialog")).toHaveCount(0)
  expect(await ordersOf(third, headers, one)).toHaveLength(1)
})
