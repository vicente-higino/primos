import { readFileSync } from "node:fs"
import { expect, test, type Page } from "@playwright/test"

// Written by tests/live/serve.ts before the app starts.
const session: { pairingCode: string; secret: string; login: string; orders: Record<"late" | "later" | "desktop" | "phone" | "desktopPaid" | "phonePaid", string> } =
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

test("adding a unit after Pix preserves the receipt and charges just the addition", async ({ page, hasTouch }, info) => {
  const headers = await signIn(page)
  const number = session.orders[info.project.name === "phone" ? "phonePaid" : "desktopPaid"]
  const read = async () => (await (await page.request.get("/api/orders", { headers })).json())
    .find((order: { number: string }) => order.number === number)
  const initial = await read()
  const row = page.getByRole("article").filter({ has: page.getByRole("heading", { name: new RegExp("^#" + number + "\\b") }) })
  const dialog = page.getByRole("dialog")
  const activate = async (name: string | RegExp) => {
    const target = dialog.getByRole("button", { name, exact: true })
    await (hasTouch ? target.tap() : target.click())
  }
  const details = row.getByRole("button", { name: /Detalhes/ })
  const options = { position: { x: 32, y: 25 } }
  await (hasTouch ? details.tap(options) : details.click(options))
  await activate("Editar pedido")
  await activate("Aumentar " + initial.lines[0].name)
  await activate("Revisar correção")
  await expect(dialog.getByText(/Saldo a receber/)).toBeVisible()
  await dialog.getByLabel("Motivo").fill("Mais uma unidade")
  await activate("Salvar correção")
  await expect(row.getByText(/A receber R\$/)).toBeVisible()
  const revised = await read()
  expect(revised).toMatchObject({ paid: false, status: "preparing", total: 2 * initial.total, receipt: initial.receipt })
  for (const { station } of revised.stationTasks) {
    for (const status of ["preparing", "ready"]) {
      const response = await page.request.patch("/api/orders/" + revised.id + "/stations/" + station,
        { headers, data: { status, revision: revised.revision } })
      expect(response.ok()).toBe(true)
    }
  }
  const handoff = row.getByRole("button", { name: "Receber e finalizar" })
  await (hasTouch ? handoff.tap() : handoff.click())
  await expect(dialog.getByText("Saldo a receber")).toBeVisible()
  await activate("Dinheiro")
  await activate("Valor exato")
  await expect(dialog.getByLabel("Valor recebido (R$)")).toHaveValue(initial.total.toFixed(2).replace(".", ","))
  await page.screenshot({ path: info.outputPath("checkout.png") })
  await activate(/^Registrar Dinheiro e finalizar/)
  await expect(page.getByText(`Pagamento registrado e pedido finalizado · #${number}`)).toBeVisible()
  await expect(row).toHaveCount(0)
  expect(await read()).toMatchObject({ paid: true, status: "completed", receipt: { remaining: initial.total * 2,
    parts: [{ method: "cash", remaining: initial.total }, initial.receipt] } })
})
