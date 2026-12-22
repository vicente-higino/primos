import { expect, test, type Locator, type Page } from "@playwright/test"
import { session, signIn } from "./session"

type Stop = { name: string; problem: string }

/** Presses Tab until focus leaves the page or repeats, noting stops that are hidden, covered or without a focus mark. */
async function walk(page: Page, limit = 90) {
  const stops: Stop[] = []
  for (let i = 0; i < limit; i++) {
    await page.keyboard.press("Tab")
    // Focus styles fade in.
    await page.waitForTimeout(40)
    const stop = await page.evaluate(() => {
      const element = document.activeElement as HTMLElement | null
      if (!element || element === document.body) return null
      if (element.dataset.walked) return null
      element.dataset.walked = "yes"
      const box = element.getBoundingClientRect()
      const name = (element.getAttribute("aria-label") || element.textContent || element.getAttribute("placeholder") || element.tagName).trim().slice(0, 50)
      const x = Math.min(Math.max(box.left + box.width / 2, 0), innerWidth - 1), y = Math.min(Math.max(box.top + Math.min(box.height / 2, 24), 0), innerHeight - 1)
      const hit = document.elementFromPoint(x, y)
      const outside = box.bottom <= 0 || box.top >= innerHeight || box.right <= 0 || box.left >= innerWidth
      const marked = (node: Element | null) => { if (!node) return false; const s = getComputedStyle(node); return (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== "none" }
      const field = element.closest(".MuiInputBase-root")
      const border = field?.querySelector("fieldset")
      const visible = marked(element) || marked(field) || (!!border && parseFloat(getComputedStyle(border).borderTopWidth) >= 2)
      return { name, problem: outside ? "off screen" : hit && !element.contains(hit) && !hit.contains(element) && !field?.contains(hit) ? "covered by " + hit.tagName + " " + (hit.textContent ?? "").slice(0, 30)
        : !visible ? "no focus mark" : "" }
    })
    if (!stop) break
    stops.push(stop)
  }
  return stops
}
const problems = (stops: Stop[]) => stops.filter(stop => stop.problem)

test("Caixa, Cozinha and Cardápio are reachable with the keyboard alone", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "keyboards belong to the cashier screen")
  await signIn(page)
  const press = async (name: string | RegExp) => { await page.getByRole("button", { name, exact: true }).first().focus(); await page.keyboard.press("Enter") }

  await press("Caixa")
  await expect(page.getByRole("heading", { level: 1, name: "Caixa" })).toBeVisible()
  const cash = await walk(page)
  expect(problems(cash)).toEqual([])
  expect(cash.length).toBeGreaterThan(5)
  const row = page.getByRole("group", { name: "Pedidos a receber" }).getByRole("button").first()
  await row.focus()
  await page.keyboard.press("Enter")
  const dialog = page.getByRole("dialog")
  await expect(dialog).toBeVisible()
  expect(problems(await walk(page))).toEqual([])
  await page.keyboard.press("Escape")
  await expect(dialog).toHaveCount(0)
  await expect(row).toBeFocused()

  await press("Cozinha")
  await expect(page.getByRole("heading", { level: 1, name: "Cozinha" })).toBeVisible()
  expect(problems(await walk(page))).toEqual([])
  const ticket = page.getByRole("article").filter({ has: page.getByRole("button", { name: "Iniciar preparo" }) }).first()
  const title = await ticket.getByRole("heading").textContent()
  await ticket.getByRole("button", { name: "Iniciar preparo" }).focus()
  await page.keyboard.press("Enter")
  const done = page.getByRole("article").filter({ hasText: title! }).getByRole("button", { name: "Marcar como pronto" })
  await expect(done).toBeEnabled()
  await expect(done, "the next step keeps the keyboard's place").toBeFocused()

  await press("Cardápio")
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
  expect(problems(await walk(page))).toEqual([])
})

test("The Totem takes an order with the keyboard alone", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "one keyboard pass is enough")
  await page.addInitScript(device => localStorage.setItem("primos-device-token-v1", device), session.kioskDevice)
  await page.goto("/")
  const press = async (target: Locator) => { await target.focus(); await page.keyboard.press("Enter") }
  await press(page.getByRole("button", { name: "Para levar" }))
  await expect(page.getByRole("heading", { name: "Onde vai comer?" })).toHaveCount(0)
  expect(problems(await walk(page))).toEqual([])
  await press(page.getByRole("button", { name: "Adicionar " + session.draft.lines[0].name, exact: true }))
  const confirm = page.getByRole("button", { name: /^Confirmar pedido/ })
  await expect(confirm).toBeEnabled()
  expect(problems(await walk(page))).toEqual([])
  await press(confirm)
  await expect(page.getByRole("status").filter({ hasText: "Pedido" })).toBeVisible()
  await expect(page.getByRole("button", { name: "Concluir" })).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(page.getByRole("heading", { name: "Onde vai comer?" })).toBeVisible()
})
