import { expect, test } from "@playwright/test"
import { openSection } from "../management"
import { addBurger, boss, press, signIn, staff } from "./session"

// The card is typed on the provider's page, here a stand-in on this computer. Mercado Pago is never contacted.
test("pays by card on Mercado Pago's page, after one refusal", async ({ page, browser }, info) => {
  test.setTimeout(60_000)
  const tap = press(page), api = await boss(page), small = page.viewportSize()!.width < 600, shot = (name: string) => info.outputPath(name + ".png")
  const other = await browser.newContext({ viewport: page.viewportSize()!, hasTouch: small, isMobile: small, locale: "pt-BR", timezoneId: "America/Sao_Paulo" }), till = await other.newPage(), tap2 = press(till)
  const publish = async () => api.post("online/store/publish", { draftVersion: (await api.get("online/store")).draftVersion, note: "" })
  try {
    await api.post("settings", { values: { MERCADO_PAGO_TOKEN: "APP_USR-ficticio-0000000000000000", MERCADO_PAGO_EMAIL: "pix@exemplo.test" } })
    await expect.poll(async () => (await api.get("online/store")).cardsReady, { timeout: 15_000 }).toBe(true)
    await signIn(till); await till.goto(staff + "/#/gestao"); await openSection(till, "Loja online", tap2); await tap2(till.getByRole("button", { name: "Cartão agora", exact: true }))
    await till.getByLabel("Receber cartão antes do preparo").check(); await tap2(till.getByRole("button", { name: "Até 3×" })); await till.screenshot({ path: shot("settings"), fullPage: true })
    await tap2(till.getByRole("button", { name: "Salvar no rascunho" })); await expect(till.getByText(/Salvo no rascunho/)).toBeVisible(); await publish()

    await addBurger(page); await page.goto("/finalizar"); await tap(page.getByRole("radio", { name: /Retirada/ }).first()); await page.getByLabel("Nome", { exact: true }).fill("Carla Cartão"); await page.getByLabel("Telefone com DDD").fill(small ? "21944443333" : "21944442222")
    await tap(page.getByRole("radio", { name: /^Cartão agora/ })); await page.screenshot({ path: shot("checkout"), fullPage: true }); await tap(page.getByRole("button", { name: "Enviar pedido" })); await expect(page.getByRole("heading", { name: "Aguardando o restaurante" })).toBeVisible()
    const code = (await page.getByRole("heading", { level: 1 }).textContent())!.replace("Pedido ", ""), row = (await api.get("online")).rows.find((r: { code: string }) => r.code === code); await api.post("online/accept", { id: row.id })
    const go = page.getByRole("link", { name: "Pagar no Mercado Pago" }); await expect(go).toBeVisible({ timeout: 15_000 }); await page.screenshot({ path: shot("pay"), fullPage: true })
    await till.goto(staff + "/#/pedidos"); await expect(till.getByText("Aguardando cartão").first()).toBeVisible()

    await tap(go); await tap(page.getByRole("link", { name: "Recusar" })); await expect(page.getByRole("heading", { name: "Feito" })).toBeVisible()
    // The way back the provider uses, with the additions it makes to the address.
    await page.goto("/pedido?volta=1&status=approved&payment_id=1"); await expect(page).toHaveURL(/\/pedido#[\w-]+$/)
    await expect(page.getByRole("heading", { name: "Cartão recusado" }), "the address proves nothing").toBeVisible({ timeout: 10_000 }); await page.screenshot({ path: shot("refused"), fullPage: true })
    await tap(page.getByRole("button", { name: "Tentar de novo" })); await tap(go); await tap(page.getByRole("link", { name: "Aprovar" })); await expect(page.getByRole("heading", { name: "Feito" })).toBeVisible(); await page.goto("/pedido?volta=1")
    await expect(page.getByRole("heading", { name: "Pedido confirmado" })).toBeVisible({ timeout: 10_000 }); await expect(page.getByText(/pagamento confirmado/)).toBeVisible()
  } finally {
    const { draftVersion, published } = await api.get("online/store"), draft = await api.post("online/store/draft", { section: "card", values: { card: { ...published.config.card, on: false } }, draftVersion })
    await api.post("online/store/publish", { draftVersion: draft.draftVersion, note: "" }); await api.post("settings", { values: { MERCADO_PAGO_TOKEN: null, MERCADO_PAGO_EMAIL: null } }); await other.close()
  }
})
