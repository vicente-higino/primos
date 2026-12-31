import { expect, test, type Locator, type Page } from "@playwright/test"
import { randomUUID } from "node:crypto"
import { initialChoices, prepare } from "../../src/recipes"
import type { MenuItem } from "../../src/catalog"
import type { RestaurantOrder } from "../../src/domain"
import { session, signIn } from "./session"

// Combinations in Novo pedido: taps with and without them, and what the operator sees when something changed.
test.use({ actionTimeout: 5000 })
test.describe.configure({ mode: "serial" })
const button = (scope: Page | Locator, name: string | RegExp) => scope.getByRole("button", { name, exact: true })
type Headers = Record<string, string>
const menu = async (page: Page, headers: Headers) => await (await page.request.get("/api/menu", { headers })).json() as { version: number; items: MenuItem[] }

function counter(hasTouch: boolean) {
  let taps = 0
  return { tap: async (target: Locator) => { taps++; await (hasTouch ? target.tap() : target.click()) }, get taps() { return taps } }
}
async function unpinAll(page: Page, headers: Headers) {
  const { shortcuts } = await (await page.request.get("/api/menu/frequent", { headers })).json()
  for (const { id } of shortcuts) if (id) expect((await page.request.post("/api/menu/shortcuts", { headers, data: { action: "remove", id } })).ok()).toBe(true)
}
async function comboFor(page: Page, headers: Headers) {
  const { version, items } = await menu(page, headers)
  const id = (name: string) => items.find(item => item.name === name)!.id
  if (items.some(item => item.name === "Combo fictício")) return
  const response = await page.request.post("/api/menu", { headers, data: { version, product: { name: "Combo fictício", category: "Combos", station: "Packing",
    availability: "active", minutes: null, base: 30, prices: {}, parts: [], components: [{ productId: id("X-duplo"), quantity: 1 }, { productId: id("Lata"), quantity: 1 }] } } })
  expect(response.ok(), await response.text()).toBe(true)
}
/** One order of each product, so they lead Mais pedidos and every manual step starts on the first page. */
async function makeFrequent(page: Page, headers: Headers, names: string[], extra: Record<string, string> = {}) {
  const { version, items } = await menu(page, headers)
  for (const name of names) {
    const item = items.find(item => item.name === name)!
    const changes = { ...initialChoices(item, items), ...(name === "Pizza Média 30cm" ? { "1ª metade": "Portuguesa", "2ª metade": "Portuguesa" } : {}) }
    const child = items.find(item => item.name === "Lata")!
    const flavour = { [(name === "Combo fictício" ? "@" + child.id + ":" : "") + child.groups[0].label]: child.groups[0].options.at(-1)!.label }
    if (name === "Lata" || name === "Combo fictício") Object.assign(changes, flavour)
    Object.assign(changes, extra)
    const { price, stations } = prepare(item, changes, false, items)
    const response = await page.request.post("/api/orders", { headers, data: { ...session.draft, id: randomUUID(), menuVersion: version, total: price,
      lines: [{ id: randomUUID(), productId: item.id, name, quantity: 1, stations, changes }] } })
    expect(response.ok(), await response.text()).toBe(true)
  }
}
/** Novo pedido freezes its first page when it opens, so wait for it to be read. */
async function reload(page: Page) {
  // Closing Novo pedido takes a step back in the browser history. A reload during that step is aborted.
  await expect(page.getByRole("dialog", { name: "Novo pedido" })).toHaveCount(0)
  await page.waitForFunction(() => !history.state?.overlays?.length)
  // Listen only once the new page took over: an answer to the old one is cut off by the reload and never finishes.
  await page.reload({ waitUntil: "commit" })
  await (await page.waitForResponse("**/api/menu/frequent")).finished()
}
async function send(page: Page, tap: () => Promise<void>): Promise<RestaurantOrder> {
  const answer = page.waitForResponse(r => r.url().endsWith("/api/orders") && r.request().method() === "POST")
  await tap()
  expect((await answer).status()).toBe(201)
  return (await answer).json()
}

// A request still being answered here when a test ends would fail the test.
test.afterEach(({ context }) => Promise.all(context.pages().map(page => page.unrouteAll({ behavior: "ignoreErrors" }))))

test("a pinned combination takes fewer taps and sends the same order", async ({ page, hasTouch }, info) => {
  test.setTimeout(90_000)
  const headers = await signIn(page)
  await unpinAll(page, headers)
  await comboFor(page, headers)
  await makeFrequent(page, headers, ["X-duplo", "Batata pequena 145g", "Lata", "Pizza Média 30cm", "Combo fictício"])
  const phone = info.project.name === "phone"
  const dialog = page.getByRole("dialog", { name: "Novo pedido" })
  const cases: { name: string; choose: (tap: (target: Locator) => Promise<void>) => Promise<void>; note?: string }[] = [
    { name: "Burger, batata e lata", note: "Bem passado", choose: async tap => {
      await tap(button(dialog, "Adicionar X-duplo"))
      await tap(button(dialog, "Cebola"))
      await tap(button(dialog, "Mais 1 · Bacon"))
      await dialog.getByLabel("Observação · X-duplo").fill("Bem passado")
      if (phone) await tap(button(dialog, "+ Mais itens"))
      await tap(button(dialog, "Adicionar Batata pequena 145g"))
      if (phone) await tap(button(dialog, "+ Mais itens"))
      await tap(button(dialog, "Adicionar Lata"))
      await tap(dialog.getByRole("button", { name: /^Coca/ }).first())
    } },
    { name: "Combo sem cebola", choose: async tap => {
      await tap(button(dialog, "Adicionar Combo fictício"))
      await tap(button(dialog, "Cebola"))
      await tap(dialog.getByRole("button", { name: /^Coca/ }).first())
    } },
    { name: "Pizza de calabresa", choose: async tap => {
      await tap(button(dialog, "Adicionar Pizza Média 30cm"))
      await tap(dialog.getByRole("button", { name: /^Calabresa(?! com)/ }))
    } },
  ]
  for (const { name, choose, note } of cases) {
    const before = counter(hasTouch)
    await reload(page)
    await before.tap(button(page, "Novo pedido"))
    await expect(button(dialog, "Mais pedidos")).toHaveAttribute("aria-pressed", "true")
    await choose(before.tap)
    await expect(button(dialog, "Completar item")).toHaveCount(0)
    await (hasTouch ? button(dialog, "Fixar combinação").tap() : button(dialog, "Fixar combinação").click())
    const pin = page.getByRole("dialog", { name: "Fixar combinação" })
    await pin.getByLabel("Nome").fill(name)
    if (note) await page.screenshot({ path: info.outputPath("pin.png") })
    await button(pin, "Fixar").click()
    await expect(pin).toHaveCount(0)
    const byHand = await send(page, () => before.tap(button(dialog, "Adicionar à fila")))

    const after = counter(hasTouch)
    await expect(dialog).toHaveCount(0)
    await after.tap(button(page, "Novo pedido"))
    const card = dialog.getByRole("button", { name: new RegExp("^" + name) })
    await expect(card).toContainText(byHand.total.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }).replace(/\s/g, " "))
    await page.screenshot({ path: info.outputPath("cards-" + cases.findIndex(c => c.name === name) + ".png") })
    await after.tap(card)
    await expect(button(dialog, "Adicionar à fila")).toBeEnabled()
    await page.screenshot({ path: info.outputPath("added.png") })
    const pinned = await send(page, () => after.tap(button(dialog, "Adicionar à fila")))
    console.log(`COUNT ${info.project.name} | ${name} | ${before.taps} -> ${after.taps}`)
    expect(after.taps).toBe(3)
    expect(before.taps).toBeGreaterThan(after.taps)
    const content = (order: RestaurantOrder) => order.lines.map(({ name, quantity, changes, notes, stations }) => ({ name, quantity, changes, notes, stations }))
    expect(content(pinned)).toEqual(content(byHand))
    expect(pinned.total).toBe(byHand.total)
    expect(pinned.stationTasks.map(task => task.station)).toEqual(byHand.stationTasks.map(task => task.station))
    if (note) expect(pinned.lines[0].notes).toBe(note)
  }
})

test("an added combination can be changed and copied item by item", async ({ page, hasTouch }, info) => {
  await signIn(page)
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click()
  const dialog = page.getByRole("dialog", { name: "Novo pedido" })
  await tap(button(page, "Novo pedido"))
  await tap(dialog.getByRole("button", { name: /^Burger, batata e lata/ }))
  await expect(dialog.getByText("Obs. · Bem passado")).toBeVisible()
  await tap(button(dialog, "Duplicar X-duplo"))
  await dialog.getByLabel("Observação · X-duplo").fill("Ao ponto")
  await tap(button(dialog, "Mais 1 · Ovo"))
  if (info.project.name === "phone") await tap(button(dialog, "+ Mais itens"))
  await tap(dialog.getByRole("button", { name: /^Burger, batata e lata/ }))
  await tap(button(dialog, "Remover Lata"))
  await page.screenshot({ path: info.outputPath("changed.png") })
  const { lines } = await send(page, () => tap(button(dialog, "Adicionar à fila")))
  expect(lines.map(line => [line.name, line.quantity, line.notes])).toEqual([
    ["X-duplo", 2, "Bem passado"], ["X-duplo", 1, "Ao ponto"], ["Batata pequena 145g", 2, undefined], ["Lata", 1, undefined]])
  expect(lines[1].changes).toMatchObject({ "+Bacon": "1", "+Ovo": "1", "-Cebola": "remove" })
})

test("missing items, sold-out choices and new prices show before and after adding", async ({ page, hasTouch }, info) => {
  await signIn(page)
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click()
  // The screen gets a menu with no fries, no Coca and a dearer burger. The server's own menu stays as it is.
  await page.route("**/api/menu", async route => {
    if (route.request().method() !== "GET") return route.continue()
    const body = await (await route.fetch()).json()
    const change = (items: MenuItem[]) => items.map(item => item.name === "Batata pequena 145g" ? { ...item, stockOut: true }
      : item.name === "X-duplo" ? { ...item, base: item.base + 2 }
      : item.name === "Lata" ? { ...item, groups: item.groups.map(g => ({ ...g, options: g.options.map(o => /^Coca/.test(o.label) ? { ...o, stockOut: true } : o) })) } : item)
    await route.fulfill({ json: { ...body, items: change(body.items) } })
  })
  await reload(page)
  const dialog = page.getByRole("dialog", { name: "Novo pedido" })
  await tap(button(page, "Novo pedido"))
  const card = dialog.getByRole("button", { name: /^Burger, batata e lata/ })
  await expect(card).toContainText("Indisponível: Batata pequena 145g")
  await expect(card).toContainText("Esgotado: Coca")
  await expect(card).toContainText("+ Adicionar o restante")
  await page.screenshot({ path: info.outputPath("warnings.png") })
  await tap(card)
  await expect(dialog.getByText("Confira a combinação")).toBeInViewport({ ratio: 1 })
  await expect(dialog.getByText("Indisponível, ficou de fora: Batata pequena 145g")).toBeVisible()
  await expect(dialog.getByText("Confira · Esgotado: Coca")).toBeVisible()
  await page.screenshot({ path: info.outputPath("warned.png") })
  // On a phone, a tap in the same place right after the order opens counts as a double tap on the card.
  await page.waitForTimeout(350)
  await tap(dialog.getByRole("button", { name: /^Lata/ }))
  await expect(dialog.getByRole("group", { name: "Sabor" }).getByRole("button"), "eight flavours, no list").toHaveCount(8)
  await page.screenshot({ path: info.outputPath("flavours.png") })
  await tap(dialog.getByRole("group", { name: "Sabor" }).getByRole("button", { disabled: false }).first())
  await expect(dialog.getByText(/^Confira ·/)).toHaveCount(0)
})

test("pins are organised with touch and hide while searching", async ({ page, hasTouch }, info) => {
  const headers = await signIn(page)
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click()
  const dialog = page.getByRole("dialog", { name: "Novo pedido" })
  await tap(button(page, "Novo pedido"))
  await tap(button(dialog, "Organizar"))
  const list = page.getByRole("dialog", { name: /^Combinações fixadas/ })
  await expect(button(list, "Subir Burger, batata e lata")).toBeDisabled()
  await tap(button(list, "Descer Burger, batata e lata"))
  await expect(list.getByRole("listitem").first()).toContainText("Combo sem cebola")
  await tap(button(list, "Renomear Combo sem cebola"))
  await list.getByRole("textbox", { name: "Nome" }).fill("Combo da casa")
  await tap(button(list, "Salvar nome"))
  await expect(list.getByRole("listitem").first()).toContainText("Combo da casa")
  await page.screenshot({ path: info.outputPath("organise.png") })
  for (const size of [{ width: 740, height: 360 }, { width: 375, height: 420 }, { width: 768, height: 1024 }]) {
    await page.setViewportSize(size)
    for (const scope of [list, dialog]) {
      expect(await scope.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
      expect(await scope.getByRole("button").evaluateAll(all => all.map(b => ({ name: b.textContent, box: b.getBoundingClientRect() }))
        .filter(({ box }) => box.width && (box.width < 48 || box.height < 48)).map(({ name }) => name))).toEqual([])
    }
  }
  page.once("dialog", question => question.accept())
  await tap(button(list, "Desafixar Pizza de calabresa"))
  await expect(list.getByRole("listitem")).toHaveCount(2)
  await tap(button(list, "Fechar"))
  await page.screenshot({ path: info.outputPath("landscape.png") })
  await dialog.getByLabel("Buscar produto").fill("lata")
  await expect(dialog.getByRole("heading", { name: "Combinações" })).toHaveCount(0)
  await unpinAll(page, headers)
})

test("a combination found in five orders is suggested without a pin", async ({ page, hasTouch }, info) => {
  const headers = await signIn(page)
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click()
  for (let i = 0; i < 5; i++) {
    await makeFrequent(page, headers, ["X-duplo"], { "-Tomate": "remove" })
    // The menu already adds a can with its flavour in one tap, so it takes no card.
    await makeFrequent(page, headers, ["Lata"])
  }
  await reload(page)
  const dialog = page.getByRole("dialog", { name: "Novo pedido" })
  await tap(button(page, "Novo pedido"))
  // Other scenarios share this database and can earn a suggestion of their own.
  const card = dialog.getByRole("button", { name: /X-duplo .*Sem tomate.*pedidos em 30 dias/ })
  await expect(card).toHaveCount(1)
  await expect(dialog.getByRole("button", { name: /Lata Sabor: .*pedidos em 30 dias/ })).toHaveCount(0)
  await expect(button(dialog, /^Adicionar Lata · Del Valle$/)).toBeVisible()
  await page.screenshot({ path: info.outputPath("suggested.png") })
  await tap(card)
  const { lines } = await send(page, () => tap(button(dialog, "Adicionar à fila")))
  expect(lines).toHaveLength(1)
  expect(lines[0]).toMatchObject({ name: "X-duplo", changes: { "-Tomate": "remove" } })
})
