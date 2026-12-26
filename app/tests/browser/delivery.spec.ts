import { expect, test, type Locator, type Page } from "@playwright/test"

// Fictional street in the demo district. Search finds the street, the number lookup places the pin.
const street = { id: 7, street: "Rua Teste das Flores", district: "Jardim América", city: "Rio de Janeiro", number: "", point: { lat: -22.8088, lng: -43.3217 } }

async function mockAddresses(page: Page) {
  await page.route("**/api/map/info", route => route.fulfill({ status: 404, body: "" }))
  await page.route("**/api/addresses", async route => {
    const body = route.request().postDataJSON()
    if (body.action === "search") return route.fulfill({ json: [street] })
    if (body.action === "number") return route.fulfill({ json: [{ ...street, number: body.number, cep: "21240-380", point: { lat: -22.8087, lng: -43.3216 } }] })
    return route.fulfill({ json: [] })
  })
}

test("Delivery address shows the essentials and Recebimento comes last", async ({ page, hasTouch }, info) => {
  const activate = (locator: Locator) => hasTouch ? locator.tap() : locator.click()
  const button = (name: string) => page.getByRole("button", { name, exact: true })
  await mockAddresses(page)
  await page.goto("/tests/browser/delivery.html")
  await activate(page.getByRole("button", { name: "Dados", exact: true }))

  // Recebimento is no longer part of the delivery form.
  await expect(page.getByRole("group", { name: "Recebimento" })).toHaveCount(0)
  await page.getByLabel("Telefone").fill("21 99999-0000")
  await page.getByLabel("Endereço").fill("Rua Teste das")
  await activate(page.getByRole("button", { name: /Rua Teste das Flores/ }).first())
  await expect(page.getByText("Jardim América · Rio de Janeiro")).toBeVisible()
  await page.getByRole("textbox", { name: "Número" }).fill("450")
  await expect(page.getByText("Número encontrado no mapa")).toBeVisible()
  // The CEP from the lookup is kept without asking, and map tools stay hidden.
  await expect(page.getByLabel("CEP")).toHaveCount(0)
  for (const hidden of ["Enquadrar", "Ver ponto", "Ampliar", "Norte"]) await expect(button(hidden)).toHaveCount(0)
  await expect(page.getByText("Usar coordenadas")).toHaveCount(0)
  for (const name of ["Sem número", "Confirmar ponto", "Corrigir no mapa"])
    expect((await button(name).boundingBox())!.height).toBeGreaterThanOrEqual(48)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: info.outputPath("delivery-address.png"), fullPage: true })
  await activate(button("Confirmar ponto"))

  // Correcting opens the full map tools; closing hides them again.
  await activate(button("Corrigir no mapa"))
  await expect(button("Enquadrar")).toBeVisible()
  await expect(button("Remover ponto")).toBeVisible()
  await activate(button("Fechar mapa"))
  await expect(button("Enquadrar")).toHaveCount(0)

  await activate(button("Ver pedido"))
  await activate(button("Continuar"))
  const collection = page.getByRole("group", { name: "Recebimento" })
  await expect(collection).toBeVisible()
  const submit = button("Adicionar à fila")
  await expect(submit).toBeDisabled()
  await activate(collection.getByRole("button", { name: /^Dinheiro/ }))
  await page.getByLabel("Troco para (R$)").fill("10,00")
  await expect(page.getByText("O valor para troco deve cobrir o pedido e a taxa.")).toBeVisible()
  await expect(submit).toBeDisabled()
  // The exact amount leaves the field empty; a note fills it in.
  const notes = page.getByRole("group", { name: "Preencher troco" }), exact = notes.getByRole("button", { name: "Valor exato" })
  await activate(exact)
  await expect(page.getByLabel("Troco para (R$)")).toHaveValue("")
  await expect(exact).toHaveAttribute("aria-pressed", "true")
  const fifty = notes.getByRole("button", { name: "R$ 50", exact: true })
  expect((await fifty.boundingBox())!.height).toBeGreaterThanOrEqual(48)
  await activate(fifty)
  await expect(fifty).toHaveAttribute("aria-pressed", "true")
  await expect(page.getByText("Levar R$ 10,00 de troco")).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: info.outputPath("delivery-checkout.png"), fullPage: true })
  await activate(submit)
  await expect(page.getByTestId("saved")).toContainText('"collection":"cash"')
  await expect(page.getByTestId("saved")).toContainText('"tendered":"50"')
  await expect(page.getByTestId("saved")).toContainText("Rua Teste das Flores, 450")
})

test("Já pago is chosen in the last step", async ({ page, hasTouch }) => {
  const activate = (locator: Locator) => hasTouch ? locator.tap() : locator.click()
  await mockAddresses(page)
  await page.goto("/tests/browser/delivery.html")
  await activate(page.getByRole("button", { name: "Dados", exact: true }))
  await page.getByLabel("Telefone").fill("21 99999-0000")
  await page.getByLabel("Endereço").fill("Avenida Fictícia, 10")
  await activate(page.getByRole("button", { name: "Ver pedido", exact: true }))
  await activate(page.getByRole("button", { name: "Continuar", exact: true }))
  await activate(page.getByRole("button", { name: "Já pago" }))
  await activate(page.getByRole("button", { name: "Pix", exact: true }))
  await activate(page.getByRole("button", { name: "Adicionar à fila" }))
  await expect(page.getByTestId("saved")).toContainText('"paid":"pix"')
})

test("A map tap takes Google's approximate number and keeps the pin", async ({ page, hasTouch }, info) => {
  const activate = (locator: Locator) => hasTouch ? locator.tap() : locator.click()
  const sent: unknown[] = []
  await page.route("**/api/map/info", route => route.fulfill({ status: 404, body: "" }))
  await page.route("**/api/addresses", route => {
    const body = route.request().postDataJSON()
    sent.push(body)
    // What the server returns when the local map has only the street and Google has a door nearby.
    if (body.action === "reverse") return route.fulfill({ json: [{ ...street, number: "212", source: "google", cep: "21240-030", point: body.point }] })
    return route.fulfill({ json: [] })
  })
  await page.goto("/tests/browser/delivery.html")
  await activate(page.getByRole("button", { name: "Dados", exact: true }))
  await activate(page.getByRole("button", { name: "Marcar no mapa", exact: true }))
  const map = page.locator(".maplibregl-canvas")
  await expect(map).toBeVisible()
  await activate(map)
  await expect(page.getByText("Número aproximado do Google Maps (online, demonstração)")).toBeVisible()
  await expect(page.getByRole("textbox", { name: "Número" })).toHaveValue("212")
  await expect(page.getByLabel("Endereço")).toHaveValue("Rua Teste das Flores")
  const reverse = sent.find(body => (body as { action: string }).action === "reverse") as { point: { lat: number; lng: number } }
  expect(Object.keys(reverse).sort()).toEqual(["action", "point"])
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: info.outputPath("map-tap-google-number.png"), fullPage: true })
})
