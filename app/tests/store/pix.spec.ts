import { expect, test } from "@playwright/test"
import { addBurger, boss, press, signIn, staff } from "./session"
import { openSection } from "../management"

// A customer pays by Pix before preparation and the Caixa confirms it, on two pages of the same restaurant.
test("pays a Pix before preparation and the Caixa confirms it", async ({ page, context, browser }, info) => {
  const tap = press(page), api = await boss(page), small = page.viewportSize()!.width < 600, phone = small ? "21955551111" : "21955552222"
  const publish = async (on: boolean) => { const pix = { on, key: "529.982.247-25", name: "Primos Teste", city: "Nova Iguaçu", method: "pix", minutes: 15 }, { draftVersion } = await api.get("online/store"), draft = await api.post("online/store/draft", { section: "pix", values: { pix }, draftVersion }); await api.post("online/store/publish", { draftVersion: draft.draftVersion, note: "" }) }
  const other = await browser.newContext({ viewport: page.viewportSize()!, hasTouch: small, isMobile: small, locale: "pt-BR", timezoneId: "America/Sao_Paulo" }), till = await other.newPage(), press2 = press(till)
  test.setTimeout(35_000); page.setDefaultTimeout(8_000); till.setDefaultTimeout(8_000)
  try {
    // The manager sets the key on the screen. A wrong one never reaches the draft.
    await signIn(till); await till.goto(staff + "/#/gestao"); await openSection(till, "Loja online", press2); await press2(till.getByRole("button", { name: "Pix agora", exact: true }))
    await till.getByLabel("Receber Pix antes do preparo").check(); await till.getByLabel("Chave Pix do restaurante").fill("529.982.247-26")
    await expect(till.getByRole("button", { name: "Salvar no rascunho" })).toBeDisabled()
    await till.getByLabel("Chave Pix do restaurante").fill("529.982.247-25"); await expect(till.getByText("CPF · 52998224725")).toBeVisible()
    await till.getByLabel("Nome de quem recebe").fill("Primos Teste"); await till.getByLabel("Cidade").fill("Nova Iguaçu"); await till.screenshot({ path: info.outputPath("settings.png"), fullPage: true })
    await press2(till.getByRole("button", { name: "Salvar no rascunho" })); await expect(till.getByText(/Salvo no rascunho/)).toBeVisible(); await publish(true)

    if (!small) await context.grantPermissions(["clipboard-read", "clipboard-write"])
    await addBurger(page); await page.goto("/finalizar"); await tap(page.getByRole("radio", { name: /Retirada/ }).first())
    await page.getByLabel("Nome", { exact: true }).fill("Paula do Pix"); await page.getByLabel("Telefone com DDD").fill(phone)
    await expect(page.getByRole("radio", { name: "Pix na retirada" })).toBeVisible(); await tap(page.getByRole("radio", { name: /^Pix agora/ })); await page.screenshot({ path: info.outputPath("checkout.png"), fullPage: true })
    await tap(page.getByRole("button", { name: "Enviar pedido" })); await expect(page.getByRole("heading", { name: "Aguardando o restaurante" })).toBeVisible(); await expect(page.getByRole("button", { name: "Já paguei" })).toHaveCount(0)
    const code = (await page.getByRole("heading", { level: 1 }).textContent())!.replace("Pedido ", ""), row = (await api.get("online")).rows.find((r: { code: string }) => r.code === code); await api.post("online/accept", { id: row.id })
    await expect(page.getByRole("heading", { name: "Pague o Pix para começar" })).toBeVisible(); await expect(page.getByRole("img", { name: "QR code do Pix" })).toBeVisible()
    await page.screenshot({ path: info.outputPath("pay.png"), fullPage: true })
    await tap(page.getByRole("button", { name: "Copiar código Pix" }))
    if (!small) { await expect(page.getByRole("button", { name: "Código copiado" })).toBeVisible(); expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^000201.*br\.gov\.bcb\.pix.*52998224725.*6304[\dA-F]{4}$/) }
    await tap(page.getByRole("button", { name: "Já paguei" })); await expect(page.getByRole("heading", { name: "Conferindo seu Pix" })).toBeVisible(); await tap(page.getByText("Ver o código Pix de novo")); await expect(page.getByRole("img", { name: "QR code do Pix" })).toBeVisible()

    await till.goto(staff + "/#/pedidos"); await expect(till.getByText("Aguardando Pix").first()).toBeVisible()
    await press2(till.getByRole("button", { name: "Conferir no Caixa" })); await press2(till.getByRole("group", { name: "Pix para conferir" }).getByRole("button", { name: /Paula do Pix/ }).last())
    const dialog = till.getByRole("dialog"); await expect(dialog.getByText(code, { exact: true })).toBeVisible(); await expect(dialog.getByText("Avisou que pagou")).toBeVisible(); await till.screenshot({ path: info.outputPath("till.png") })
    await press2(dialog.getByRole("button", { name: /^Pix recebido · R\$/ })); await expect(till.getByText(/Pagamento registrado/)).toBeVisible()
    await expect(page.getByRole("heading", { name: "Pedido confirmado" })).toBeVisible(); await expect(page.getByText(/pagamento confirmado/)).toBeVisible()
  } finally { await publish(false); await other.close(); }
})
