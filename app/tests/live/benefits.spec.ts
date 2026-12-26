import { randomUUID } from "node:crypto"
import { expect, test, type Locator, type Page } from "@playwright/test"
import { noBenefits } from "../../src/crm/model"
import { always, everyItem } from "../../src/crm/offers"
import { signIn } from "./session"

test.use({ actionTimeout: 5_000 })

// Offers and loyalty in Novo pedido and the Caixa. Ordinary orders must take as many taps with programs on as with none.
const button = (scope: Page | Locator, name: string | RegExp) => scope.getByRole("button", { name, exact: typeof name === "string" })
const earning = { rules: always, of: everyItem, minCents: 0, includeFee: false, includeDiscounted: true, includeCashback: false, whenRedeeming: true, methods: [], rounding: "down", holdDays: 0, enrolled: false }
const reais = (cents: number) => new RegExp("R\\$\\s" + (cents / 100).toFixed(2).replace(".", ","))

// A request still being answered here when a test ends would fail the test.
test.afterEach(({ context }) => Promise.all(context.pages().map(page => page.unrouteAll({ behavior: "ignoreErrors" }))))

test("offers and balances reach the order without slowing the ordinary ones", async ({ page, hasTouch }, info) => {
  test.setTimeout(150_000)
  const headers = await signIn(page), tag = info.project.name
  const api = async (path: string, data?: object) => { const reply = await page.request.fetch("/api/" + path, { headers, data, method: data ? "POST" : "GET" }); expect(reply.ok(), path + " " + await reply.text()).toBe(true); return reply.json() }
  const run = (action: string, body: object) => api("crm", { action, requestId: randomUUID(), ...body }).then(r => r.id as number)
  const made: number[] = []
  const revision = async (id: number, kind: string) => (await api("crm/offers?kinds=" + kind)).find((o: { id: number }) => o.id === id).revision
  const offer = async (kind: string, name: string, definition: object, more = {}) => {
    const id = await run("saveOffer", { kind, name, campaignId: null, definition })
    await run("publishOffer", { id, revision: await revision(id, kind), ...more })
    made.push(id)
    return id
  }
  const promotion = (benefits: object[], part = {}) => ({ text: "", internal: "", trigger: "auto", priority: 0, combine: "together", group: "", rules: always, limits: {}, benefits, ...part })

  let taps = 0
  const tap = async (target: Locator) => { taps++; await (hasTouch ? target.tap() : target.click()) }
  const dialog = page.getByRole("dialog", { name: /Novo pedido|Pedido/ }).first()
  const send = async () => {
    const reply = page.waitForResponse(r => r.url().endsWith("/api/orders") && r.request().method() === "POST")
    await tap(button(dialog, "Adicionar à fila"))
    const response = await reply
    expect(response.status(), await response.text()).toBe(201)
    await expect(dialog).toHaveCount(0)
    return await response.json() as { id: string; number: string; total: number; customerId?: number }
  }
  const measure = async (name: string, limit: number, work: () => Promise<unknown>) => {
    taps = 0
    const result = await work()
    console.log(`TAPS ${tag} | ${name} | ${taps}`)
    expect(taps, name).toBeLessThanOrEqual(limit)
    return result as Awaited<ReturnType<typeof send>>
  }
  const burger = "Adicionar X-duplo"
  const simple = async () => { await tap(button(page, "Novo pedido")); await tap(button(dialog, burger)); return send() }
  const benefits = page.getByRole("region", { name: "Benefícios" })

  const before = await measure("Pedido simples, sem programas", 3, simple), price = Math.round(before.total * 100)
  await measure("Pedido simples, só fidelidade ligada", 3, async () => {
    await offer("points", "Pontos " + tag, { ...earning, term: "pontos", earn: { mode: "amount", cents: 100, points: 1 }, welcome: 0 })
    return simple()
  })
  await offer("cashback", "Cashback " + tag, { ...earning, percent: 1_000, cents: 0, first: 0, use: { minCents: 0, percent: 10_000, withOffers: true, methods: [] } }, { accept: true })
  const code = await offer("promotion", "Cupom " + tag, promotion([{ kind: "amount", cents: 500, of: everyItem }], { trigger: "code" }))
  await run("createCoupons", { offerId: code, code: "CINCO" + tag, count: 1, prefix: "", batch: "" })
  const after = await measure("Pedido simples, com ofertas no ar", 3, simple)
  expect(Math.round(after.total * 100)).toBe(price)

  const phone = tag === "phone" ? "21970001001" : "21970001002", rival = tag === "phone" ? "21970001003" : "21970001004"
  const person = async (name: string, number: string) => (await api("customers", { action: "save", profile: { name, phone: number, addresses: [] } })).id as number
  const ana = await person("Ana Benefício " + tag, phone)
  await person("Bia Benefício " + tag, rival)
  await run("adjust", { customerId: ana, currency: "cashback", amount: 300, reason: "Teste" })
  const pick = async (number: string) => {
    await button(dialog, "Dados").click()
    await button(dialog, /Buscar cliente|Trocar cliente/).click()
    const book = page.getByRole("dialog").last()
    // With someone already chosen the book opens on them.
    if (await button(book, "Voltar à busca").count()) await button(book, "Voltar à busca").click()
    await book.getByLabel("Buscar por nome ou telefone").fill(number)
    await book.getByRole("button", { name: new RegExp(number) }).click()
    await button(page, "Usar no pedido").click()
    await button(dialog, /^Pedido \(/).click()
  }

  await test.step("a coupon, cashback, and a customer who changes", async () => {
    await button(page, "Novo pedido").click()
    await button(dialog, burger).click()
    if (tag === "phone") await button(dialog, /^Pedido \(/).click()
    // A staff discount needs no typing.
    await button(benefits, "Dar desconto").click()
    await tap(button(benefits, "10%"))
    await tap(button(benefits, "Atraso"))
    await expect(benefits.getByLabel("Motivo", { exact: true })).toHaveValue("Atraso")
    await page.screenshot({ path: info.outputPath("desconto.png") })
    await tap(button(benefits, "Dar desconto"))
    await expect(benefits.getByText("Desconto da equipe · Atraso", { exact: true })).toBeVisible()
    await tap(button(benefits, "Remover Desconto da equipe · Atraso"))
    await button(benefits, "Adicionar cupom").click()
    await benefits.getByLabel("Código do cupom").fill("errado")
    await button(benefits, "Aplicar").click()
    await expect(dialog.getByText("Cupom inválido. Confira o código.")).toBeVisible()
    await expect(button(dialog, "Adicionar à fila")).toBeDisabled()
    await button(dialog, "Tirar cupom errado").click()
    await button(benefits, "Adicionar cupom").click()
    await benefits.getByLabel("Código do cupom").fill("cinco " + tag)
    await benefits.getByLabel("Código do cupom").press("Enter")
    await expect(benefits.getByText("Cupom " + tag + " · CINCO" + tag.toUpperCase())).toBeVisible()
    await expect(dialog.locator("strong").filter({ hasText: reais(price - 500) }).last()).toBeVisible()
    await pick(phone)
    await button(benefits, /^Usar cashback/).click()
    await expect(dialog.locator("strong").filter({ hasText: reais(price - 800) }).last()).toBeVisible()
    // Another customer never inherits the first one's cashback.
    await pick(rival)
    await expect(dialog.locator("strong").filter({ hasText: reais(price - 500) }).last()).toBeVisible()
    await expect(button(benefits, /^Remover Cashback$/)).toHaveCount(0)
    await pick(phone)
    await button(benefits, /^Usar cashback/).click()
    await expect(benefits.getByText(/Ganha .*cashback.* ao finalizar/)).toBeVisible()
    await page.screenshot({ path: info.outputPath("beneficios.png") })
  })
  await test.step("a reload recovers the order with what was asked for", async () => {
    await expect.poll(async () => (await api("drafts")).drafts.length).toBeGreaterThan(0)
    await page.waitForTimeout(1_500)
    await page.reload()
    await button(page, /Continuar/).first().click()
    if (tag === "phone") await button(dialog, /^Pedido \(/).click()
    await expect(dialog.locator("strong").filter({ hasText: reais(price - 800) }).last()).toBeVisible()
  })
  const sold = await test.step("a lost answer is sent again and saved once", async () => {
    let lost = false
    await page.route("**/api/orders", async route => { if (lost || route.request().method() !== "POST") return route.continue(); lost = true; await route.fetch(); await route.abort() })
    await button(dialog, "Adicionar à fila").click()
    // The live list confirms it by itself, or the operator taps again.
    const again = button(dialog, "Tentar novamente")
    await Promise.race([dialog.waitFor({ state: "hidden" }), again.click().catch(() => {})])
    await expect(dialog).toHaveCount(0)
    await page.unroute("**/api/orders")
    const mine = (await api("orders") as { id: string; number: string; customerId?: number; total: number; benefits?: object }[]).filter(o => o.customerId === ana)
    expect(mine).toHaveLength(1)
    expect(Math.round(mine[0].total * 100)).toBe(price - 800)
    return mine[0]
  })
  await test.step("the Caixa shows and changes the benefits before payment", async () => {
    await page.goto("/#/caixa")
    await page.reload()
    await page.getByRole("group", { name: "Pedidos a receber" }).getByRole("button", { name: new RegExp("^#" + sold.number + "\\b") }).click()
    const receive = page.getByRole("dialog", { name: /^Receber/ })
    await expect(receive.getByText("Cupom " + tag)).toBeVisible()
    await button(receive, "Benefícios").click()
    const change = page.getByRole("dialog", { name: "Benefícios · #" + sold.number })
    await button(change, "Remover Cashback").click()
    await expect(change.locator("strong").filter({ hasText: reais(price - 500) })).toBeVisible()
    await page.screenshot({ path: info.outputPath("caixa-beneficios.png") })
    await button(change, "Salvar benefícios").click()
    await expect(change).toHaveCount(0)
    const { priced } = await api("crm/quote", { source: "Counter", orderType: "Dine in", method: null, areaId: null, feeCents: 0, customerId: ana, newCustomer: false, lines: [{ id: "x", productId: "x", name: "x", quantity: 1 }], asked: noBenefits, orderId: sold.id })
    expect(priced.totalCents).toBe(price)
    expect((await api("orders") as { id: string; total: number }[]).find(o => o.id === sold.id)!.total).toBe((price - 500) / 100)
  })
  for (const id of made) {
    const { kind, revision } = (await api("crm/offers?kinds=points,cashback,promotion")).find((o: { id: number }) => o.id === id)
    expect(kind).toBeTruthy()
    await run("setOffer", { id, revision, status: "archived" })
  }
})
