import { expect, test, type Locator, type Page } from "@playwright/test"
import { randomUUID } from "node:crypto"
import type { MenuItem } from "../../src/catalog"
import type { RestaurantOrder } from "../../src/domain"
import { menuVersion, session, signIn } from "./session"

// Novo pedido: how many taps each common order takes, and what the operator sees on the way.
test.use({ actionTimeout: 5000 })

const button = (scope: Page | Locator, name: string | RegExp) => scope.getByRole("button", { name, exact: true })
type Headers = Record<string, string>

/** Counts every tap. Typing is not counted. */
function counter(hasTouch: boolean) {
  let taps = 0
  return {
    tap: async (target: Locator) => { taps++; await (hasTouch ? target.tap() : target.click()) },
    get taps() { return taps },
  }
}

async function product(page: Page, headers: Headers, name: string): Promise<MenuItem> {
  const menu = await (await page.request.get("/api/menu", { headers })).json()
  return menu.items.find((item: MenuItem) => item.name === name)
}

/** The order a submit saved, as the server answered. */
async function saved(page: Page, submit: () => Promise<void>): Promise<RestaurantOrder> {
  const response = page.waitForResponse(r => r.url().endsWith("/api/orders") && r.request().method() === "POST")
  await submit()
  expect((await response).status()).toBe(201)
  return (await response).json()
}

async function returning(page: Page, headers: Headers, phone: string, name: string) {
  const customer = await (await page.request.post("/api/customers", { headers, data: { action: "save", profile: { name, phone,
    addresses: [{ label: "Trabalho", address: "Rua Fictícia, 99", reference: "" }, { label: "Casa", address: "Rua Fictícia, 10", reference: "Portão azul" }] } } })).json()
  const burger = await product(page, headers, "X-duplo")
  const bacon = burger.extras.find(extra => extra.label === "Bacon")!
  const response = await page.request.post("/api/orders", { headers, data: { ...session.draft, id: randomUUID(), menuVersion: await menuVersion(page, headers),
    customer: customer.name, customerId: customer.id, customerVersion: customer.version, source: "Phone", orderType: "Delivery",
    delivery: { phone, address: "Rua Fictícia, 10", reference: "Portão azul", fee: "0.00", minutes: 30, collection: "pix", tendered: "" },
    total: burger.base + bacon.price, lines: [{ id: randomUUID(), productId: burger.id, name: burger.name, quantity: 1, stations: ["Grill"],
      changes: { "-Cebola crua": "remove", "+Bacon": "1" }, notes: "Bem passado" }] } })
  expect(response.status()).toBe(201)
  return await response.json() as RestaurantOrder
}

// A request still being answered here when a test ends would fail the test.
test.afterEach(({ context }) => Promise.all(context.pages().map(page => page.unrouteAll({ behavior: "ignoreErrors" }))))

test("Common orders take few taps", async ({ page, hasTouch }, info) => {
  const headers = await signIn(page)
  const phone = info.project.name === "phone"
  const dialog = page.getByRole("dialog")
  async function order(limit: number, choose: (count: ReturnType<typeof counter>) => Promise<void>) {
    const count = counter(hasTouch)
    await count.tap(button(page, "Novo pedido"))
    await choose(count)
    const result = await saved(page, () => count.tap(button(dialog, "Adicionar à fila")))
    await expect(dialog).toHaveCount(0)
    console.log(`COUNT ${info.project.name} | limit ${limit} | ${count.taps}`)
    expect(count.taps).toBeLessThanOrEqual(limit)
    return result
  }

  await test.step("a simple burger", () => order(3, async ({ tap }) => tap(button(dialog, "Adicionar X-duplo"))))

  await test.step("a burger with changes", async () => {
    const { lines } = await order(6, async ({ tap }) => {
      await tap(button(dialog, "Adicionar X-duplo"))
      await tap(button(dialog, "Cebola crua"))
      await tap(button(dialog, "Mais 1 · Bacon"))
      await page.screenshot({ path: info.outputPath("customise.png") })
      await tap(button(dialog, "Mais 1 · Cheddar"))
    })
    expect(lines[0].changes).toEqual({ "-Cebola crua": "remove", "+Bacon": "1", "+Cheddar": "1" })
  })

  await test.step("two similar burgers", async () => {
    const { lines } = await order(7, async ({ tap }) => {
      await tap(button(dialog, "Adicionar X-duplo"))
      await tap(button(dialog, "Cebola crua"))
      await tap(button(dialog, "Mais 1 · Bacon"))
      await tap(button(dialog, "Duplicar X-duplo"))
      await tap(button(dialog, "Mais 1 · Ovo"))
      await page.screenshot({ path: info.outputPath("duplicate.png") })
    })
    expect(lines.map(line => line.changes)).toEqual([{ "-Cebola crua": "remove", "+Bacon": "1" }, { "-Cebola crua": "remove", "+Bacon": "1", "+Ovo": "1" }])
  })

  await test.step("a half-and-half pizza", async () => {
    const { lines } = await order(8, async ({ tap }) => {
      const pizza = button(dialog, "Adicionar Pizza Gigante 45cm")
      if (!await pizza.isVisible()) await tap(button(dialog, "Pizzas"))
      await tap(pizza)
      await tap(button(dialog, "Meio a meio"))
      await tap(dialog.getByRole("group", { name: "1ª metade" }).getByRole("button", { name: /^Calabresa(?! com)/ }))
      await page.screenshot({ path: info.outputPath("flavours.png") })
      await tap(dialog.getByRole("group", { name: "2ª metade" }).getByRole("button", { name: /^Portuguesa/ }))
      await tap(dialog.getByRole("button", { name: /^Sem refrigerante/ }))
    })
    expect(lines[0].changes).toMatchObject({ "1ª metade": "Calabresa", "2ª metade": "Portuguesa" })
  })

  await test.step("a returning delivery customer", async () => {
    const number = phone ? "21977771002" : "21977771001"
    const before = await returning(page, headers, number, "Ana Fictícia " + info.project.name)
    await button(page, "Entregas").click()
    const count = counter(hasTouch)
    await count.tap(button(page, "Nova entrega"))
    // About what a phone has left with the on-screen keyboard open.
    if (phone) await page.setViewportSize({ width: 375, height: 420 })
    await dialog.getByLabel(/^Telefone/).fill(number)
    const repeat = button(dialog, "Repetir pedido #" + before.number)
    await expect(repeat).toBeInViewport({ ratio: 1 })
    expect((await repeat.boundingBox())!.height).toBeGreaterThanOrEqual(48)
    await page.screenshot({ path: info.outputPath("repeat-offer.png") })
    await count.tap(repeat)
    // The address of that order, not the profile's first one.
    await expect(dialog.getByText("Entrega em Rua Fictícia, 10")).toBeVisible()
    await expect(dialog.getByText("Obs. · Bem passado")).toBeVisible()
    await page.screenshot({ path: info.outputPath("repeated.png") })
    await count.tap(button(dialog, "Continuar"))
    await count.tap(dialog.getByRole("button", { name: /^Pix/ }))
    const again = await saved(page, () => count.tap(button(dialog, "Adicionar à fila")))
    console.log(`COUNT ${info.project.name} | repeat | ${count.taps}`)
    expect(count.taps).toBeLessThanOrEqual(5)
    expect(again).toMatchObject({ customerId: before.customerId, orderType: "Delivery", source: "Phone",
      delivery: { address: "Rua Fictícia, 10", reference: "Portão azul" } })
    expect(again.lines[0]).toMatchObject({ changes: before.lines[0].changes, notes: "Bem passado" })
  })
})

test("A repeated order shows what changed and can be edited before sending", async ({ page, hasTouch }, info) => {
  const headers = await signIn(page)
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click()
  const number = info.project.name === "phone" ? "21977771004" : "21977771003"
  const before = await returning(page, headers, number, "Beto Fictício " + info.project.name)
  // Answer the screen with a menu where the add-on is gone and the price went up. The server's own menu stays as it is.
  await page.route("**/api/menu", async route => {
    if (route.request().method() !== "GET") return route.continue()
    const menu = await (await route.fetch()).json()
    await route.fulfill({ json: { ...menu, items: menu.items.map((item: MenuItem) => item.name !== "X-duplo" ? item
      : { ...item, base: item.base + 2, extras: item.extras.filter(extra => extra.label !== "Bacon") }) } })
  })
  await page.reload()
  const dialog = page.getByRole("dialog")
  await tap(button(page, "Buscar cliente"))
  await dialog.getByLabel("Buscar por nome ou telefone").fill(number)
  await tap(dialog.getByRole("button", { name: /Beto Fictício/ }))
  await tap(button(dialog, "Repetir pedido #" + before.number))
  await expect(page.getByRole("heading", { name: "Novo pedido" })).toBeAttached()
  await expect(dialog.getByText("Confira · Saiu do cardápio: + Bacon")).toBeVisible()
  await expect(dialog.getByText("1 item com opções para conferir")).toBeVisible()
  await expect(dialog.getByText("Sem cebola crua", { exact: true })).toBeVisible()
  // The address that order went to, though another comes first in the profile.
  await expect(dialog.getByText("Entrega em Rua Fictícia, 10")).toBeVisible()
  await page.screenshot({ path: info.outputPath("changed.png") })
  // Choosing something else on the line settles it.
  await tap(dialog.getByRole("button", { name: /^X-duplo/ }))
  await tap(button(dialog, "Mais 1 · Cheddar"))
  await expect(dialog.getByText(/^Confira ·/)).toHaveCount(0)
  await tap(button(dialog, "Dispensar aviso"))
  await expect(dialog.getByText("Repetido do #" + before.number)).toHaveCount(0)

  // The unfinished order waits while the operator looks at another screen.
  await tap(button(dialog, "Fechar"))
  await tap(button(page, "Cozinha"))
  await tap(button(page, "Pedidos"))
  await tap(button(page, "Continuar pedido"))
  await expect(dialog.getByText("+ 1× Cheddar")).toBeVisible()
  // A second repeat asks before replacing it.
  await tap(button(dialog, "Dados"))
  await tap(button(dialog, "Repetir pedido #" + before.number))
  await expect(page.getByText("Ao continuar, o rascunho atual será substituído.")).toBeVisible()
  await tap(button(page, "Voltar"))
  await tap(button(dialog, "Pedido (1)"))
  await expect(dialog.getByText("+ 1× Cheddar")).toBeVisible()
})

test("Pagar is the main button and saves the order into the Caixa", async ({ page, hasTouch }, info) => {
  await signIn(page)
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click()
  const dialog = page.getByRole("dialog")
  await tap(button(page, "Novo pedido"))
  await tap(button(dialog, "Adicionar X-duplo"))
  await expect(button(dialog, "Adicionar à fila")).toHaveAccessibleDescription("Falta pagar")
  await expect(button(dialog, "Pagar")).toHaveCSS("background-color", "rgb(25, 98, 68)")
  await page.screenshot({ path: info.outputPath("pay.png") })
  const order = await saved(page, () => tap(button(dialog, "Pagar")))
  await expect(page.getByRole("heading", { level: 1, name: "Caixa" })).toBeVisible()
  await expect(page.getByText("#" + order.number).first()).toBeVisible()
  await page.screenshot({ path: info.outputPath("paying.png") })
})

test("Search and categories stay in reach and controls are large enough", async ({ page, hasTouch }, info) => {
  await signIn(page)
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click()
  await tap(button(page, "Novo pedido"))
  const dialog = page.getByRole("dialog")
  const menu = dialog.getByRole("region", { name: "Cardápio" })
  const search = dialog.getByLabel("Buscar produto")
  await page.screenshot({ path: info.outputPath("menu.png") })
  await menu.evaluate(element => element.scrollTo({ top: element.scrollHeight }))
  await expect(search).toBeInViewport({ ratio: 1 })
  await page.screenshot({ path: info.outputPath("menu-scrolled.png") })
  await tap(button(dialog, "Bebidas"))
  await expect(button(dialog, "Adicionar Guaravita")).toBeInViewport({ ratio: 1 })
  await search.fill("coca")
  await page.screenshot({ path: info.outputPath("search.png") })
  await tap(button(dialog, "Adicionar Lata · Coca"))
  await tap(button(dialog, "Duplicar Lata"))
  const small = await dialog.getByRole("button").evaluateAll(buttons => buttons.map(b => ({ name: b.getAttribute("aria-label") ?? b.textContent, box: b.getBoundingClientRect() }))
    .filter(({ box }) => box.width && (box.width < 48 || box.height < 48)).map(({ name }) => name))
  expect(small).toEqual([])
  // Landscape and an open on-screen keyboard: the total and the main action stay visible.
  for (const size of [{ width: 740, height: 360 }, { width: 375, height: 420 }, { width: 768, height: 1024 }]) {
    await page.setViewportSize(size)
    await expect(button(dialog, "Adicionar à fila")).toBeInViewport({ ratio: 1 })
    expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
    await page.screenshot({ path: info.outputPath(`cart-${size.width}x${size.height}.png`) })
  }
})

test("An order can be keyed in without the mouse", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "keyboards belong to the cashier screen")
  await signIn(page)
  await button(page, "Novo pedido").focus()
  await page.keyboard.press("Enter")
  const dialog = page.getByRole("dialog")
  const search = dialog.getByLabel("Buscar produto")
  await expect(search).toBeFocused()
  await page.keyboard.type("xd")
  await page.screenshot({ path: info.outputPath("keyboard.png") })
  await page.keyboard.press("Enter")
  await expect(button(dialog, "Duplicar X-duplo")).toBeVisible()
  await expect(search).toBeFocused()
  await expect(search).toHaveValue("")
  // Escape clears the search first; the order stays open.
  await page.keyboard.type("batata")
  await page.keyboard.press("Escape")
  await expect(search).toHaveValue("")
  await expect(dialog).toBeVisible()
  // A product with a required choice moves on to it instead.
  await page.keyboard.type("bat gr")
  await page.keyboard.press("Enter")
  await expect(dialog.getByRole("group", { name: "Cobertura" }).getByRole("button").first()).toBeFocused()
  await page.keyboard.press("Enter")
  await page.keyboard.press("/")
  await expect(search).toBeFocused()
  await page.keyboard.type("coca")
  await page.keyboard.press("Enter")
  await expect(button(dialog, "Duplicar Lata")).toBeVisible()
  const order = await saved(page, () => page.keyboard.press("Control+Enter"))
  expect(order.lines.map(line => line.name)).toEqual(["X-duplo", "Batata grande 465g", "Lata"])
  // The main button is Pagar, so the Caixa opens on the order.
  await expect(page.getByRole("heading", { level: 1, name: "Caixa" })).toBeVisible()
})

test("A linked customer's order can be repeated from Histórico with today's profile", async ({ page, hasTouch }, info) => {
  const headers = await signIn(page)
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click()
  const before = await returning(page, headers, info.project.name === "phone" ? "21977771006" : "21977771005", "Caio Fictício " + info.project.name)
  const { delivery } = (await (await page.request.get("/api/orders", { headers })).json()).find((order: RestaurantOrder) => order.id === before.id)
  const canceled = await page.request.post("/api/corrections", { headers, data: { action: "cancel", orderId: before.id, status: "new",
    revision: before.revision ?? 0, paymentId: null, deliveryVersion: delivery.version, reason: "Teste fictício", confirmed: true } })
  expect(canceled.ok(), await canceled.text()).toBe(true)
  await tap(button(page, "Histórico"))
  const row = page.getByRole("article").filter({ hasText: "#" + before.number })
  await tap(row.getByRole("button", { name: /Detalhes/ }))
  await tap(button(page.getByRole("dialog"), "Repetir pedido"))
  const dialog = page.getByRole("dialog")
  await expect(dialog.getByText("Repetido do #" + before.number)).toBeVisible()
  await expect(dialog.getByText("Entrega em Rua Fictícia, 10")).toBeVisible()
  await tap(button(dialog, "Dados"))
  await expect(button(dialog, "Trocar cliente")).toBeVisible()
  await expect(dialog.getByLabel("Nome ou identificação")).toHaveValue(before.customer)
})
