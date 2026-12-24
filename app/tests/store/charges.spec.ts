import { expect, test } from "@playwright/test"
import { openSection } from "../management"
import { ports } from "./ports"
import { addBurger, boss, press, signIn, staff } from "./session"

// A provider confirms the Pix by itself. It is a stand-in on this computer: Mercado Pago is never contacted.
test("Mercado Pago confirms a Pix and the kitchen starts, and a late one is given back by a person", async ({ page, browser }, info) => {
  test.setTimeout(60_000)
  const tap = press(page), api = await boss(page), small = page.viewportSize()!.width < 600, shot = (name: string) => info.outputPath(name + ".png")
  const publish = async (on: boolean) => { const pix = { on, key: "529.982.247-25", name: "Primos Teste", city: "Nova Iguaçu", method: "pix", minutes: 15 }, { draftVersion } = await api.get("online/store"), draft = await api.post("online/store/draft", { section: "pix", values: { pix }, draftVersion }); await api.post("online/store/publish", { draftVersion: draft.draftVersion, note: "" }) }
  const other = await browser.newContext({ viewport: page.viewportSize()!, hasTouch: small, isMobile: small, locale: "pt-BR", timezoneId: "America/Sao_Paulo" }), till = await other.newPage(), tap2 = press(till), pay = () => page.request.get(`http://127.0.0.1:${ports.bank}/fake/pay`)
  const send = async (name: string, phone: string) => {
    await addBurger(page); await page.goto("/finalizar"); await tap(page.getByRole("radio", { name: /Retirada/ }).first()); await page.getByLabel("Nome", { exact: true }).fill(name); await page.getByLabel("Telefone com DDD").fill(phone)
    await tap(page.getByRole("radio", { name: /^Pix agora/ })); await tap(page.getByRole("button", { name: "Enviar pedido" })); await expect(page.getByRole("heading", { name: "Aguardando o restaurante" })).toBeVisible()
    const code = (await page.getByRole("heading", { level: 1 }).textContent())!.replace("Pedido ", ""), row = (await api.get("online")).rows.find((r: { code: string }) => r.code === code)
    return await api.post("online/accept", { id: row.id }) as { orderId: string }
  }
  try {
    await signIn(till); await till.goto(staff + "/#/gestao"); await openSection(till, "Integrações", tap2)
    const group = till.getByRole("region", { name: "Pix online (Mercado Pago)" }), save = group.getByRole("button", { name: "Salvar", exact: true })
    await tap2(group.getByRole("button", { name: "Confirmado pelo Mercado Pago" })); await tap2(save); await expect(group.getByText(/Para ligar, salve o access token/)).toBeVisible()
    await group.getByLabel("Access token", { exact: true }).fill("APP_USR-ficticio-0000000000000000"); await group.getByLabel("E-mail do restaurante nas cobranças").fill("pix@exemplo.test"); await tap2(save); await expect(group.getByText("Configuração salva.")).toBeVisible()
    await tap2(group.getByRole("button", { name: "Conferir conta" })); await expect(group.getByText("Conta conferida · RESTAURANTE FICTÍCIO.")).toBeVisible(); await group.screenshot({ path: shot("settings") })
    await publish(true)

    await send("Paula Automática", small ? "21955553333" : "21955554444")
    await expect(page.getByRole("img", { name: "QR code do Pix" })).toBeVisible({ timeout: 15_000 }); await expect(page.getByRole("button", { name: "Já paguei" })).toHaveCount(0); await page.screenshot({ path: shot("pay"), fullPage: true })
    await till.goto(staff + "/#/caixa"); await tap2(till.getByRole("button", { name: /Paula Automática/ }).last()); await expect(till.getByText(/Aguardando o Mercado Pago/)).toBeVisible(); await till.screenshot({ path: shot("till") })
    await pay(); await tap2(till.getByRole("button", { name: "Conferir agora" }))
    await expect(page.getByRole("heading", { name: "Pedido confirmado" })).toBeVisible({ timeout: 15_000 }); await expect(page.getByText(/pagamento confirmado/)).toBeVisible(); await page.screenshot({ path: shot("paid"), fullPage: true })

    // Paid in the same moment that the restaurant canceled.
    const { orderId } = await send("Caio Tardio", small ? "21955555555" : "21955556666"); await expect(page.getByRole("img", { name: "QR code do Pix" })).toBeVisible({ timeout: 15_000 }); await pay()
    await api.post("corrections", { orderId, action: "cancel", reason: "Teste", revision: 0, status: "new", paymentId: null, deliveryVersion: null })
    await till.goto(staff + "/#/pedidos"); await expect(till.getByText(/1 Pix para devolver/)).toBeVisible({ timeout: 15_000 }); await tap2(till.getByRole("button", { name: "Ver pedidos online" }))
    const back = till.getByRole("region", { name: /^Pix do pedido/ }); await expect(back.getByText(/Pago depois do cancelamento/)).toBeVisible(); await till.screenshot({ path: shot("return"), fullPage: true })
    await tap2(back.getByRole("button", { name: /^Devolver R\$/ })); await till.screenshot({ path: shot("confirm") }); await tap2(till.getByRole("dialog").getByRole("button", { name: /^Devolver R\$/ })); await expect(back).toHaveCount(0, { timeout: 15_000 })
    await expect(page.getByText("Seu Pix foi devolvido.")).toBeVisible({ timeout: 15_000 })
  } finally { await api.post("settings", { values: { MERCADO_PAGO_PIX: "off" } }); await publish(false); await other.close() }
})
