import { randomUUID } from "node:crypto"
import { expect, test, type Locator } from "@playwright/test"
import { menuVersion, session, signIn } from "./session"

test("Histórico finds a closed order of any day by name without accents or by phone", async ({ page, hasTouch }, info) => {
  const headers = await signIn(page)
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click()
  const button = (name: string) => page.getByRole("button", { name, exact: true })
  const customer = "José Conceição " + info.project.name
  const phone = info.project.name === "phone" ? "(21) 97777-0051" : "(21) 97777-0052"
  const now = new Date().toISOString()
  const created = await page.request.post("/api/orders", { headers, data: { ...session.draft, id: randomUUID(), menuVersion: await menuVersion(page, headers),
    createdAt: now, promisedAt: now, customer, source: "Phone", orderType: "Delivery", total: session.draft.total + 5,
    lines: session.draft.lines.map(line => ({ ...line, id: randomUUID() })),
    delivery: { phone, address: "Rua Fictícia, 50", reference: "", fee: "5.00", minutes: 30, collection: "pix", tendered: "" } } })
  expect(created.status()).toBe(201)
  const order = await created.json()
  const { delivery } = (await (await page.request.get("/api/orders", { headers })).json()).find((o: { id: string }) => o.id === order.id)
  const canceled = await page.request.post("/api/corrections", { headers, data: { action: "cancel", orderId: order.id, status: "new",
    revision: order.revision ?? 0, paymentId: null, deliveryVersion: delivery.version, reason: "Teste fictício", confirmed: true } })
  expect(canceled.ok(), await canceled.text()).toBe(true)

  await tap(button("Histórico"))
  await tap(button("Todos os dias"))
  const rows = page.getByRole("article")
  for (const query of ["jose conceicao " + info.project.name, phone.slice(5), "#" + order.number]) {
    await page.getByLabel("Buscar pedido").fill(query)
    await expect(rows).toHaveCount(1)
    await expect(rows).toContainText("#" + order.number)
  }
  await page.screenshot({ path: info.outputPath("history.png") })
  await page.getByLabel("Buscar pedido").fill("ninguém com este nome")
  await expect(page.getByText("Nenhum pedido encontrado.")).toBeVisible()
})
