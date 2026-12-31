import { expect, test } from "@playwright/test"
import { openSection, openView } from "../management"
import { ports } from "./ports"
import { addBurger, boss, press, signIn, staff } from "./session"

// A provider confirms the Pix by itself. It is a stand-in on this computer: Mercado Pago is never contacted.
test("pays a Pix first, and staff see it paid, accept one and refuse another", async ({ page, browser }, info) => {
  test.setTimeout(60_000)
  const tap = press(page), api = await boss(page), small = page.viewportSize()!.width < 600, shot = (name: string) => info.outputPath(name + ".png")
  const publish = async (on: boolean) => { const pix = { on, key: "529.982.247-25", name: "Primos Teste", city: "Nova Iguaçu", method: "pix", minutes: 15 }, { draftVersion } = await api.get("online/store"), draft = await api.post("online/store/draft", { section: "pix", values: { pix }, draftVersion }); await api.post("online/store/publish", { draftVersion: draft.draftVersion, note: "" }) }
  const other = await browser.newContext({ viewport: page.viewportSize()!, hasTouch: small, isMobile: small, locale: "pt-BR", timezoneId: "America/Sao_Paulo" }), till = await other.newPage(), tap2 = press(till), pay = () => page.request.get(`http://127.0.0.1:${ports.bank}/fake/pay`)
  const send = async (name: string, phone: string) => {
    await addBurger(page); await page.goto("/finalizar"); await tap(page.getByRole("radio", { name: /Retirada/ }).first()); await page.getByLabel("Nome", { exact: true }).fill(name); await page.getByLabel("Telefone com DDD").fill(phone)
    await tap(page.getByRole("radio", { name: /^Pix agora/ })); await tap(page.getByRole("button", { name: "Pagar com Pix" })); await expect(page.getByRole("heading", { name: "Falta pagar o Pix" })).toBeVisible({ timeout: 15_000 })
  }
  try {
    await signIn(till); await till.goto(staff + "/#/gestao"); await openSection(till, "Integrações", tap2); await tap2(till.getByRole("group", { name: "Integrações" }).getByRole("button", { name: "Mercado Pago" }))
    const group = till.getByRole("region", { name: "Mercado Pago" }), save = group.getByRole("button", { name: "Salvar", exact: true })
    await tap2(group.getByRole("button", { name: "Confirmado pelo Mercado Pago" })); await tap2(save); await expect(group.getByText(/Para ligar, salve o access token/)).toBeVisible()
    await group.getByLabel("Access token", { exact: true }).fill("APP_USR-ficticio-0000000000000000"); await group.getByLabel("E-mail do restaurante nas cobranças").fill("pix@exemplo.test"); await tap2(save); await expect(group.getByText("Configuração salva.")).toBeVisible()
    await tap2(group.getByRole("button", { name: "Conferir conta" })); await expect(group.getByText("Conta conferida · RESTAURANTE FICTÍCIO.")).toBeVisible(); await group.screenshot({ path: shot("settings") })
    await publish(true)

    await send("Paula Automática", small ? "21955553333" : "21955554444")
    await expect(page.getByRole("img", { name: "QR code do Pix" })).toBeVisible(); await expect(page.getByRole("button", { name: "Já paguei" })).toHaveCount(0); await page.screenshot({ path: shot("pay"), fullPage: true })
    const card = (name: string) => till.getByRole("article").filter({ hasText: name }); await openView(till, "Pedidos online", tap2); await expect(till.getByRole("heading", { name: "Pedidos online" })).toBeVisible(); await expect(card("Paula Automática")).toHaveCount(0)
    // The customer returns from the bank's app, and the page asks at once.
    await pay(); await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); await expect(page.getByRole("heading", { name: "Aguardando o restaurante" })).toBeVisible({ timeout: 10_000 }); await expect(page.getByText(/pagamento confirmado/)).toBeVisible(); await page.screenshot({ path: shot("paid"), fullPage: true })
    await expect(card("Paula Automática").getByText(/Já pago por Pix/)).toBeVisible({ timeout: 10_000 }); await till.screenshot({ path: shot("staff"), fullPage: true })
    await tap2(card("Paula Automática").getByRole("button", { name: "Aceitar pedido" })); await expect(page.getByRole("heading", { name: "Pedido confirmado" })).toBeVisible({ timeout: 10_000 })

    await send("Caio Recusado", small ? "21955555555" : "21955556666"); await pay(); await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); await expect(page.getByRole("heading", { name: "Aguardando o restaurante" })).toBeVisible({ timeout: 10_000 })
    await tap2(card("Caio Recusado").getByRole("button", { name: "Recusar" })); const dialog = till.getByRole("dialog"); await tap2(dialog.getByRole("group", { name: "Motivo" }).getByRole("button").first())
    await tap2(dialog.getByRole("button", { name: /^Recusar e devolver R\$/ })); await expect(page.getByRole("heading", { name: "Pedido recusado" })).toBeVisible({ timeout: 10_000 }); await expect(page.getByText(/Seu Pix foi devolvido/)).toBeVisible({ timeout: 15_000 }); await page.screenshot({ path: shot("returned"), fullPage: true })

    // Gestão → Pagamentos online has both, and compares one with the provider.
    await openView(till, "Gestão", tap2); await openSection(till, "Pagamentos online", tap2); const list = till.getByRole("list", { name: "Pagamentos online" }), row = (name: string) => list.getByRole("button").filter({ hasText: name })
    await expect(row("Paula Automática")).toContainText("Pago"); await expect(row("Caio Recusado")).toContainText("Devolvido"); await till.screenshot({ path: shot("history"), fullPage: true })
    const fits = async () => { expect(await till.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true); expect(await till.getByRole("main").getByRole("button").evaluateAll(all => all.filter(b => b.getBoundingClientRect().height > 0 && b.getBoundingClientRect().height < 47).map(b => b.textContent))).toEqual([]) }; await fits()
    await tap2(till.getByRole("group", { name: "Situação" }).getByRole("button", { name: /^Devolvidos/ })); await expect(row("Paula Automática")).toHaveCount(0); await expect(row("Caio Recusado")).toBeVisible()
    await tap2(till.getByRole("group", { name: "Situação" }).getByRole("button", { name: /^Todos/ })); await tap2(till.getByText("Filtros", { exact: true })); await tap2(till.getByRole("group", { name: "Origem" }).getByRole("button", { name: "Totem" })); await expect(row("Paula Automática")).toHaveCount(0); await expect(till.getByText("Filtros · Totem")).toBeVisible(); await tap2(till.getByRole("group", { name: "Origem" }).getByRole("button", { name: "Todas" })); await till.getByLabel("Buscar", { exact: true }).fill("paula automatica"); await expect(row("Caio Recusado")).toHaveCount(0)
    await tap2(row("Paula Automática").first()); const payment = till.getByRole("dialog", { name: /^Pagamento #/ }); await expect(payment.getByText("Pix confirmado")).toBeVisible()
    await tap2(payment.getByRole("button", { name: "Conferir no Mercado Pago" })); await expect(payment.getByText("Igual no Primos e no Mercado Pago.")).toBeVisible(); await till.screenshot({ path: shot("payment") }); expect(await payment.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    await tap2(payment.getByRole("button", { name: /^Abrir pedido #/ })); await expect(till.getByRole("dialog").last().getByText("Paula Automática").first()).toBeVisible(); await till.screenshot({ path: shot("order") }); await tap2(till.getByRole("dialog").last().getByRole("button", { name: "Fechar", exact: true })); await expect(payment).toBeVisible()
    await tap2(payment.getByRole("button", { name: "Fechar", exact: true })); await till.getByLabel("Buscar", { exact: true }).fill("Caio Recusado"); await tap2(row("Caio Recusado").first())
    await expect(till.getByRole("dialog").getByRole("region", { name: "Devoluções" })).toContainText("Devolvido"); await till.screenshot({ path: shot("refund") })
  } finally { await api.post("settings", { values: { MERCADO_PAGO_PIX: "off" } }); await publish(false); await other.close() }
})
