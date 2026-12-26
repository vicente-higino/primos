import { expect, test, type Page } from "@playwright/test"
import { ports } from "./ports"
import { boss, press, session, staff } from "./session"

// The Totem with the store's pages, paid by a QR code. The provider is a stand-in on this computer.
const bank = (path: string) => `http://127.0.0.1:${ports.bank}/fake/${path}`
async function publish(page: Page, on: boolean) {
  const api = await boss(page), values = { pix: { on, key: "529.982.247-25", name: "Primos Teste", city: "Nova Iguaçu", method: "pix", minutes: 15 }, card: { on, method: "credit", installments: 1, minutes: 30 } }
  for (const section of ["pix", "card"] as const) { const { draftVersion } = await api.get("online/store"); await api.post("online/store/draft", { section, values: { [section]: values[section] }, draftVersion }) }
  await api.post("online/store/publish", { draftVersion: (await api.get("online/store")).draftVersion, note: "" })
}
const start = async (page: Page) => { await page.addInitScript(device => localStorage.setItem("primos-device-token-v1", device), session.totem); await page.goto(staff) }

test("orders with the store's drawings and pays by Pix, by card and at the counter", async ({ page }, info) => {
  test.setTimeout(90_000); page.setDefaultTimeout(10_000)
  const tap = press(page), api = await boss(page), shot = (name: string) => page.screenshot({ path: info.outputPath(name + ".png") }), name = session.burger.name
  const problems: string[] = []; page.on("pageerror", e => problems.push(e.message))
  const wide = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), again = async () => { await tap(page.getByRole("button", { name: "Já anotei o número" })); await expect(page.getByRole("heading", { name: "Onde vai comer?" })).toBeVisible() }
  const toPay = async () => { await tap(page.getByRole("button", { name: "Comer aqui" })); await tap(page.getByRole("button", { name: new RegExp("^Colocar " + name + " no carrinho") }).first()); await tap(page.getByRole("button", { name: /Ver pedido/ })); await tap(page.getByRole("button", { name: /^Continuar · / })); await tap(page.getByRole("button", { name: "Pular" })) }
  try {
    await api.post("settings", { values: { MERCADO_PAGO_PIX: "on", MERCADO_PAGO_TOKEN: "APP_USR-ficticio-0000000000000000", MERCADO_PAGO_EMAIL: "pix@exemplo.test" } }); await publish(page, true)
    await start(page); await expect(page.getByRole("heading", { name: "Onde vai comer?" })).toBeVisible(); await expect(page.locator(".tile svg").first()).toBeVisible(); expect(await wide()).toBe(true); await shot("1-inicio")

    await tap(page.getByRole("button", { name: "Para levar" })); await expect(page.getByRole("radio", { name: "Para levar" })).toBeChecked(); await expect(page.getByText(/Minha conta|Instalar|Horários/)).toHaveCount(0); await expect(page.getByText("Entrega grátis")).toHaveCount(0); expect(await wide()).toBe(true); await shot("2-cardapio")
    // A pizza, half and half, drawn as it is chosen.
    await tap(page.getByRole("link", { name: new RegExp(session.pizza.name) }).first()); await expect(page.getByRole("heading", { level: 1, name: session.pizza.name })).toBeVisible(); await expect(page.getByRole("button", { name: "Favorito" })).toHaveCount(0)
    await tap(page.getByRole("radio", { name: "Meio a meio" })); const flavours = session.pizza.groups.find(g => g.halves)!.options.filter(o => !o.stockOut); for (const f of flavours.slice(0, 2)) await tap(page.getByRole("radio", { name: new RegExp("^" + f.label + " R\\$") })); await tap(page.getByRole("radio", { name: "Sem refrigerante" })); await shot("3-pizza"); await tap(page.getByRole("button", { name: /^Adicionar ao pedido/ }))
    await tap(page.getByRole("button", { name: /Ver pedido/ })); await expect(page.getByText("½ " + flavours[0].label)).toBeVisible(); expect(await wide()).toBe(true); await shot("4-pedido")
    await tap(page.getByRole("button", { name: "Alterar " + session.pizza.name })); await expect(page.getByRole("button", { name: /^Salvar/ })).toBeVisible(); await tap(page.getByRole("button", { name: "Voltar" }))
    await tap(page.getByRole("button", { name: /^Continuar · / })); await expect(page.getByRole("button", { name: "Continuar", exact: true })).toBeDisabled(); for (const l of "ANA") await tap(page.getByRole("group", { name: "Letras" }).getByRole("button", { name: l, exact: true })); await expect(page.getByRole("textbox", { name: "Como podemos te chamar?" })).toHaveValue("Ana"); expect(await wide()).toBe(true); await shot("5a-nome"); await tap(page.getByRole("button", { name: "Continuar", exact: true })); await shot("5-pagamento"); await tap(page.getByRole("button", { name: /^Pix/ }))
    await expect(page.getByRole("img", { name: "QR code do Pix" })).toBeVisible(); expect(await wide()).toBe(true); await shot("6-pix")
    // Going back keeps the order, and a reload keeps the payment.
    await tap(page.getByRole("button", { name: "Voltar" })); await expect(page.getByRole("heading", { name: "Como quer pagar?" })).toBeVisible(); await tap(page.getByRole("button", { name: /^Pix/ })); await expect(page.getByRole("img", { name: "QR code do Pix" })).toBeVisible(); await page.reload(); await expect(page.getByRole("img", { name: "QR code do Pix" })).toBeVisible()
    await page.request.get(bank("pay")); await expect(page.getByText("Pago", { exact: true })).toBeVisible({ timeout: 25_000 }); await shot("7-pago"); const number = /#(\d+)/.exec(await page.getByRole("status").first().innerText())![1]
    const paid = (await api.get("orders")).find((o: { number: string }) => o.number === number); expect(paid.source).toBe("Kiosk"); expect(paid.paid).toBe(true); expect(paid.orderType).toBe("Pickup"); expect(paid.customer).toBe("Ana"); await again()
    // Whoever tapped too soon finds it on the first screen.
    await tap(page.getByRole("button", { name: "Últimos pedidos" })); const list = page.getByRole("alertdialog", { name: "Últimos pedidos" }); await expect(list.getByRole("listitem").first()).toContainText("#" + number); await expect(list.getByRole("listitem").first()).toContainText("Ana"); expect(await wide()).toBe(true); await shot("7b-ultimos"); await tap(list.getByRole("button", { name: "Fechar" }))

    await toPay(); await tap(page.getByRole("button", { name: /^Cartão pelo celular/ })); await expect(page.getByRole("img", { name: "QR code do cartão" })).toBeVisible(); await shot("8-cartao")
    // The customer's phone opens the page that the code says.
    const payments = await page.evaluate(async () => { const id = localStorage.getItem("primos-totem-pagamento"); return (await fetch("/api/totem/payments/" + id, { headers: { authorization: "Bearer " + localStorage.getItem("primos-device-token-v1") } })).json() }); const phone = await page.context().newPage(); await phone.goto(payments.code); await phone.getByRole("link", { name: "Recusar" }).click(); await expect(page.getByText("O cartão foi recusado.")).toBeVisible({ timeout: 25_000 }); await phone.goBack(); await phone.getByRole("link", { name: "Aprovar" }).click(); await phone.close()
    await expect(page.getByText("Pago", { exact: true })).toBeVisible({ timeout: 25_000 }); await again()

    // The store of this test has no address on the internet, so the answer gets one.
    await page.route("**/api/orders", async route => { const reply = await route.fetch(); await route.fulfill({ response: reply, json: { ...await reply.json(), follow: "https://loja.exemplo.test/pedido#" + "a".repeat(43) } }) })
    await toPay(); await tap(page.getByRole("button", { name: "Pagar no caixa" })); await expect(page.getByRole("img", { name: "QR code para acompanhar o pedido" })).toBeVisible(); expect(await wide()).toBe(true); await expect(page.getByText(/Informe o número no caixa e pague/)).toBeVisible(); await shot("9-caixa"); await again(); expect(problems).toEqual([])
  } finally { await api.post("settings", { values: { MERCADO_PAGO_PIX: "off" } }); await publish(page, false) }
})

test("asks before clearing an order, and starts over for the next customer", async ({ page }) => {
  const tap = press(page); await start(page); await tap(page.getByRole("button", { name: "Comer aqui" }))
  await tap(page.getByRole("link", { name: new RegExp(session.burger.name) }).first()); await tap(page.getByRole("checkbox", { name: /^Sem / }).first()); await tap(page.getByRole("button", { name: /^Adicionar ao pedido/ }))
  await tap(page.getByRole("button", { name: "Cancelar" })); await expect(page.getByRole("alertdialog", { name: "Cancelar pedido?" })).toBeVisible(); await tap(page.getByRole("button", { name: "Continuar pedido" })); await expect(page.getByRole("button", { name: /Ver pedido/ })).toBeVisible()
  await tap(page.getByRole("button", { name: "Cancelar" })); await tap(page.getByRole("button", { name: "Limpar e sair" })); await tap(page.getByRole("button", { name: "Para levar" })); await expect(page.getByRole("button", { name: /Ver pedido/ })).toHaveCount(0)
  await tap(page.getByRole("link", { name: new RegExp(session.burger.name) }).first()); await expect(page.getByRole("checkbox", { name: /^Sem / }).first()).not.toBeChecked()
  // Walked away: the Totem asks, then clears itself.
  await page.clock.install(); await tap(page.getByRole("button", { name: /^Adicionar ao pedido/ })); await page.clock.runFor(76_000); await expect(page.getByRole("alertdialog", { name: "Ainda está aí?" })).toBeVisible(); await page.clock.runFor(16_000); await expect(page.getByRole("heading", { name: "Onde vai comer?" })).toBeVisible()
})
