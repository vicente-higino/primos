import { randomBytes, randomUUID } from "node:crypto"
import { mkdirSync } from "node:fs"
import { expect, test, type Page } from "@playwright/test"
import { unfold } from "../../src/store/fold"
import { isBread, isLayer, type Look } from "../../src/store/drawing"
import { initialChoices } from "../../src/recipes"
import type { Check, StoreView } from "../../src/store/model"
import { boss, press, session, signIn, staff } from "./session"
import { openSection } from "../management"

/** A customer somewhere else sends an order for pickup. */
async function customer(page: Page, name: string, phone: string) {
  const origin = test.info().project.use.baseURL!, headers = { origin, "content-type": "application/json" }, view: StoreView = await (await page.request.get(origin + "/api/store/menu")).json(), item = view.items.find(i => i.id === session.burger.id)!
  const cart = { kind: "pickup", lines: [{ id: randomUUID(), productId: item.id, quantity: 2, changes: { ...initialChoices(item, view.items), ["-" + item.removable[0]]: "remove" }, notes: "Capricha" }], codes: [], rewards: [], cashback: 0, point: null, method: "pix", slot: null }, check: Check = await (await page.request.post(origin + "/api/store/check", { headers, data: cart })).json(), token = randomBytes(32).toString("base64url")
  const reply = await page.request.post(origin + "/api/store/orders", { headers, data: { ...cart, id: randomUUID(), token, name, phone, place: null, notes: "", tenderedCents: null, expectedCents: check.totalCents, menuVersion: check.menuVersion, link: "" } })
  expect(reply.ok(), await reply.text()).toBe(true)
  return { code: (await reply.json()).code as string, track: async () => (await page.request.get(origin + "/api/store/track", { headers: { "x-order-token": token } })).json() }
}
const shots = "data/store-shots", n = (p: Page) => p.viewportSize()!.width < 600 ? "1" : "2"

test("answers requests from any screen", async ({ page }, info) => {
  mkdirSync(shots, { recursive: true })
  const tap = press(page); await signIn(page)
  const first = await customer(page, "Pedido Fictício", "2194440000" + n(page))
  // The notice reaches whoever is on another screen.
  await expect(page.getByRole("alert").filter({ hasText: /Loja online · \d+ pedido/ })).toBeVisible()
  await tap(page.getByRole("button", { name: "Ver pedidos online" }))
  const card = page.getByRole("article", { name: "Pedido online " + first.code })
  await expect(card.getByText(/^Sem /)).toBeVisible(); await expect(card.getByText("“Capricha”")).toBeVisible()
  await page.screenshot({ path: `${shots}/${info.project.name}-inbox.png`, fullPage: true })
  await tap(card.getByRole("button", { name: "+20 min" })); await tap(card.getByRole("button", { name: "Aceitar pedido" }))
  await expect(card).toBeHidden(); expect((await first.track()).state).toBe("accepted")
  const second = await customer(page, "Recusa Fictícia", "2194441000" + n(page)), other = page.getByRole("article", { name: "Pedido online " + second.code })
  await tap(other.getByRole("button", { name: "Recusar" })); const dialog = page.getByRole("dialog")
  await expect(dialog.getByRole("button", { name: "Recusar pedido" })).toBeDisabled()
  await tap(dialog.getByRole("button", { name: "Capacidade esgotada" })); await dialog.getByLabel("Nota interna").fill("Forno parado"); await tap(dialog.getByRole("button", { name: "Recusar pedido" }))
  await expect(dialog).toBeHidden(); const told = await second.track(); expect(told.state).toBe("rejected"); expect(JSON.stringify(told)).not.toContain("Forno")
  await tap(page.getByRole("button", { name: "Pausar" })); await tap(page.getByRole("dialog").getByRole("button", { name: "Só entrega" })); await tap(page.getByRole("dialog").getByRole("button", { name: "Pausar", exact: true }))
  await expect(page.getByRole("heading", { name: "Aberta agora" })).toBeVisible()
  await expect.poll(async () => (await (await page.request.get(info.project.use.baseURL + "/api/store/menu")).json()).kinds.delivery.reason).toBe("paused")
  await tap(page.getByRole("button", { name: "Retomar" })); await expect(page.getByText(/^Entrega · Pausada/)).toBeHidden()
})

test("opens an order in place and keeps finished ones in the history", async ({ page }, info) => {
  const tap = press(page); await signIn(page)
  const sent = await customer(page, "Abrir Fictício", "2194442000" + n(page))
  await tap(page.getByRole("button", { name: "Ver pedidos online" }))
  const card = page.getByRole("article", { name: "Pedido online " + sent.code })
  await tap(card.getByRole("button", { name: "Aceitar pedido" })); await expect(card).toBeHidden()
  await tap(page.getByRole("button", { name: /^Aceitos/ })); await tap(card.getByRole("button", { name: "Abrir pedido" }))
  const order = page.getByRole("dialog", { name: /^Pedido \d+$/ })
  await expect(order.getByText("Loja online · Levar")).toBeVisible(); await expect(order.getByText("Capricha")).toBeVisible()
  await page.screenshot({ path: `${shots}/${info.project.name}-opened.png` })
  await tap(order.getByRole("button", { name: "Fechar" })); await expect(page.getByRole("heading", { name: "Pedidos online", exact: true })).toBeVisible()
  await tap(card.getByRole("button", { name: "Abrir pedido" })); await tap(order.getByRole("button", { name: "Cancelar pedido" }))
  const cancel = page.getByRole("dialog"); await tap(cancel.getByRole("button", { name: "Cliente desistiu" })); await tap(cancel.getByRole("button", { name: "Confirmar cancelamento" }))
  await expect(cancel).toBeHidden(); await expect(card).toBeHidden()
  await tap(page.getByRole("button", { name: "Histórico" }))
  const row = page.getByRole("row").filter({ hasText: sent.code }); await expect(row).toContainText("Pedido cancelado")
  await page.screenshot({ path: `${shots}/${info.project.name}-history.png`, fullPage: true })
  await tap(row.getByRole("button")); const details = page.getByRole("dialog", { name: "Pedido online " + sent.code })
  await expect(details.getByText("“Capricha”")).toBeVisible(); await page.screenshot({ path: `${shots}/${info.project.name}-details.png` })
  await tap(details.getByRole("button", { name: "Abrir pedido" })); await expect(order.getByText("Cancelado").first()).toBeVisible()
  await tap(order.getByRole("button", { name: "Fechar" })); await tap(page.getByRole("button", { name: "Voltar aos pedidos" }))
  // Orders of earlier days are not in the live list and load on request.
  await page.route("**/api/queue", async route => { const reply = await route.fetch(), body = await reply.json(); await route.fulfill({ response: reply, json: { ...body, orders: body.orders.filter((o: { customer: string }) => o.customer !== "Abrir Fictício") } }) })
  await page.reload(); await tap(page.getByRole("button", { name: "Histórico" })); await tap(row.getByRole("button"))
  const searched = page.waitForResponse("**/api/orders/search"); await tap(details.getByRole("button", { name: "Abrir pedido" })); await searched
  await expect(order.getByText("Capricha")).toBeVisible(); await tap(order.getByRole("button", { name: "Fechar" })); await tap(page.getByRole("button", { name: "Voltar aos pedidos" }))
  await expect(page.getByRole("button", { name: /^Esperam resposta/ })).toBeVisible()
})

test("changes the store by draft, preview and publication", async ({ page }, info) => {
  const tap = press(page); await signIn(page); await page.goto(staff + "/#/gestao")
  await openSection(page, "Loja online", tap); await tap(page.getByRole("button", { name: "Identidade" }))
  const name = "Primos Novo " + n(page), view = async () => (await page.request.get(info.project.use.baseURL + "/api/store/menu")).json()
  await page.getByLabel("Nome da loja").fill(name); await tap(page.getByRole("button", { name: "Salvar no rascunho" })); await expect(page.getByText(/Salvo no rascunho/)).toBeVisible()
  expect((await view()).name).not.toBe(name)
  await tap(page.getByRole("button", { name: "Situação" })); await tap(page.getByRole("button", { name: "Ver prévia" }))
  await expect(page.frameLocator("iframe").getByRole("heading", { level: 1, name })).toBeVisible(); await page.screenshot({ path: `${shots}/${info.project.name}-preview.png` })
  await tap(page.getByRole("dialog").getByRole("button", { name: "Fechar" }))
  await tap(page.getByRole("button", { name: "Publicar", exact: true })); await tap(page.getByRole("dialog").getByRole("button", { name: "Publicar" }))
  await expect(page.getByText("Rascunho igual à loja")).toBeVisible(); await expect.poll(async () => (await view()).name).toBe(name)
  await page.screenshot({ path: `${shots}/${info.project.name}-status.png`, fullPage: true })
  await tap(page.getByRole("button", { name: "Voltar a esta" }).first()); await tap(page.getByRole("dialog").getByRole("button", { name: /Voltar à versão/ })); await expect.poll(async () => (await view()).name).not.toBe(name)
})

test("accepts by themselves only the orders chosen for it", async ({ page }, info) => {
  const tap = press(page); await signIn(page); await page.goto(staff + "/#/gestao"); await openSection(page, "Loja online", tap); await tap(page.getByRole("button", { name: "Venda", exact: true }))
  const store = page.getByRole("group", { name: "Pedidos da loja online" }), chat = page.getByRole("group", { name: "Pedidos iniciados no WhatsApp e finalizados na loja" }), auto = { name: "Aceitar automaticamente" }
  await expect(chat.getByRole("button", { name: "Alguém aceita cada um" })).toHaveAttribute("aria-pressed", "true")
  await tap(chat.getByRole("button", auto)); await expect(chat.getByRole("button", auto)).toHaveAttribute("aria-pressed", "true"); await expect(store.getByRole("button", auto)).toHaveAttribute("aria-pressed", "false")
  expect((await chat.getByRole("button", auto).boundingBox())!.height).toBeGreaterThanOrEqual(48)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0); await page.screenshot({ path: `${shots}/${info.project.name}-acceptance.png`, fullPage: true })
  await tap(page.getByRole("button", { name: "Salvar no rascunho" })); await expect(page.getByText(/Salvo no rascunho/)).toBeVisible()
  const manager = await boss(page), { draft, draftVersion } = await manager.get("online/store"); expect(draft.acceptance).toMatchObject({ automatic: false, fromWhatsApp: true })
  await manager.post("online/store/publish", { draftVersion, note: "" })
  // An ordinary order still waits, and by hand is offered though only the other choice is on.
  const sent = await customer(page, "Comum Fictício", "2194443000" + n(page)); expect((await sent.track()).state).toBe("submitted")
  await page.goto(staff); await tap(page.getByRole("button", { name: "Ver pedidos online" })); await expect(page.getByText("Aceite automático ligado · pedidos iniciados no WhatsApp")).toBeVisible()
  await page.screenshot({ path: `${shots}/${info.project.name}-automatic.png` })
  await tap(page.getByRole("button", { name: "Aceitar à mão por 1 hora" })); await expect(page.getByText(/^Aceite automático pausado/)).toBeVisible()
  await tap(page.getByRole("button", { name: "Voltar ao automático" })); await expect(page.getByText(/^Aceite automático ligado/)).toBeVisible()
  await tap(page.getByRole("article", { name: "Pedido online " + sent.code }).getByRole("button", { name: "Aceitar pedido" }))
  const last = await manager.get("online/store"); await manager.post("online/store/draft", { section: "sales", draftVersion: last.draftVersion, values: { acceptance: { ...last.draft.acceptance, fromWhatsApp: false } } })
  await manager.post("online/store/publish", { draftVersion: (await manager.get("online/store")).draftVersion, note: "" })
})

test("schedules a publication and chooses which slips carry a QR code", async ({ page }, info) => {
  const tap = press(page); await signIn(page); await page.goto(staff + "/#/gestao"); await openSection(page, "Loja online", tap); await tap(page.getByRole("button", { name: "Links e QR" }))
  const receipt = page.getByRole("checkbox", { name: "Comprovante de pagamento" }), was = await receipt.isChecked()
  await tap(receipt); if (!was) await expect(page.getByRole("group", { name: "O QR code abre" }).getByRole("button", { name: "Início da loja" })).toHaveAttribute("aria-pressed", "true")
  await page.screenshot({ path: `${shots}/${info.project.name}-slips.png`, fullPage: true })
  await tap(page.getByRole("button", { name: "Salvar no rascunho" })); await expect(page.getByText(/Salvo no rascunho/)).toBeVisible()
  await tap(page.getByRole("button", { name: "Ir para Situação" })); await tap(page.getByRole("button", { name: "Publicar", exact: true }))
  const dialog = page.getByRole("dialog"), confirm = dialog.getByRole("button", { name: "Programar publicação" })
  await tap(dialog.getByRole("button", { name: "Programar" })); await expect(confirm).toBeDisabled()
  await dialog.getByLabel("Data e hora").fill("2020-01-01T10:00"); await expect(confirm).toBeDisabled()
  const year = new Date(Date.now() + 40 * 86_400_000).toISOString().slice(0, 10); await dialog.getByLabel("Data e hora").fill(year + "T18:30"); await dialog.getByLabel("O que mudou (opcional)").fill("Programada")
  await page.screenshot({ path: `${shots}/${info.project.name}-schedule.png` }); await tap(confirm)
  const planned = page.getByRole("heading", { name: /^Publicação programada para .* 18:30$/ }); await expect(planned).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0); await page.screenshot({ path: `${shots}/${info.project.name}-planned.png`, fullPage: true })
  await tap(page.getByRole("button", { name: "Publicar", exact: true })); await expect(dialog.getByText(/Cancela a publicação programada/)).toBeVisible(); await tap(dialog.getByRole("button", { name: "Voltar" }))
  await tap(page.getByRole("button", { name: "Cancelar programação" })); await expect(planned).toBeHidden()
  await tap(page.getByRole("button", { name: "Descartar mudanças" })); await expect(page.getByText("Rascunho igual à loja")).toBeVisible()
})

test("sends a photo, crops it and shows it in the store", async ({ page }, info) => {
  const tap = press(page), url = info.project.use.baseURL!, manager = await boss(page), left = await manager.get("online/store"), own = left.draft.products[session.burger.id]
  // The other size may have left its photo here.
  if (own?.pictures?.length) await manager.post("online/store/draft", { section: "products", draftVersion: left.draftVersion, values: { products: { ...left.draft.products, [session.burger.id]: { ...own, pictures: [] } } } })
  await signIn(page); await page.goto(staff + "/#/gestao")
  await openSection(page, "Loja online", tap); await tap(page.getByRole("button", { name: "Produtos" }))
  await page.getByLabel("Buscar produto").fill(session.burger.name); await tap(page.getByRole("button", { name: "Editar" }).first())
  // A drawing, plainly not food: colours in bands, so the crop can be told.
  const drawing = await page.evaluate(() => { const c = document.createElement("canvas"); c.width = 1600; c.height = 1200; const g = c.getContext("2d")!; ["#444", "#777", "#aaa", "#ccc"].forEach((f, i) => { g.fillStyle = f; g.fillRect(i * 400, 0, 400, 1200) }); return c.toDataURL("image/jpeg").split(",")[1] })
  const dialog = page.getByRole("dialog").first()
  await dialog.locator('input[type="file"]').setInputFiles({ name: "faixas.jpg", mimeType: "image/jpeg", buffer: Buffer.from(drawing, "base64") })
  await tap(page.getByRole("button", { name: "Usar esta foto" })); await dialog.getByLabel("Descrição da foto, para quem não a vê").fill("Faixas de teste")
  await tap(dialog.getByRole("button", { name: "Aplicar" })); await tap(page.getByRole("button", { name: "Salvar no rascunho" })); await expect(page.getByText(/Salvo no rascunho/)).toBeVisible()
  const { draft, draftVersion } = await (await boss(page)).get("online/store"), id = draft.products[session.burger.id].pictures[0].id
  expect((await page.request.get(`${url}/api/store/images/${id}`)).status(), "a draft photo is private").toBe(404)
  await (await boss(page)).post("online/store/publish", { draftVersion, note: "Foto" })
  const file = await page.request.get(`${url}/api/store/images/${id}?w=640`); expect(file.status()).toBe(200); expect(file.headers()["content-type"]).toMatch(/image\/(webp|jpeg)/)
  await page.goto(url + "/p/" + session.burger.id); await expect(page.getByRole("img", { name: "Faixas de teste" })).toBeVisible()
  await expect.poll(() => page.getByRole("img", { name: "Faixas de teste" }).evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0)
  await page.goto(url + "/"); await page.getByRole("heading", { level: 1 }).waitFor(); await page.screenshot({ path: `${shots}/${info.project.name}-photo.png` })
})

test("changes how an ingredient and a product are drawn", async ({ page }, info) => {
  const tap = press(page), url = info.project.use.baseURL!; await signIn(page); await page.goto(staff + "/#/gestao"); await openSection(page, "Loja online", tap); await tap(page.getByRole("button", { name: "Desenhos", exact: true }))
  const view = async () => unfold(await (await page.request.get(url + "/api/store/menu")).json() as StoreView), drawn = async () => (await view()).items.find(i => i.id === session.burger.id)!.drawing!
  const name = session.burger.removable[0], before = (await drawn()).pieces.find(p => p.name === name)!, color = n(page) === "1" ? "#123456" : "#654321"
  await page.getByLabel("Buscar ingrediente").fill(name); await tap(page.getByRole("button", { name: "Editar " + name, exact: true }))
  const dialog = page.getByRole("dialog"); await tap(dialog.getByRole("group", { name: "No sanduíche, como camada" }).getByRole("button", { name: "Tiras" })); await tap(dialog.getByRole("group", { name: "Na pizza" }).getByRole("button", { name: "Raios" })); await dialog.getByLabel("Cor").fill(color); await page.screenshot({ path: `${shots}/${info.project.name}-look.png` })
  await tap(dialog.getByRole("button", { name: "Aplicar" })); await expect(page.getByText("Camada · Tiras").first()).toBeVisible(); await page.screenshot({ path: `${shots}/${info.project.name}-drawings.png` })
  await tap(page.getByRole("button", { name: "Salvar no rascunho" })); await expect(page.getByText(/Salvo no rascunho/)).toBeVisible(); expect((await drawn()).pieces).toContainEqual(before)
  // A product without a recipe to follow gets its drawing by hand.
  await tap(page.getByRole("button", { name: "Voltar para Loja online" })); await tap(page.getByRole("button", { name: "Produtos", exact: true })); await page.getByLabel("Buscar produto").fill(session.drink!.name); await tap(page.getByRole("button", { name: "Editar" }).first())
  await tap(dialog.getByRole("button", { name: "Copo", exact: true })); await dialog.getByRole("button", { name: "Copo", exact: true }).scrollIntoViewIfNeeded(); await page.screenshot({ path: `${shots}/${info.project.name}-figure.png` })
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0); await tap(dialog.getByRole("button", { name: "Aplicar" })); await tap(page.getByRole("button", { name: "Salvar no rascunho" })); await expect(page.getByText(/Salvo no rascunho/)).toBeVisible()
  const manager = await boss(page), { draft, draftVersion } = await manager.get("online/store"); await manager.post("online/store/publish", { draftVersion, note: "Desenhos" })
  await expect.poll(async () => (await drawn()).pieces.find(p => p.name === name)).toEqual({ as: "strips", color, name }); expect((await view()).items.find(i => i.id === session.drink!.id)!.drawing!.figure).toBe("cup")
  // Back as it was, for the other size.
  const again = await manager.get("online/store"), products = { ...draft.products }; delete products[session.drink!.id]
  await manager.post("online/store/draft", { section: "products", draftVersion: again.draftVersion, values: { products, drawings: { on: true, looks: {} } } }); await manager.post("online/store/publish", { draftVersion: again.draftVersion + 1, note: "" })
})

test("changes the order of a product's layers", async ({ page }, info) => {
  const tap = press(page), url = info.project.use.baseURL!; await signIn(page); await page.goto(staff + "/#/gestao"); await openSection(page, "Loja online", tap); await tap(page.getByRole("button", { name: "Produtos", exact: true }))
  const drawn = async () => unfold(await (await page.request.get(url + "/api/store/menu")).json() as StoreView).items.find(i => i.id === session.burger.id)!
  const inner = (pieces: { as: string }[]) => pieces.filter(p => isLayer(p.as as Look["as"]) && !isBread(p.as as Look["as"])), before = inner((await drawn()).drawing!.pieces)
  await page.getByLabel("Buscar produto").fill(session.burger.name); await tap(page.locator("div").filter({ has: page.getByText(session.burger.name, { exact: true }) }).getByRole("button", { name: "Editar", exact: true }).first())
  const dialog = page.getByRole("dialog", { name: session.burger.name }), list = dialog.getByRole("region", { name: "Ordem das camadas" }), rows = list.getByRole("listitem"), names = await rows.allTextContents()
  expect(names, "the meat is the customer's choice").toHaveLength(before.length + 1); await expect(rows.first().getByRole("button", { name: /^Subir/ })).toBeDisabled(); await expect(rows.last().getByRole("button", { name: /^Descer/ })).toBeDisabled()
  const picture = dialog.getByRole("img", { name: "Desenho de " + session.burger.name }), was = await picture.innerHTML()
  await tap(rows.first().getByRole("button", { name: /^Descer/ })); await expect(rows.nth(1)).toHaveText(names[0]); expect(await picture.innerHTML()).not.toBe(was)
  const box = (await rows.first().getByRole("button", { name: /^Descer/ }).boundingBox())!; expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(48)
  await list.scrollIntoViewIfNeeded(); await page.screenshot({ path: `${shots}/${info.project.name}-layers.png` }); expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  await tap(list.getByRole("button", { name: "Usar a ordem automática" })); await expect(rows.first()).toHaveText(names[0]); expect(await picture.innerHTML()).toBe(was)
  await tap(rows.first().getByRole("button", { name: /^Descer/ })); await tap(dialog.getByRole("button", { name: "Aplicar" })); await tap(page.getByRole("button", { name: "Salvar no rascunho" })); await expect(page.getByText(/Salvo no rascunho/)).toBeVisible()
  const manager = await boss(page), { draft, draftVersion } = await manager.get("online/store"); await manager.post("online/store/publish", { draftVersion, note: "Camadas" })
  await expect.poll(async () => inner((await drawn()).drawing!.pieces)).toEqual([...before.slice(0, -2), before.at(-1), before.at(-2)]); expect(await drawn(), "ingredient codes stay inside").not.toHaveProperty("layers")
  await page.goto(url + "/p/" + session.burger.id); await page.locator(".shown").waitFor(); await page.screenshot({ path: `${shots}/${info.project.name}-layers-store.png` })
  // Back as it was, for the other size.
  const again = await manager.get("online/store"), products = { ...draft.products }; delete products[session.burger.id].layers
  await manager.post("online/store/draft", { section: "products", draftVersion: again.draftVersion, values: { products } }); await manager.post("online/store/publish", { draftVersion: again.draftVersion + 1, note: "" })
})

test("opens every section of Loja online", async ({ page }, info) => {
  const tap = press(page), problems: string[] = []; page.on("pageerror", e => problems.push(e.message)); await signIn(page); await page.goto(staff + "/#/gestao"); await openSection(page, "Loja online", tap)
  for (const name of ["Conteúdo", "Horários", "Produtos", "Fotos", "Desenhos", "Entrega", "Venda", "Links e QR", "Indicadores", "Avaliações", "Situação"]) {
    if (name !== "Conteúdo") await tap(page.getByRole("button", { name: "Voltar para Loja online" }))
    await tap(page.getByRole("group", { name: "Loja online" }).getByRole("button", { name, exact: true })); await page.waitForTimeout(250)
    await expect(page.getByText(/Falha ao/)).toHaveCount(0); expect.soft(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), name).toBeLessThanOrEqual(0)
    if (["Horários", "Indicadores", "Produtos", "Desenhos"].includes(name)) await page.screenshot({ path: `${shots}/${info.project.name}-${name}.png`, fullPage: true })
  }
  expect(problems).toEqual([])
})
