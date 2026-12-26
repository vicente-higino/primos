import { randomUUID } from "node:crypto"
import { expect, test, type Locator } from "@playwright/test"
import type { Inventory } from "../../src/stock"
import { session } from "./session"

test("a cook records a batch and a loss on the kitchen screen with a PIN", async ({ page, hasTouch }, info) => {
  const tap = (loc: Locator) => hasTouch ? loc.tap() : loc.click(), tag = info.project.name
  const enter = async (login: string, secret: string) => { const reply = await page.request.post("/api/session", { data: { login, secret } }); expect(reply.ok(), await reply.text()).toBe(true); const s = await reply.json(); return { authorization: "Bearer " + s.deviceToken, "x-staff-session": s.token } }
  const post = async (path: string, headers: Record<string, string>, data: object) => { const reply = await page.request.post("/api/" + path, { headers, data }); expect(reply.ok(), path + " " + await reply.text()).toBe(true); return reply.json() }
  const headers = await enter(session.login, session.secret), read = async (): Promise<Inventory> => (await page.request.get("/api/inventory", { headers })).json()
  const stock = async (body: object) => post("inventory", headers, { requestId: randomUUID(), ...body }), of = async (name: string) => (await read()).items.find(i => i.name === name)!
  const tomato = "Tomate tela " + tag, sauce = "Molho tela " + tag
  await stock({ action: "opening", name: tomato, unit: "g", quantity: "5000", minimum: "0", cost: "0,01" })
  await stock({ action: "opening", name: sauce, unit: "ml", quantity: "0", minimum: "0", cost: "0" })
  await stock({ action: "recipe", expected: null, id: (await of(sauce)).id, yield: "1500", parts: [{ id: (await of(tomato)).id, quantity: "2000" }] })
  await post("pin", await enter("cook", session.cook), { secret: session.cook, pin: "7391" })
  const { token } = await post("device/dedicate", await enter(session.login, session.secret), { deviceName: "Produção " + tag, assignment: "Grill", otherStations: [] })

  await page.addInitScript(device => localStorage.setItem("primos-device-token-v1", device), token as string)
  await page.goto("/")
  await tap(page.getByRole("button", { name: "Produção", exact: true }))
  const dialog = page.getByRole("dialog"), save = dialog.getByRole("button", { name: "Registrar produção" }), pin = dialog.getByLabel("PIN", { exact: true })
  await tap(dialog.getByRole("button", { name: sauce }))
  await expect(dialog.getByRole("textbox", { name: "Rendeu (ml)" })).toHaveValue("1500")
  await expect(save).toBeDisabled(); await expect(dialog).not.toContainText(/R\$|Custo/)
  await dialog.getByLabel("Usuário").fill("cook"); await pin.fill("1111"); await tap(save)
  await expect(dialog.getByRole("alert")).toContainText("Confira o usuário e o PIN"); await expect(pin).toHaveValue("")
  await pin.fill("7391"); await page.screenshot({ path: info.outputPath("pin.png") })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  // The first answer is lost after the server saved it. The PIN stays for the second try.
  let lost = 0
  await page.route("**/api/production", async route => { if (route.request().method() === "POST" && !lost++) { await route.fetch(); return route.abort() } return route.fallback() })
  await tap(save)
  const again = dialog.getByText("a produção não será duplicada"), done = dialog.getByText(sauce + " registrado.")
  await expect(done.or(again)).toBeVisible(); if (await again.isVisible()) await tap(save)
  await expect(done).toBeVisible(); await expect(dialog.getByText(/· cook/).first()).toBeVisible()
  expect([(await of(tomato)).onHand, (await of(sauce)).onHand]).toEqual([3000, 1500])
  // The next batch keeps who it was, never the PIN.
  await tap(dialog.getByRole("button", { name: sauce })); await expect(dialog.getByLabel("Usuário")).toHaveValue("cook"); await expect(pin).toHaveValue("")
  await page.screenshot({ path: info.outputPath("next.png") })

  await tap(dialog.getByRole("button", { name: "Voltar" })); await tap(dialog.getByRole("button", { name: "Fechar" }))
  await tap(page.getByRole("button", { name: "Perdas", exact: true }))
  const record = dialog.getByRole("button", { name: "Registrar perda" })
  await dialog.getByLabel("Buscar ingrediente").fill(tomato); await tap(dialog.getByRole("button", { name: new RegExp("^" + tomato) }))
  await tap(dialog.getByRole("button", { name: "200", exact: true })); await expect(dialog.getByRole("textbox", { name: "Quantidade (g)" })).toHaveValue("200"); await tap(dialog.getByRole("button", { name: "Queimou" }))
  await expect(record).toBeDisabled(); await dialog.getByLabel("Usuário").fill("cook")
  await pin.fill("1111"); await tap(record)
  await expect(dialog.getByRole("alert")).toContainText("Confira o usuário e o PIN"); await expect(pin).toHaveValue("")
  await pin.fill("7391"); await page.screenshot({ path: info.outputPath("loss.png") })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await tap(record); await expect(dialog).toContainText("Perda de " + tomato + " registrada.")
  await expect(dialog.getByText(/· cook/).first()).toBeVisible(); expect((await of(tomato)).onHand).toBe(2800)
})
