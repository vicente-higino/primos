import { readFileSync } from "node:fs"
import { expect, test, type Page } from "@playwright/test"

// Written by tests/live/serve.ts before the app starts.
const session: { pairingCode: string; secret: string; login: string; orders: Record<"late" | "later" | "desktop" | "phone", string> } =
  JSON.parse(readFileSync("node_modules/.tmp/live/session.json", "utf8"))

/** Pairs this browser as a general screen and signs in the fictional manager, as a person would at the counter. */
async function signIn(page: Page) {
  const paired = await page.request.post("/api/pair", { data: { pairingCode: session.pairingCode, deviceName: "Playwright" } })
  expect(paired.ok()).toBe(true)
  const { token } = await paired.json()
  const login = await page.request.post("/api/session", { headers: { authorization: "Bearer " + token },
    data: { login: session.login, secret: session.secret } })
  expect(login.ok()).toBe(true)
  const staff = (await login.json()).token
  await page.addInitScript(([device, staffToken]) => {
    localStorage.setItem("primos-device-token-v1", device)
    sessionStorage.setItem("primos-staff", staffToken)
  }, [token, staff])
  await page.goto("/")
  await expect(page.getByText("Servidor conectado").first()).toBeVisible()
  return { authorization: "Bearer " + token, "x-staff-session": staff }
}

test("Receber e finalizar pays a ready counter order in the Caixa and completes it", async ({ page, hasTouch }, info) => {
  const errors: string[] = []
  page.on("pageerror", error => errors.push(error.message))
  const headers = await signIn(page)
  const activate = (name: string, scope = page.locator("body")) => {
    const target = scope.getByRole("button", { name, exact: true })
    return hasTouch ? target.tap() : target.click()
  }
  const number = session.orders[info.project.name as "desktop" | "phone"]
  const rows = page.locator("section[aria-label='Pedidos da fila'] article")
  const row = rows.filter({ has: page.getByRole("heading", { name: new RegExp(`^#${number}\\b`) }) })

  // Ready orders first, then late ones, then the rest by deadline.
  const headings = await rows.getByRole("heading").allInnerTexts()
  const at = (n: string) => headings.findIndex(text => text.startsWith("#" + n + " "))
  expect(at(number)).toBeGreaterThanOrEqual(0)
  expect(at(number)).toBeLessThan(at(session.orders.late))
  expect(at(session.orders.late)).toBeLessThan(at(session.orders.later))
  await expect(page.locator("article[data-late]")).toHaveCount(1)
  await expect(page.locator("article[data-late]")).toContainText("min de atraso")
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)

  const handoff = row.getByRole("button", { name: "Receber e finalizar" })
  expect((await handoff.boundingBox())!.height).toBeGreaterThanOrEqual(48)
  await (hasTouch ? handoff.tap() : handoff.click())
  const dialog = page.getByRole("dialog")
  await expect(dialog.getByRole("heading", { name: new RegExp(`Receber #${number}`) })).toBeVisible()
  await activate("Pix", dialog)
  await activate((await dialog.getByRole("button", { name: /^Registrar Pix e finalizar · R\$/ }).innerText()).trim(), dialog)

  await expect(page.getByText(`Pagamento registrado e pedido finalizado · #${number}`)).toBeVisible()
  await expect(page.getByRole("heading", { name: "Pedidos", exact: true })).toBeVisible()
  await expect(row).toHaveCount(0)
  // The confirmation sits at the top of the queue, so the screen must be back there.
  expect(await page.evaluate(() => scrollY)).toBe(0)

  const listed = await page.request.get("/api/orders", { headers })
  const order = (await listed.json()).find((o: { number: string }) => o.number === number)
  expect(order).toMatchObject({ status: "completed", paid: true, receipt: { method: "pix" } })
  expect(errors).toEqual([])
})
