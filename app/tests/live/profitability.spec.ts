import { randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import { expect, test, type Locator, type Page } from "@playwright/test"
import type { Menu } from "../../src/catalog"
import type { RestaurantOrder } from "../../src/domain"
import type { Inventory } from "../../src/stock"
import { openView } from "../management"
import { session, signIn } from "./session"

const fits = async (page: Page, where: string) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), where + " scrolls sideways").toBe(true)

test("a product is found, understood and tried at another price without changing anything", async ({ page, hasTouch }, info) => {
  test.setTimeout(90_000)
  const headers = await signIn(page), tap = (loc: Locator) => hasTouch ? loc.tap() : loc.click(), tag = info.project.name, name = "Xis lucro " + tag, errors: string[] = []
  page.on("pageerror", error => errors.push(error.message))
  const read = async <T>(path: string): Promise<T> => (await page.request.get(path, { headers })).json()
  const post = async (path: string, data: object) => { const r = await page.request.post(path, { headers, data }); expect(r.ok(), path + " " + await r.text()).toBe(true); return r.json() }
  const button = (label: string | RegExp) => page.getByRole("button", { name: label, exact: typeof label === "string" }).first()

  // R$ 30 to sell, R$ 12 to make: 100 g of meat at R$ 0,10 and one roll. The add-on costs more than it charges.
  const start = await read<Menu>("/api/menu"), station = start.items.find(i => i.station !== "Packing")!.station, part = (what: string, amount: number, unit: string) => ({ name: `${what} ${tag}`, amount, unit, station })
  await post("/api/menu", { version: start.version, product: { name, category: "Lucro", station, availability: "active", minutes: null, base: 30, prices: { iFood: 36 }, parts: [part("Carne", 100, "g"), part("Pão", 1, "un")], groups: [], extras: [{ label: "Queijo caro", price: 1, parts: [part("Pão", 1, "un")] }], limit: 2, removable: [] } })
  const { catalog } = await read<Inventory>("/api/inventory")
  for (const [what, cost, quantity] of [["Carne", "0,10", "9000"], ["Pão", "2", "90"]]) await post("/api/inventory", { requestId: randomUUID(), action: "opening", id: catalog.find(i => i.name === `${what} ${tag}`)!.id, quantity, minimum: "0", cost })
  const menu = await read<Menu>("/api/menu"), product = menu.items.find(i => i.name === name)!, now = new Date().toISOString()
  const order: RestaurantOrder = await post("/api/orders", { ...session.draft, id: randomUUID(), menuVersion: menu.version, createdAt: now, promisedAt: now, orderType: "Dine in", source: "Counter", total: 120, lines: [{ id: randomUUID(), productId: product.id, name, quantity: 4, stations: [station], changes: {} }] })
  for (const status of ["preparing", "ready"]) expect((await page.request.patch(`/api/orders/${order.id}/stations/${station}`, { headers, data: { status, revision: 0 } })).ok()).toBe(true)
  await post("/api/cash", { action: "pay", requestId: randomUUID(), shiftId: 1, orderId: order.id, method: "pix", expectedDueCents: 12000 })

  await openView(page, "Financeiro", tap)
  await tap(page.getByRole("group", { name: "Áreas do Financeiro" }).getByRole("button", { name: "Resultados" }))
  await tap(button("Rentabilidade"))
  const attention = page.getByRole("region", { name: "Precisam de atenção" })
  await expect(attention.getByRole("button", { name: /^Queijo caro.*cobra R\$ 1,00, custa R\$ 2,00/ }).first()).toBeVisible()
  await fits(page, "atenção")
  await page.screenshot({ path: info.outputPath("atencao.png"), fullPage: true })

  await tap(button("Produtos"))
  await tap(page.getByText("Filtros", { exact: true }))
  await page.getByLabel("Buscar produto").fill(name)
  const list = page.getByRole("region", { name: "Produtos", exact: true }), item = list.getByRole("listitem").filter({ hasText: name })
  await expect(item).toContainText("R$ 72,00")
  await expect(item).toContainText("60%")
  const download = page.waitForEvent("download")
  await tap(page.getByRole("link", { name: "Baixar CSV" }))
  const csv = readFileSync(await (await download).path(), "utf8").split("\r\n")
  expect(csv[1].split(";").slice(0, 11).join(";")).toBe(`${name};4;0;120;0;0;120;48;0;72;60`)
  expect(csv.join("\n")).toContain("Não é lucro líquido")
  await tap(list.getByRole("button", { name }))

  const past = page.getByRole("region", { name: "Vendas do período" })
  for (const text of ["R$ 120,00", "R$ 48,00", "R$ 72,00", "60%", "Carne " + tag, "R$ 100,00/kg", "83,3%"]) await expect(past).toContainText(text)
  await expect(page.getByRole("heading", { name: "Receita e preço de hoje" })).toBeVisible()
  const writes: string[] = []
  page.on("request", request => { if (request.method() !== "GET" && !request.url().endsWith("/api/presence")) writes.push(request.url()) })
  await tap(button("Simular preço"))
  const trial = page.getByRole("region", { name: "Simular preço de " + name }), price = trial.getByLabel("Novo preço (R$)"), target = trial.getByLabel("Margem desejada (%)")
  await price.fill("33")
  await target.fill("60")
  await trial.getByLabel("Unidades por mês").fill("320")
  for (const text of ["63,6%", "+R$ 3,00", "R$ 5.760,00", "R$ 6.720,00", "+R$ 960,00", "45 unidades"]) await expect(trial).toContainText(text)
  await tap(trial.getByRole("button", { name: "Usar" }))
  await expect(price).toHaveValue("30,00")
  await target.fill("100")
  await expect(trial).toContainText("Nenhum preço chega a 100")
  await price.fill("-5")
  await expect(price).toHaveAttribute("aria-invalid", "true")
  await expect(trial).toContainText("Confira os valores marcados")
  await price.fill("20")
  await tap(trial.getByText(/^Mudar ingredientes/))
  await trial.getByLabel(`Custo de Carne ${tag} por kg`).fill("")
  await expect(trial).toContainText("Falta o custo de Carne " + tag)
  await trial.getByLabel(`Custo de Carne ${tag} por kg`).fill("50")
  await expect(trial).toContainText("R$ 7,00")
  for (const b of await trial.getByRole("button").all()) expect((await b.boundingBox())!.height, await b.innerText()).toBeGreaterThanOrEqual(48)
  for (const size of info.project.name === "desktop" ? [[1366, 768], [1024, 640]] : [[390, 844], [844, 390], [768, 1024]]) { await page.setViewportSize({ width: size[0], height: size[1] }); await fits(page, size.join("x")) }
  await page.screenshot({ path: info.outputPath("simulador.png"), fullPage: true })
  await tap(trial.getByRole("button", { name: "Recomeçar" }))
  await expect(price).toHaveValue("30,00")
  await expect(target).toHaveValue("")
  // The channel's own price, at the same cost.
  await tap(page.getByRole("group", { name: "Preço", exact: true }).getByRole("button", { name: "iFood" }))
  await expect(page.getByRole("region", { name: "Receita e preço de hoje" })).toContainText("R$ 36,00")
  expect(writes).toEqual([])
  expect((await read<Menu>("/api/menu")).version).toBe(menu.version)
  // The menu editor opens on this product.
  await tap(page.getByRole("button", { name: "Abrir no Cardápio" }))
  await expect(page.getByRole("dialog")).toContainText("Publicar alterações")
  await expect(page.getByRole("dialog").locator(`input[value="${name}"]`).first()).toBeVisible()
  expect(errors).toEqual([])
})

test("the iFood commission is registered once and comes off its sales, its price and the simulator", async ({ page, hasTouch }, info) => {
  test.setTimeout(90_000)
  const headers = await signIn(page), tap = (loc: Locator) => hasTouch ? loc.tap() : loc.click(), tag = info.project.name, name = "Xis comissão " + tag, errors: string[] = []
  page.on("pageerror", error => errors.push(error.message))
  const read = async <T>(path: string): Promise<T> => (await page.request.get(path, { headers })).json()
  const post = async (path: string, data: object) => { const r = await page.request.post(path, { headers, data }); expect(r.ok(), path + " " + await r.text()).toBe(true); return r.json() }
  const button = (label: string) => page.getByRole("button", { name: label, exact: true }).first()
  const start = await read<Menu>("/api/menu"), station = start.items.find(i => i.station !== "Packing")!.station
  await post("/api/menu", { version: start.version, product: { name, category: "Lucro", station, availability: "active", minutes: null, base: 40, prices: {}, parts: [{ name: "Pão comissão " + tag, amount: 1, unit: "un", station }], groups: [], extras: [], limit: 0, removable: [] } })
  const { catalog } = await read<Inventory>("/api/inventory")
  await post("/api/inventory", { requestId: randomUUID(), action: "opening", id: catalog.find(i => i.name === "Pão comissão " + tag)!.id, quantity: "90", minimum: "0", cost: "2" })
  const menu = await read<Menu>("/api/menu"), product = menu.items.find(i => i.name === name)!, now = new Date().toISOString()
  const order: RestaurantOrder = await post("/api/orders", { ...session.draft, id: randomUUID(), menuVersion: menu.version, createdAt: now, promisedAt: now, orderType: "Dine in", source: "iFood", total: 80, lines: [{ id: randomUUID(), productId: product.id, name, quantity: 2, stations: [station], changes: {} }] })
  await post("/api/cash", { action: "pay", requestId: randomUUID(), shiftId: 1, orderId: order.id, method: "pix", expectedDueCents: 8000 })
  // Each project has a rate of its own, since the same one twice is refused.
  const rate = 10 + (tag.length % 7) + (hasTouch ? .5 : 0), typed = String(rate).replace(".", ","), money = (value: number) => "R$ " + value.toFixed(2).replace(".", ",")

  await openView(page, "Financeiro", tap)
  const areas = page.getByRole("group", { name: "Áreas do Financeiro" })
  await tap(areas.getByRole("button", { name: "Fechamento" }))
  await tap(button("Configurações"))
  await tap(button("Comissão do iFood"))
  const save = button("Salvar comissão"), field = page.getByLabel("Comissão do iFood (%)")
  await field.fill("61")
  await expect(field).toHaveAttribute("aria-invalid", "true")
  await field.fill(typed)
  await expect(save).toBeDisabled()
  await tap(page.getByRole("group", { name: "Cobrada sobre" }).getByRole("button", { name: "Só os itens" }))
  await tap(save)
  await expect(page.getByRole("list", { name: "Comissões cadastradas" }).getByRole("listitem").first()).toContainText(new RegExp(`^${typed}%.*Em vigor`))
  await fits(page, "comissão")
  expect((await save.boundingBox())!.height).toBeGreaterThanOrEqual(48)
  await page.screenshot({ path: info.outputPath("comissao.png"), fullPage: true })

  await tap(areas.getByRole("button", { name: "Resultados" }))
  await tap(button("Rentabilidade"))
  await tap(button("Canais e pedidos"))
  await expect(page.getByRole("region", { name: "Produtos por canal" }).last()).toContainText("Após comissão")
  await fits(page, "canais")
  await page.screenshot({ path: info.outputPath("canais.png"), fullPage: true })
  await tap(button("Produtos"))
  await tap(page.getByText("Filtros", { exact: true }))
  await page.getByLabel("Buscar produto").fill(name)
  await tap(page.getByRole("region", { name: "Produtos", exact: true }).getByRole("button", { name }))
  const kept = 80 * rate / 100
  for (const text of [money(kept), money(76 - kept)]) await expect(page.getByRole("region", { name: "Canais do produto" })).toContainText(text)
  await tap(page.getByRole("group", { name: "Preço", exact: true }).getByRole("button", { name: "iFood" }))
  await expect(page.getByRole("region", { name: "Receita e preço de hoje" })).toContainText(money(38 - 40 * rate / 100))
  await tap(button("Simular preço"))
  const trial = page.getByRole("region", { name: "Simular preço de " + name })
  await tap(trial.getByText(/^Outras despesas/).first())
  await expect(trial.getByLabel("Parte do preço (%)")).toHaveValue(typed)
  await expect(trial).toContainText(money(38 - 40 * rate / 100))
  await fits(page, "produto")
  await page.screenshot({ path: info.outputPath("simulador-ifood.png"), fullPage: true })
  expect(errors).toEqual([])
})
