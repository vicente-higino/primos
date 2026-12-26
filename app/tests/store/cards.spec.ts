import { expect, test } from "@playwright/test"
import { openSection, openView } from "../management"
import { addBurger, boss, press, signIn, staff } from "./session"

// The card is typed on the provider's page, here a stand-in on this computer. Mercado Pago is never contacted.
test("pays by card first, and staff see it paid, accept one and refuse another", async ({ page, browser }, info) => {
  test.setTimeout(60_000)
  const tap = press(page), api = await boss(page), small = page.viewportSize()!.width < 600, shot = (name: string) => info.outputPath(name + ".png")
  const other = await browser.newContext({ viewport: page.viewportSize()!, hasTouch: small, isMobile: small, locale: "pt-BR", timezoneId: "America/Sao_Paulo" }), till = await other.newPage(), tap2 = press(till)
  const publish = async () => api.post("online/store/publish", { draftVersion: (await api.get("online/store")).draftVersion, note: "" })
  try {
    await api.post("settings", { values: { MERCADO_PAGO_TOKEN: "APP_USR-ficticio-0000000000000000", MERCADO_PAGO_EMAIL: "pix@exemplo.test" } })
    expect((await api.get("online/store")).cardsReady).toBe(true)
    await signIn(till); await till.goto(staff + "/#/gestao"); await openSection(till, "Loja online", tap2); await tap2(till.getByRole("button", { name: "Cartão agora", exact: true }))
    await till.getByLabel("Receber cartão antes do preparo").check(); await tap2(till.getByRole("button", { name: "Até 3×" })); await till.screenshot({ path: shot("settings"), fullPage: true })
    await tap2(till.getByRole("button", { name: "Salvar no rascunho" })); await expect(till.getByText(/Salvo no rascunho/)).toBeVisible(); await publish()

    await addBurger(page); await page.goto("/finalizar"); await tap(page.getByRole("radio", { name: /Retirada/ }).first()); await page.getByLabel("Nome", { exact: true }).fill("Carla Cartão"); await page.getByLabel("Telefone com DDD").fill(small ? "21944443333" : "21944442222")
    await expect(page.getByRole("group", { name: "Pagar na retirada" }).getByRole("radio", { name: "Pix na retirada" })).toBeVisible(); await tap(page.getByRole("group", { name: "Pagar agora" }).getByRole("radio", { name: /^Cartão agora/ })); await page.screenshot({ path: shot("checkout"), fullPage: true }); await tap(page.getByRole("button", { name: "Pagar com cartão" })); await expect(page.getByRole("heading", { name: "Página fictícia do cartão" })).toBeVisible({ timeout: 15_000 })
    // Coming back without paying finds the order, and the restaurant has not heard of it.
    await page.goto("/pedido?volta=1"); await expect(page.getByRole("heading", { name: "Falta pagar com cartão" })).toBeVisible(); await page.screenshot({ path: shot("pay"), fullPage: true })
    const card = async (name: string) => till.getByRole("article").filter({ hasText: name }); await openView(till, "Pedidos online", tap2); await expect(till.getByRole("heading", { name: "Pedidos online" })).toBeVisible(); await expect(await card("Carla Cartão")).toHaveCount(0)
    await tap(page.getByRole("link", { name: "Pagar no Mercado Pago" })); await tap(page.getByRole("link", { name: "Recusar" })); await expect(page.getByRole("heading", { name: "Feito" })).toBeVisible()
    // The way back the provider uses, with the additions it makes to the address.
    await page.goto("/pedido?volta=1&status=approved&payment_id=1"); await expect(page).toHaveURL(/\/pedido#[\w-]+$/)
    await expect(page.getByRole("heading", { name: "Cartão recusado" }), "the address proves nothing").toBeVisible({ timeout: 10_000 }); await page.screenshot({ path: shot("refused"), fullPage: true })
    await tap(page.getByRole("button", { name: "Tentar de novo" })); await tap(page.getByRole("link", { name: "Aprovar" })); await expect(page.getByRole("heading", { name: "Feito" })).toBeVisible(); await page.goto("/pedido?volta=1")
    await expect(page.getByRole("heading", { name: "Aguardando o restaurante" })).toBeVisible({ timeout: 10_000 }); await expect(page.getByText(/pagamento confirmado/)).toBeVisible(); await page.screenshot({ path: shot("paid"), fullPage: true })
    const first = await card("Carla Cartão"); await expect(first.getByText(/Já pago com cartão/)).toBeVisible({ timeout: 10_000 }); await till.screenshot({ path: shot("staff"), fullPage: true })
    await tap2(first.getByRole("button", { name: "Aceitar pedido" })); await expect(page.getByRole("heading", { name: "Pedido confirmado" })).toBeVisible({ timeout: 10_000 })

    await addBurger(page); await page.goto("/finalizar"); await tap(page.getByRole("radio", { name: /Retirada/ }).first()); await page.getByLabel("Nome", { exact: true }).fill("Rita Recusada"); await page.getByLabel("Telefone com DDD").fill(small ? "21944445555" : "21944446666")
    await tap(page.getByRole("radio", { name: /^Cartão agora/ })); await tap(page.getByRole("button", { name: "Pagar com cartão" })); await tap(page.getByRole("link", { name: "Aprovar" })); await expect(page.getByRole("heading", { name: "Feito" })).toBeVisible(); await page.goto("/pedido?volta=1"); await expect(page.getByRole("heading", { name: "Aguardando o restaurante" })).toBeVisible({ timeout: 10_000 })
    await tap2((await card("Rita Recusada")).getByRole("button", { name: "Recusar" })); const dialog = till.getByRole("dialog"); await tap2(dialog.getByRole("button", { name: "Cozinha cheia" }).or(dialog.getByRole("group", { name: "Motivo" }).getByRole("button")).first()); await till.screenshot({ path: shot("refuse") })
    await tap2(dialog.getByRole("button", { name: /^Recusar e devolver R\$/ })); await expect(page.getByRole("heading", { name: "Pedido recusado" })).toBeVisible({ timeout: 10_000 }); await expect(page.getByText(/devolvido ao seu cartão/)).toBeVisible({ timeout: 15_000 }); await page.screenshot({ path: shot("returned"), fullPage: true })
  } finally {
    const { draftVersion, published } = await api.get("online/store"), draft = await api.post("online/store/draft", { section: "card", values: { card: { ...published.config.card, on: false } }, draftVersion })
    await api.post("online/store/publish", { draftVersion: draft.draftVersion, note: "" }); await api.post("settings", { values: { MERCADO_PAGO_TOKEN: null, MERCADO_PAGO_EMAIL: null } }); await other.close()
  }
})
