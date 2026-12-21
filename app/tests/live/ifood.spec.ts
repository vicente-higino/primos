import { expect, test, type Locator, type Page } from "@playwright/test"
import { signIn } from "./session"

type Inbox = { orders: { id: string; displayId: string; state: string; order: { number: string } | null }[] }

test("iFood demo: accept, match an unknown item, refuse and recover from an outage", async ({ page, hasTouch }, info) => {
  const headers = await signIn(page)
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click()
  const button = (name: string, scope: Page | Locator = page) => scope.getByRole("button", { name, exact: true })
  const inbox = async (): Promise<Inbox> => (await page.request.get("/api/ifood", { headers })).json()
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
  // The desktop and phone projects share one server, so follow the order each step created.
  async function example(name: string) {
    const known = new Set((await inbox()).orders.map(o => o.id))
    await tap(button(name))
    let created: Inbox["orders"][number] | undefined
    await expect.poll(async () => { created = (await inbox()).orders.find(o => !known.has(o.id)); return !!created }).toBe(true)
    return page.getByRole("article", { name: new RegExp("#" + created!.displayId) })
  }
  await tap(button("iFood"))
  await expect(page.getByRole("heading", { name: "iFood · Simulação" })).toBeVisible()

  const paid = await example("Entrega paga")
  await expect(paid).toContainText("Pago no iFood")
  await expect(paid).toContainText("Aceitar em até")
  // Waiting orders are announced on the other screens.
  await tap(button("Pedidos"))
  await expect(page.getByRole("alert").filter({ hasText: "para aceitar" })).toBeVisible()
  await tap(button("Ver iFood"))
  const accept = button("Aceitar pedido", paid)
  expect((await accept.boundingBox())!.height).toBeGreaterThanOrEqual(48)
  await page.screenshot({ path: info.outputPath("waiting.png"), fullPage: true })
  await tap(accept)
  await expect(paid).toContainText("Confirmação · enviado")
  await expect(paid).toContainText("Pedido #")

  const unknown = await example("Item sem cadastro")
  await expect(button("Aceitar pedido", unknown).or(unknown.getByText(/Pedido #/))).toBeVisible()
  if (await unknown.getByLabel("Produto no cardápio").isVisible()) {
    await expect(button("Aceitar pedido", unknown)).toBeDisabled()
    await page.screenshot({ path: info.outputPath("unknown.png"), fullPage: true })
    await unknown.getByLabel("Produto no cardápio").selectOption({ label: "Cachorro quente (20cm)" })
  }
  // The choice iFood did not send has to be made here, even when the product is already known.
  await tap(button("Linguiça", unknown))
  await expect(unknown).toContainText("Molho verde")
  await tap(button("Derrubar conexão"))
  await expect(page.getByText(/Sem conexão com o iFood\./)).toBeVisible()
  await tap(button("Aceitar pedido", unknown))
  await expect(unknown).toContainText("Confirmação · aguardando envio")
  await page.screenshot({ path: info.outputPath("offline.png"), fullPage: true })
  await tap(button("Restaurar conexão"))
  await expect(unknown).toContainText("Confirmação · enviado")

  const refused = await example("Retirada")
  await tap(button("Recusar", refused))
  await expect(button("Recusar pedido", refused)).toBeDisabled()
  await tap(button("Item indisponível", refused))
  await tap(button("Recusar pedido", refused))
  await expect(refused).toContainText("Cancelamento · enviado")

  await tap(button("Cancelar pedido", paid))
  await tap(button("Sem motoboy", paid))
  await tap(button("Cancelar pedido", paid))
  await expect(paid).toContainText("Cancelado")
  expect(await fits()).toBe(true)
  await page.screenshot({ path: info.outputPath("handled.png"), fullPage: true })

  await tap(button("Pedidos"))
  await expect(page.getByText(/iFood #\d{4}/).first()).toBeVisible()
  expect(await fits()).toBe(true)
  await page.screenshot({ path: info.outputPath("orders.png"), fullPage: true })
})
