import { expect, test, type Browser, type Locator, type Page, type TestInfo } from "@playwright/test"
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
      changes: { "#carne-hamburguer": "2", "-Cebola": "remove", "+Bacon": "1" }, notes: "Bem passado" }] } })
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
      await tap(button(dialog, "Cebola"))
      await tap(button(dialog, "Mais 1 · Bacon"))
      await page.screenshot({ path: info.outputPath("customise.png") })
      await tap(button(dialog, "Mais 1 · Cheddar"))
    })
    expect(lines[0].changes).toEqual({ "#carne-hamburguer": "2", "-Cebola": "remove", "+Bacon": "1", "+Cheddar": "1" })
  })

  await test.step("two similar burgers", async () => {
    const { lines } = await order(7, async ({ tap }) => {
      await tap(button(dialog, "Adicionar X-duplo"))
      await tap(button(dialog, "Cebola"))
      await tap(button(dialog, "Mais 1 · Bacon"))
      await tap(button(dialog, "Duplicar X-duplo"))
      await tap(button(dialog, "Mais 1 · Ovo"))
      await page.screenshot({ path: info.outputPath("duplicate.png") })
    })
    expect(lines.map(line => line.changes)).toEqual([{ "#carne-hamburguer": "2", "-Cebola": "remove", "+Bacon": "1" }, { "#carne-hamburguer": "2", "-Cebola": "remove", "+Bacon": "1", "+Ovo": "1" }])
  })

  await test.step("a half-and-half pizza", async () => {
    const { lines } = await order(7, async ({ tap }) => {
      const pizza = button(dialog, "Adicionar Pizza Gigante 45cm · Meio a meio")
      if (!await pizza.isVisible()) await tap(button(dialog, "Pizzas"))
      await tap(pizza)
      await tap(dialog.getByRole("group", { name: "1ª metade" }).getByRole("button", { name: /^Calabresa(?! com)/ }))
      await page.screenshot({ path: info.outputPath("flavours.png") })
      await tap(dialog.getByRole("group", { name: "2ª metade" }).getByRole("button", { name: /^Portuguesa/ }))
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
  await expect(dialog.getByText("Sem cebola", { exact: true })).toBeVisible()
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
  await page.keyboard.type("cach")
  await page.keyboard.press("Enter")
  await expect(dialog.getByRole("group", { name: "Recheio" }).getByRole("button").first()).toBeFocused()
  await page.keyboard.press("Enter")
  await page.keyboard.press("/")
  await expect(search).toBeFocused()
  await page.keyboard.type("coca")
  await page.keyboard.press("Enter")
  await expect(button(dialog, "Duplicar Lata")).toBeVisible()
  const order = await saved(page, () => page.keyboard.press("Control+Enter"))
  expect(order.lines.map(line => line.name)).toEqual(["X-duplo", "Cachorro quente (20cm)", "Lata"])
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

test("A can is added with its flavour in one tap, each flavour on its own line", async ({ page, hasTouch }, info) => {
  const headers = await signIn(page), phone = info.project.name === "phone", can = await product(page, headers, "Lata")
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click()
  // One flavour ran out on this screen.
  await page.route("**/api/menu", async route => {
    if (route.request().method() !== "GET") return route.continue()
    const menu = await (await route.fetch()).json()
    await route.fulfill({ json: { ...menu, items: menu.items.map((item: MenuItem) => item.name !== "Lata" ? item
      : { ...item, groups: item.groups.map(g => ({ ...g, options: g.options.map(o => o.label === "Pepsi" ? { ...o, stockOut: true } : o) })) }) } })
  })
  await page.reload()
  const dialog = page.getByRole("dialog")
  await tap(button(page, "Novo pedido"))
  await tap(button(dialog, "Bebidas"))
  await expect(button(dialog, "Adicionar Lata · Pepsi")).toBeDisabled()
  for (const size of [{ width: 740, height: 360 }, { width: 768, height: 1024 }, { width: 1024, height: 768 }, { width: 1280, height: 800 }, { width: 320, height: 568 }, { width: 375, height: 720 }]) {
    await page.setViewportSize(size)
    expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
    expect(await dialog.getByRole("button").evaluateAll(all => all.map(b => ({ name: b.getAttribute("aria-label") ?? b.textContent, box: b.getBoundingClientRect() }))
      .filter(({ box }) => box.width && (box.width < 48 || box.height < 48)).map(({ name }) => name))).toEqual([])
    await page.screenshot({ path: info.outputPath(`drinks-${size.width}x${size.height}.png`), animations: "disabled" })
  }
  if (!phone) await page.setViewportSize({ width: 1280, height: 800 })
  const more = async () => { if (phone) await tap(button(dialog, "Cardápio")) }
  await tap(button(dialog, "Adicionar Lata · Coca"))
  await more()
  // Products keep their places while the order grows.
  const place = await button(dialog, "Adicionar Lata · Sprite").boundingBox()
  await tap(button(dialog, "Adicionar mais um Lata · Coca"))
  await more()
  expect(await button(dialog, "Adicionar Lata · Sprite").boundingBox()).toEqual(place)
  await tap(button(dialog, "Adicionar Lata · Sprite"))
  // The channel's own price, on the card and in the order.
  await tap(button(dialog, "Dados"))
  await tap(button(dialog, "iFood"))
  await tap(button(dialog, "Pedido (3)"))
  const order = await saved(page, () => tap(button(dialog, "Adicionar à fila")))
  expect(order.lines.map(({ name, quantity, changes }) => [name, quantity, changes])).toEqual([["Lata", 2, { Sabor: "Coca" }], ["Lata", 1, { Sabor: "Sprite" }]])
  expect(order.total).toBe(3 * (can.prices.iFood ?? can.base))
})

test("One unit is taken out of three, changed and put back to standard", async ({ page, hasTouch }, info) => {
  await signIn(page)
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click()
  const dialog = page.getByRole("dialog"), line = (nth: number) => dialog.getByRole("button", { name: /^X-duplo\s*R\$/ }).nth(nth)
  await tap(button(page, "Novo pedido"))
  await tap(button(dialog, "Adicionar X-duplo"))
  await expect(button(dialog, "Separar 1 X-duplo"), "nothing to take apart").toHaveCount(0)
  await expect(button(dialog, "Voltar ao padrão"), "nothing changed").toHaveCount(0)
  const onion = button(dialog, "Cebola"), below = async () => (await onion.boundingBox())!.y - (await button(dialog, "Aumentar X-duplo").boundingBox())!.y, before = await below()
  await tap(button(dialog, "Aumentar X-duplo"))
  await tap(button(dialog, "Aumentar X-duplo"))
  expect(await below(), "the shortcuts appear without moving the options").toBe(before)
  await tap(button(dialog, "Separar 1 X-duplo"))
  await expect(line(0)).toHaveAttribute("aria-expanded", "false")
  await tap(onion)
  await tap(button(dialog, "Mais 1 · Bacon"))
  await dialog.getByLabel("Observação · X-duplo").fill("Bem passado")
  await page.screenshot({ path: info.outputPath("split.png"), animations: "disabled" })
  await tap(button(dialog, "Voltar ao padrão"))
  await expect(onion).toHaveAttribute("aria-pressed", "false")
  await expect(dialog.getByLabel("Observação · X-duplo")).toHaveValue("")
  await expect(dialog.getByText("X-duplo voltou ao padrão")).toBeVisible()
  // A slip of the finger costs one tap.
  await tap(button(dialog, "Desfazer"))
  await expect(onion).toHaveAttribute("aria-pressed", "true")
  await expect(dialog.getByLabel("Observação · X-duplo")).toHaveValue("Bem passado")
  await expect(dialog.getByText("X-duplo voltou ao padrão")).toHaveCount(0)
  // The same for an item removed whole.
  await tap(button(dialog, "Remover X-duplo").nth(1))
  await expect(dialog.getByText("X-duplo removido")).toBeVisible()
  await tap(button(dialog, "Desfazer"))
  const { lines } = await saved(page, () => tap(button(dialog, "Adicionar à fila")))
  expect(lines.map(({ quantity, changes, notes }) => [quantity, changes, notes])).toEqual([[2, { "#carne-hamburguer": "2" }, undefined],
    [1, { "#carne-hamburguer": "2", "-Cebola": "remove", "+Bacon": "1" }, "Bem passado"]])
})

test("Desfazer never brings back a unit that was already taken apart, and pizzas of two flavours stay on their own", async ({ page, hasTouch }, info) => {
  await signIn(page)
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click(), phone = info.project.name === "phone"
  const dialog = page.getByRole("dialog"), more = async () => { if (phone) await tap(button(dialog, "Cardápio")) }
  await tap(button(page, "Novo pedido"))
  await tap(button(dialog, "Sanduíches"))
  await tap(button(dialog, "Adicionar X-duplo"))
  for (const name of ["Aumentar X-duplo", "Aumentar X-duplo", "Cebola", "Voltar ao padrão"]) await tap(button(dialog, name))
  await expect(button(dialog, "Desfazer")).toBeVisible()
  await tap(button(dialog, "Separar 1 X-duplo"))
  await expect(button(dialog, "Desfazer"), "the item is not what it was").toHaveCount(0)
  await more()
  // Two cans, one of them of another flavour.
  await tap(button(dialog, "Bebidas"))
  await tap(button(dialog, "Adicionar Lata · Coca"))
  await tap(button(dialog, "Aumentar Lata"))
  await tap(button(dialog, "Separar 1 Lata"))
  await tap(dialog.getByRole("group", { name: "Sabor" }).getByRole("button", { name: "Sprite" }))
  await more()
  await tap(button(dialog, "Pizzas"))
  const flavour = (group: string, name: RegExp) => dialog.getByRole("group", { name: group, exact: true }).getByRole("button", { name })
  await tap(button(dialog, "Adicionar Pizza Gigante 45cm · Meio a meio"))
  await more()
  await tap(button(dialog, "Adicionar Pizza Média 30cm · Meio a meio"))
  await more()
  // A whole one is another item, though the first still waits for its flavours.
  await tap(button(dialog, "Adicionar Pizza Gigante 45cm"))
  await tap(flavour("Sabor", /^Portuguesa/))
  for (const name of [/^Pizza Gigante 45cm\s*A partir/, /^Pizza Média 30cm\s*A partir/]) {
    await tap(dialog.getByRole("button", { name }).first())
    await tap(flavour("1ª metade", /^Calabresa(?! com)/))
    await tap(flavour("2ª metade", /^Atum/))
  }
  const { lines } = await saved(page, () => tap(button(dialog, "Adicionar à fila")))
  const halves = { "1ª metade": "Calabresa", "2ª metade": "Atum" }
  expect(lines.map(l => [l.name, l.quantity])).toEqual([["X-duplo", 2], ["X-duplo", 1], ["Lata", 1], ["Lata", 1], ["Pizza Gigante 45cm", 1], ["Pizza Média 30cm", 1], ["Pizza Gigante 45cm", 1]])
  expect(lines.slice(2).map(l => l.changes)).toMatchObject([{ Sabor: "Coca" }, { Sabor: "Sprite" }, halves, halves, { "1ª metade": "Portuguesa", "2ª metade": "Portuguesa" }])
})

test("Hurried taps change nothing by accident and send one order", async ({ page, hasTouch }) => {
  await signIn(page)
  const dialog = page.getByRole("dialog"), tap = (target: Locator) => hasTouch ? target.tap() : target.click()
  await tap(button(page, "Novo pedido"))
  await button(dialog, "Adicionar X-tudo").scrollIntoViewIfNeeded()
  const box = (await button(dialog, "Adicionar X-tudo").boundingBox())!, x = box.x + box.width / 2, y = box.y + box.height / 2
  if (hasTouch) { await page.touchscreen.tap(x, y); await page.touchscreen.tap(x, y) } else await page.mouse.dblclick(x, y)
  const posts: string[] = []
  page.on("request", request => { if (request.method() === "POST" && request.url().endsWith("/api/orders")) posts.push(request.url()) })
  // Behind a phone's menu is the order: the second tap must not reach what appeared there. Beside it, it is one more.
  const order = await saved(page, () => button(dialog, "Adicionar à fila").evaluate((element: HTMLElement) => { element.click(); element.click(); element.click() }))
  expect(order.lines.map(({ name, quantity, changes }) => [name, quantity, changes])).toEqual([["X-tudo", hasTouch ? 1 : 2, { "#carne-hamburguer": "1" }]])
  await expect(dialog).toHaveCount(0)
  expect(posts).toHaveLength(1)
})

test("People who share a phone say who they are before any order is offered, and the usual one is there", async ({ page, hasTouch }, info) => {
  const headers = await signIn(page), number = info.project.name === "phone" ? "21977773002" : "21977773001"
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click()
  const first = await returning(page, headers, number, "Eva Fictícia " + info.project.name)
  const other = await page.request.post("/api/customers", { headers, data: { action: "save", profile: { shared: true, name: "Davi Fictício " + info.project.name, phone: number, addresses: [] } } })
  expect(other.ok(), await other.text()).toBe(true)
  // The burger again, then two other orders on top of it.
  const again = async (changes: Record<string, string>) => {
    const burger = await product(page, headers, "X-duplo"), extra = burger.extras.find(e => "+" + e.label in changes)
    const { customer } = await (await page.request.post("/api/customers", { headers, data: { action: "phone", phone: number } })).json()
    const answer = await page.request.post("/api/orders", { headers, data: { ...session.draft, id: randomUUID(), menuVersion: await menuVersion(page, headers), customer: customer.name, customerId: customer.id, customerVersion: customer.version,
      source: "Phone", orderType: "Delivery", delivery: { phone: number, address: "Rua Fictícia, 10", reference: "Portão azul", fee: "0.00", minutes: 30, collection: "pix", tendered: "" }, total: burger.base + (extra?.price ?? 0),
      lines: [{ id: randomUUID(), productId: burger.id, name: burger.name, quantity: 1, stations: ["Grill"], changes: { "#carne-hamburguer": "2", ...changes }, ...("+Bacon" in changes ? { notes: "Bem passado" } : {}) }] } })
    expect(answer.status(), await answer.text()).toBe(201)
    return answer.json() as Promise<RestaurantOrder>
  }
  expect(first.customerId).toBeDefined()
  const usual = await again({ "-Cebola": "remove", "+Bacon": "1" })
  await again({ "-Tomate": "remove" })
  await again({ "-Milho": "remove" })
  await button(page, "Entregas").click()
  await tap(button(page, "Nova entrega"))
  const dialog = page.getByRole("dialog"), phoneField = dialog.getByLabel(/^Telefone/)
  if (!hasTouch) await expect(phoneField, "a delivery begins with the phone").toBeFocused()
  await phoneField.fill(number)
  const who = dialog.getByRole("group", { name: "Quem está pedindo?" })
  await expect(who.getByRole("button")).toHaveCount(2)
  await page.waitForTimeout(500)
  await expect(dialog.getByRole("button", { name: /^Repetir pedido/ })).toHaveCount(0)
  await tap(who.getByRole("button", { name: /^Eva/ }))
  await expect(dialog.getByRole("button", { name: /^Repetir pedido/ })).toHaveCount(3)
  const card = button(dialog, "Repetir pedido #" + usual.number)
  await expect(card).toContainText("pedido 2 vezes")
  await expect(card).toContainText("Sem cebola")
  await page.screenshot({ path: info.outputPath("usual.png"), animations: "disabled" })
  await tap(card)
  // The profile had already filled its first address: it stays, and the difference is said aloud.
  await expect(dialog.getByText("Endereço diferente do pedido anterior: Rua Fictícia, 99")).toBeVisible()
})

test("A search forgives plurals and misspelling, and 2x adds two", async ({ page, hasTouch }, info) => {
  await signIn(page)
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click()
  const dialog = page.getByRole("dialog"), search = dialog.getByLabel("Buscar produto"), phone = info.project.name === "phone"
  await tap(button(page, "Novo pedido"))
  await search.fill("chedar")
  await expect(button(dialog, "Adicionar Duplo cheddar")).toBeVisible()
  await search.fill("2x coca")
  await expect(dialog.getByText("+ Adicionar 2")).toHaveCount(2)
  if (phone) await tap(button(dialog, "Adicionar Lata · Coca"))
  else {
    await search.press("Enter")
    await expect(search).toHaveValue("")
    // Two products are as close to this: Enter waits for somebody to look.
    await search.fill("batatta")
    await expect(dialog.getByRole("button", { name: /^Adicionar .*Batata/i }).first()).toBeVisible()
    await search.press("Enter")
    await expect(search).toHaveValue("batatta")
    await search.press("Escape")
  }
  const { lines } = await saved(page, () => tap(button(dialog, "Adicionar à fila")))
  expect(lines.map(({ name, quantity, changes }) => [name, quantity, changes])).toEqual([["Lata", 2, { Sabor: "Coca" }]])
})

/** Dedicates a new browser to the Caixa or Delivery and signs the manager in there. */
async function dedicated(page: Page, browser: Browser, info: TestInfo, tap: (target: Locator) => Promise<void>, assignment: "Cashier" | "Delivery") {
  const headers = await (async () => {
    const { deviceToken, token } = await (await page.request.post("/api/session", { data: { login: session.login, secret: session.secret } })).json()
    return { authorization: "Bearer " + deviceToken, "x-staff-session": token }
  })()
  const answer = await page.request.post("/api/device/dedicate", { headers, data: { deviceName: assignment + " " + info.project.name, assignment } })
  expect(answer.ok()).toBe(true)
  const { viewport, isMobile, hasTouch, baseURL } = info.project.use
  const context = await browser.newContext({ viewport, isMobile, hasTouch, baseURL }), desk = await context.newPage()
  await desk.addInitScript(token => localStorage.setItem("primos-device-token-v1", token), (await answer.json()).token)
  await desk.goto("/")
  await desk.getByLabel("Usuário").fill(session.login)
  await desk.getByLabel("Senha", { exact: true }).fill(session.secret)
  await tap(button(desk, "Entrar"))
  return desk
}
const refusal = "Esta tela ou função não permite esta operação."

test("A dedicated Caixa repeats an earlier order and shows Pedidos", async ({ page, browser, hasTouch }, info) => {
  const number = info.project.name === "phone" ? "21977772006" : "21977772005", name = "Caio Fictício " + info.project.name
  const headers = await signIn(page), before = await returning(page, headers, number, name)
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click()
  const desk = await dedicated(page, browser, info, tap, "Cashier"), dialog = desk.getByRole("dialog").last()
  await tap(button(desk, "Novo pedido"))
  await tap(button(dialog, "Dados"))
  await expect(dialog.getByRole("group", { name: "Tipo" }).getByRole("button")).toHaveText(["Agora", "Levar", "Entrega"])
  await desk.screenshot({ path: info.outputPath("types.png") })
  await tap(button(dialog, "Buscar cliente"))
  await dialog.getByLabel("Buscar por nome ou telefone").fill(number)
  await tap(dialog.getByRole("button", { name: new RegExp(name) }))
  const repeat = button(dialog, "Repetir pedido #" + before.number)
  await expect(repeat).toBeVisible()
  await expect(dialog.getByText("Carregando pedidos…")).toHaveCount(0)
  await expect(dialog.getByText(refusal)).toHaveCount(0)
  await desk.screenshot({ path: info.outputPath("history.png") })
  // The order came by phone; here it becomes a counter order, the only kind this screen may send.
  await tap(repeat)
  await expect(dialog.getByText("Repetido do #" + before.number)).toBeVisible()
  await expect(dialog.getByText(/Balcão · Entrega/)).toBeVisible()
  await tap(button(dialog, "Fechar"))

  await tap(button(desk, "Pedidos"))
  await expect(desk.getByRole("heading", { name: "Pedidos", exact: true })).toBeVisible()
  await desk.getByLabel("Buscar pedido").fill(before.number)
  await expect(button(desk, "Detalhes do pedido " + before.number)).toBeVisible()
  await expect(button(desk, "Pedidos")).toHaveAttribute("aria-pressed", "true")
  await expect(button(desk, "Caixa")).toHaveAttribute("aria-pressed", "false")
  await desk.screenshot({ path: info.outputPath("orders.png"), animations: "disabled" })
  await tap(button(desk, "Histórico"))
  await tap(button(desk, "Ontem"))
  await expect(desk.getByText("Nenhum pedido concluído.")).toBeVisible()
  await tap(button(desk, "Todos os dias"))
  await desk.getByLabel("Buscar pedido").fill("ninguém com este nome")
  await expect(desk.getByText("Nenhum pedido encontrado.")).toBeVisible()
  await tap(button(desk, "Caixa"))
  await expect(desk.getByRole("heading", { name: "Pedidos", exact: true })).toHaveCount(0)
  await expect(desk.getByText(refusal)).toHaveCount(0)
  await desk.context().close()
})

test("A dedicated Delivery screen shows only delivery orders in Pedidos", async ({ page, browser, hasTouch }, info) => {
  const number = info.project.name === "phone" ? "21977772008" : "21977772007"
  const headers = await signIn(page), mine = await returning(page, headers, number, "Duda Fictícia " + info.project.name)
  const burger = await product(page, headers, "X-duplo")
  const answer = await page.request.post("/api/orders", { headers, data: { ...session.draft, id: randomUUID(), menuVersion: await menuVersion(page, headers),
    customer: "Balcão " + info.project.name, source: "Counter", orderType: "Pickup", total: burger.base,
    lines: [{ id: randomUUID(), productId: burger.id, name: burger.name, quantity: 1, stations: ["Grill"], changes: { "#carne-hamburguer": "2" }, notes: "" }] } })
  expect(answer.status()).toBe(201)
  const other = await answer.json() as RestaurantOrder
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click()
  const desk = await dedicated(page, browser, info, tap, "Delivery")
  await tap(button(desk, "Pedidos"))
  await expect(button(desk, "Detalhes do pedido " + mine.number)).toBeAttached()
  await expect(button(desk, "Detalhes do pedido " + other.number)).toHaveCount(0)
  await desk.screenshot({ path: info.outputPath("delivery-orders.png"), animations: "disabled" })
  await tap(button(desk, "Histórico"))
  await tap(button(desk, "Ontem"))
  await expect(desk.getByText("Nenhum pedido concluído.")).toBeVisible()
  await tap(button(desk, "Voltar à fila"))
  await tap(button(desk, "Entregas"))
  await expect(button(desk, "Nova entrega")).toBeVisible()
  await expect(desk.getByText(refusal)).toHaveCount(0)
  await desk.context().close()
})

test("A dedicated Caixa completes ready counter orders from Pedidos", async ({ page, browser, hasTouch }, info) => {
  const headers = await signIn(page), burger = await product(page, headers, "X-duplo")
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click()
  const read = async (id: string) => (await (await page.request.get("/api/orders", { headers })).json() as RestaurantOrder[]).find(o => o.id === id)!
  async function ready(name: string) {
    const answer = await page.request.post("/api/orders", { headers, data: { ...session.draft, id: randomUUID(), menuVersion: await menuVersion(page, headers),
      customer: name + " " + info.project.name, source: "Counter", orderType: "Pickup", total: burger.base,
      lines: [{ id: randomUUID(), productId: burger.id, name: burger.name, quantity: 1, stations: ["Grill"], changes: { "#carne-hamburguer": "2" }, notes: "" }] } })
    expect(answer.status()).toBe(201)
    const order = await answer.json() as RestaurantOrder
    for (const { station } of [...order.stationTasks].sort((a, b) => Number(a.station === "Packing") - Number(b.station === "Packing"))) for (const status of ["preparing", "ready"])
      expect((await page.request.patch(`/api/orders/${order.id}/stations/${station}`, { headers, data: { status, revision: 0 } })).status()).toBe(200)
    return order
  }
  const first = await ready("Receber"), second = await ready("Pago")
  const desk = await dedicated(page, browser, info, tap, "Cashier"), dialog = desk.getByRole("dialog")
  const row = (order: RestaurantOrder) => desk.getByRole("article").filter({ has: desk.getByRole("heading", { name: new RegExp("^#" + order.number + "\\b") }) })

  await tap(button(desk, "Pedidos"))
  await tap(button(row(first), "Receber e finalizar"))
  await tap(button(dialog, "Pix"))
  await tap(button(dialog, /^Registrar Pix e finalizar · R\$/))
  await expect(desk.getByText("Pagamento registrado e pedido finalizado · #" + first.number)).toBeVisible()
  await expect(desk.getByRole("heading", { name: "Pedidos", exact: true })).toBeVisible()
  await expect(row(first)).toHaveCount(0)
  expect(await read(first.id)).toMatchObject({ status: "completed", paid: true })

  // Paid in the Caixa itself, the order stays in Pedidos until it is handed over.
  await tap(button(desk, "Caixa"))
  await desk.getByLabel("Buscar por número ou nome").fill(second.number)
  await tap(desk.getByRole("button", { name: new RegExp("#" + second.number) }))
  await tap(button(dialog, "Pix"))
  await tap(button(dialog, /^Registrar Pix · R\$/))
  await expect.poll(async () => (await read(second.id)).paid).toBe(true)
  await tap(button(desk, "Pedidos"))
  const finish = button(row(second), "Finalizar pedido")
  expect((await finish.boundingBox())!.height).toBeGreaterThanOrEqual(48)
  await desk.screenshot({ path: info.outputPath("finish.png"), animations: "disabled" })
  await tap(finish)
  await expect(row(second)).toHaveCount(0)
  expect((await read(second.id)).status).toBe("completed")
  await expect(desk.getByText(refusal)).toHaveCount(0)
  await desk.context().close()
})
