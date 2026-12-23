import { expect, test, type Page } from "@playwright/test"
import { signIn } from "./session"

/** Holds the answers of one address until released, as a slow connection would. */
async function hold(page: Page, path: RegExp) {
  let release = () => {}
  const wait = new Promise<void>(done => { release = done })
  await page.route(path, async route => { await wait; await route.continue().catch(() => {}) })
  return release
}

/** The wheel and its line share the middle of the area they fill, and nothing scrolls sideways. */
async function centred(page: Page, text: string) {
  const status = page.getByRole("status").filter({ hasText: text })
  await expect(status).toBeVisible()
  await expect(status).toHaveCSS("opacity", "1")
  const off = await status.evaluate(box => {
    const middle = (r: DOMRect) => r.left + r.width / 2, home = middle(box.parentElement!.getBoundingClientRect())
    const line = document.createRange()
    line.selectNodeContents(box.lastElementChild!)
    return [middle(box.firstElementChild!.getBoundingClientRect()), middle(line.getBoundingClientRect())].map(x => Math.abs(x - home))
  })
  expect(Math.max(...off), text + " off centre by " + off).toBeLessThan(3)
  expect(await status.locator("[aria-hidden]").evaluate(wheel => wheel.getAnimations().length)).toBeGreaterThan(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
}

test("screens that are still loading show a centred wheel and say what is happening", async ({ page, hasTouch }, info) => {
  await signIn(page)
  const press = (name: string, group: string) => {
    const target = page.getByRole(group === "Visualização" ? "navigation" : "group", { name: group }).getByRole("button", { name, exact: true })
    return hasTouch ? target.tap() : target.click()
  }
  for (const [name, path, text] of [["Estoque", /\/api\/inventory(\?|$)/, "Carregando estoque…"], ["Financeiro", /\/api\/financial\/lists/, "Carregando o Financeiro…"], ["Clientes", /\/api\/crm\/lists/, "Carregando clientes…"]] as const) {
    const release = await hold(page, path)
    await press(name, "Visualização")
    await centred(page, text)
    await page.screenshot({ path: info.outputPath(name + ".png") })
    release()
    await expect(page.getByText(text)).toHaveCount(0)
  }
  const release = await hold(page, /\/api\/printers(\?|$)/)
  await press("Gestão", "Visualização")
  await press("Impressoras", "Seções da gestão")
  await centred(page, "Carregando impressoras…")
  await page.screenshot({ path: info.outputPath("Impressoras.png") })
  release()
  await expect(page.getByText("Carregando impressoras…")).toHaveCount(0)
})

test("the first screen says it is loading the queue", async ({ page }, info) => {
  await signIn(page)
  const release = await hold(page, /\/api\/(state|orders|live|events)/)
  await page.reload()
  await centred(page, "Carregando a fila…")
  await page.screenshot({ path: info.outputPath("fila.png") })
  release()
  await expect(page.getByText("Carregando a fila…")).toHaveCount(0)
})
