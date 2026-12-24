import { randomUUID } from "node:crypto"
import { expect, test, type Locator, type Page } from "@playwright/test"
import type { Inventory } from "../../src/stock"
import { openView } from "../management"
import { signIn } from "./session"

const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
async function prepare(page: Page) {
  const headers = await signIn(page)
  const read = async (): Promise<Inventory> => (await page.request.get("/api/inventory", { headers })).json()
  const send = async (body: object) => { const r = await page.request.post("/api/inventory", { headers, data: { requestId: randomUUID(), ...body } }); expect(r.ok(), await r.text()).toBe(true) }
  const of = async (name: string) => (await read()).items.find(i => i.name === name)!
  return { headers, read, send, of }
}

test("a full count in kg is saved as it goes, reviewed and applied", async ({ page, hasTouch }, info) => {
  const tap = (loc: Locator) => hasTouch ? loc.tap() : loc.click()
  const { send, of } = await prepare(page), tag = " contagem " + info.project.name
  const flour = "Farinha" + tag, cans = "Lata" + tag
  await send({ action: "opening", name: flour, unit: "g", quantity: "25000", minimum: "0", cost: "0,005" })
  await send({ action: "opening", name: cans, unit: "un", quantity: "24", minimum: "0", cost: "3" })
  await openView(page, "Estoque", tap)
  await tap(page.getByRole("button", { name: "Contagem", exact: true }))
  // The other project may have left one open: they share a database, and one count is open at a time.
  const begin = page.getByRole("button", { name: "Começar contagem" }), title = page.getByRole("heading", { name: /^Contagem #/ })
  await expect(begin.or(title)).toBeVisible()
  if (await begin.isVisible()) await tap(begin)
  await page.getByRole("searchbox", { name: "Buscar ingrediente" }).or(page.getByLabel("Buscar ingrediente")).first().fill(tag.trim())
  await tap(page.getByRole("button", { name: "kg e L" }))
  await page.getByLabel(`Quantidade de ${flour} em kg`).fill("23,5")
  await page.keyboard.press("Enter")
  await expect(page.getByLabel(`Quantidade de ${cans} em un`)).toBeFocused()
  await page.getByLabel(`Quantidade de ${cans} em un`).fill("24")
  await expect(page.getByRole("listitem").filter({ hasText: flour })).toContainText("Contado")
  expect(await fits(page)).toBe(true)
  await page.screenshot({ path: info.outputPath("contagem.png") })
  await tap(page.getByRole("button", { name: "Conferir diferenças" }))
  await expect(page.getByText("Contado 23,5 kg · previsto 25 kg")).toBeVisible()
  await expect(page.getByText("-1,5 kg")).toBeVisible()
  expect((await of(flour)).onHand).toBe(25000)
  expect(await fits(page)).toBe(true)
  await page.screenshot({ path: info.outputPath("conferir.png") })
  await tap(page.getByRole("button", { name: "Aplicar contagem" }))
  await expect(page.getByText("Contagem aplicada.")).toBeVisible()
  expect([(await of(flour)).onHand, (await of(cans)).onHand]).toEqual([23500, 24])
})
