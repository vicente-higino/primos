import { expect, test, type Locator, type Page } from "@playwright/test"
import type { MenuItem } from "../../src/catalog"
import type { RestaurantOrder } from "../../src/domain"
import { openView } from "../management"
import { signIn } from "./session"

// A flavour with its own price in iFood: typed in Grupos, then an order whose channel changes. Mouse and touch.
const pizza = "Pizza Família 40cm"
const button = (scope: Page | Locator, name: string | RegExp) => scope.getByRole("button", { name, exact: true })
const money = (value: number) => value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }).replace(/\s/g, " ")

test("a flavour costs more in one channel, and the order follows its channel", async ({ page, hasTouch }, info) => {
  test.setTimeout(60_000)
  const headers = await signIn(page), tap = (target: Locator) => hasTouch ? target.tap() : target.click()
  const menu = async () => await (await page.request.get("/api/menu", { headers })).json() as { version: number; items: MenuItem[] }
  const flavours = async () => (await menu()).items.find(i => i.name === pizza)!.groups.find(g => g.halves)!.options
  const start = await menu(), item = start.items.find(i => i.name === pizza)!, group = item.groups.find(g => g.halves)!, at = (label: string) => group.options.findIndex(o => o.label === label)
  // Apart from the other sizes, at one price for every channel.
  const alone = { ...item, groups: item.groups.map(g => g !== group ? g : { label: g.label, halves: true, options: g.options.map(({ id: _, prices: _p, ...o }) => o) }) }
  expect((await page.request.post("/api/menu", { headers, data: { version: start.version, product: alone } })).ok()).toBe(true)
  const shot = async (name: string) => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.screenshot({ path: info.outputPath(name + ".png") })
  }
  try {
    await openView(page, "Cardápio", tap)
    await tap(button(page, "Grupos"))
    await tap(button(page, `Editar grupo ${group.label} de ${pizza}`))
    const editor = page.getByRole("dialog", { name: /Editar grupo/ })
    await tap(button(editor, "Preços por canal"))
    await tap(editor.getByRole("group", { name: "Mostrar preços de" }).getByRole("button", { name: "iFood" }))
    const price = editor.getByLabel(`Preço da opção ${at("Calabresa") + 1} · iFood`, { exact: true })
    await expect(price).toHaveValue("")
    await expect(price).toHaveAttribute("placeholder", /26,00/)
    await price.fill("35.5")
    await shot("channel")
    // Two more at once, 10% over the normal price.
    await tap(button(editor, "Selecionar"))
    await tap(editor.getByRole("checkbox", { name: /^Portuguesa/ }))
    await tap(editor.getByRole("checkbox", { name: /^Atum/ }))
    await tap(button(editor, "Alterar"))
    const bulk = page.getByRole("dialog", { name: "Alterar 2 opções" })
    await tap(bulk.getByRole("group", { name: "Preço · iFood" }).getByRole("button", { name: "Percentual" }))
    await bulk.getByLabel("Percentual (%)").fill("10")
    await shot("bulk")
    await tap(button(bulk, "Aplicar"))
    await expect(editor.getByLabel(`Preço da opção ${at("Portuguesa") + 1} · iFood`, { exact: true })).toHaveValue("31.35")
    await expect(editor.getByRole("group", { name: "Mostrar preços de" }).getByRole("button", { name: /^iFood/ })).toContainText("3 próprios")
    for (const each of await editor.getByRole("button").all()) if (await each.isVisible()) expect((await each.boundingBox())!.height, await each.innerText()).toBeGreaterThanOrEqual(47.5)
    // The normal prices are as they were.
    await tap(button(editor, "Normal"))
    await expect(editor.getByLabel(`Preço da opção ${at("Calabresa") + 1}`, { exact: true })).toHaveValue("26")
    await tap(button(editor, "Publicar alterações"))
    await expect(editor).toHaveCount(0)
    const saved = await flavours()
    expect(saved.flatMap(o => o.prices ? [[o.label, o.price, o.prices]] : [])).toEqual([["Calabresa", 26, { iFood: 35.5 }], ["Portuguesa", 28.5, { iFood: 31.35 }], ["Atum", 26.5, { iFood: 29.15 }]])
    await expect(page.getByText(/Preços por canal/).first()).toBeVisible()

    // On a slow computer the new prices could reach this screen with the order already open, which then asks to update it.
    await page.reload()
    await openView(page, "Pedidos", tap)
    await tap(button(page, "Novo pedido"))
    const dialog = page.getByRole("dialog", { name: "Novo pedido" })
    await dialog.getByRole("searchbox").first().fill("família")
    await tap(button(dialog, "Adicionar " + pizza))
    await tap(dialog.getByRole("button", { name: /^Calabresa(?! com)/ }))
    const normal = item.base + 52, ifood = item.base + 71
    await expect(dialog.getByText(money(normal)).filter({ visible: true }).first()).toBeVisible()
    await tap(button(dialog, "Dados"))
    const channel = dialog.getByRole("group", { name: "Canal" })
    await tap(channel.getByRole("button", { name: "iFood" }))
    await expect(dialog.getByText(money(ifood)).filter({ visible: true }).first()).toBeVisible()
    await shot("order-ifood")
    await tap(channel.getByRole("button", { name: "Telefone" }))
    await expect(dialog.getByText(money(normal)).filter({ visible: true }).first()).toBeVisible()
    await expect(dialog.getByText(money(ifood)).filter({ visible: true })).toHaveCount(0)
    await tap(channel.getByRole("button", { name: "iFood" }))
    await tap(button(dialog, "Ver pedido"))
    await shot("order-items")
    const answer = page.waitForResponse(r => r.url().endsWith("/api/orders") && r.request().method() === "POST")
    await tap(button(dialog, "Adicionar à fila"))
    expect((await answer).status()).toBe(201)
    const order = await (await answer).json() as RestaurantOrder
    expect([order.source, order.total]).toEqual(["iFood", ifood])
  } finally {
    // Other tests sell this pizza.
    const { version, items } = await menu()
    expect((await page.request.post("/api/menu", { headers, data: { version, product: { ...items.find(i => i.name === pizza)!, groups: item.groups } } })).ok()).toBe(true)
  }
})
