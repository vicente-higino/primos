import { expect, test } from "@playwright/test"
import { session } from "./session"

test("the Delivery screen receives a prepaid delivery into the drawer opened at the front", async ({ page, hasTouch }, info) => {
  const errors: string[] = []
  page.on("pageerror", error => errors.push(error.message))
  const device = { authorization: "Bearer " + session.deliveryDevice }
  const login = await page.request.post("/api/session", { headers: device, data: { login: "entregas", secret: session.desk } })
  expect(login.ok()).toBe(true)
  const { token } = await login.json()
  await page.addInitScript(([deviceToken, staff]) => {
    localStorage.setItem("primos-device-token-v1", deviceToken)
    sessionStorage.setItem("primos-staff", staff)
  }, [session.deliveryDevice, token])
  await page.goto("/")
  await expect(page.getByRole("heading", { name: "Entregas", exact: true })).toBeVisible()
  const activate = (target: ReturnType<typeof page.getByRole>) => hasTouch ? target.tap() : target.click()

  const number = session.deliveries[info.project.name as "desktop" | "phone"]
  const row = page.getByRole("article").filter({ has: page.getByRole("heading", { name: new RegExp(`^#${number}\\b`) }) })
  await expect(row).toContainText("Pagar antes da saída")
  const receive = row.getByRole("button", { name: "Receber", exact: true })
  expect((await receive.boundingBox())!.height).toBeGreaterThanOrEqual(48)
  await activate(receive)

  const dialog = page.getByRole("dialog")
  await expect(dialog.getByRole("heading", { name: new RegExp(`Receber #${number}`) })).toBeVisible()
  await expect(dialog).toContainText("Caixa aberto · gerente")
  await activate(dialog.getByRole("button", { name: "Dinheiro", exact: true }))
  await activate(dialog.getByRole("button", { name: "Valor exato", exact: true }))
  const submit = dialog.getByRole("button", { name: /^Registrar Dinheiro · R\$/ })
  expect((await submit.boundingBox())!.height).toBeGreaterThanOrEqual(48)
  await expect(submit).toBeEnabled()
  await page.screenshot({ path: info.outputPath("receive-dialog.png"), animations: "disabled" })
  await activate(submit)

  await expect(page.getByText(`Pagamento registrado · #${number}`)).toBeVisible()
  await expect(dialog).toHaveCount(0)
  await expect(row).toContainText("Pago")
  await expect(row.getByRole("button", { name: "Receber", exact: true })).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)

  const listed = await page.request.get("/api/orders", { headers: { ...device, "x-staff-session": token } })
  const order = (await listed.json()).find((o: { number: string }) => o.number === number)
  expect(order).toMatchObject({ paid: true, receipt: { method: "cash" } })
  expect(errors).toEqual([])
})
