import { randomUUID } from "node:crypto"
import { expect, test } from "@playwright/test"
import { menuVersion, session, signIn } from "./session"

// A request still being answered here when a test ends would fail the test.
test.afterEach(({ context }) => Promise.all(context.pages().map(page => page.unrouteAll({ behavior: "ignoreErrors" }))))

test("a payment committed with its answer lost is found after a refresh and charged once", async ({ page, hasTouch }, info) => {
  const headers = await signIn(page)
  const created = await page.request.post("/api/orders", { headers, data: { ...session.draft, id: randomUUID(), customer: "Teste interrupção",
    menuVersion: await menuVersion(page, headers), lines: session.draft.lines.map(line => ({ ...line, id: randomUUID() })) } })
  expect(created.ok(), await created.text()).toBe(true)
  const { id, number } = await created.json()
  const read = async () => (await (await page.request.get("/api/orders", { headers })).json()).find((o: { id: string }) => o.id === id)
  const activate = (target: ReturnType<typeof page.getByRole>) => hasTouch ? target.tap() : target.click()

  // The server records the payment, then the connection drops before the answer and stays down for the check.
  let sent = 0
  await page.route("**/api/cash", async route => { sent++; await route.fetch(); await route.abort("connectionreset") })
  await page.route("**/api/cash/requests/*", route => route.abort("connectionreset"))
  const row = page.getByRole("article").filter({ has: page.getByRole("heading", { name: new RegExp(`^#${number}\\b`) }) })
  await activate(row.getByRole("button", { name: "Receber", exact: true }))
  const dialog = page.getByRole("dialog")
  await activate(dialog.getByRole("button", { name: "Pix", exact: true }))
  await activate(dialog.getByRole("button", { name: /^Registrar Pix/ }))
  await expect(page.getByRole("alert", { name: "Situação: Pagamento" })).toContainText("Não cobre de novo")
  await page.screenshot({ path: info.outputPath("unconfirmed.png"), animations: "disabled" })

  await page.unroute("**/api/cash/requests/*")
  await page.reload()
  const found = page.getByRole("status", { name: "Situação: Pagamento" })
  await expect(found).toContainText("registrado no servidor")
  await expect(found).toContainText(`#${number} · Pix`)
  await activate(found.getByRole("button", { name: "Entendi" }))
  expect(sent).toBe(1)
  const order = await read()
  expect(order).toMatchObject({ paid: true, receipt: { method: "pix", remaining: order.total } })
  expect(order.receipt.parts).toBeUndefined()
})
