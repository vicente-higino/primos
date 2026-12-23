import { expect, test, type Page } from "@playwright/test"
import { addBurger, session } from "./session"

const sizes = [[320, 568], [390, 844], [844, 390], [820, 1180], [1180, 820], [1366, 768], [390, 420]] as const
/** Nothing wider than the screen, every control big enough to touch, and the main action in reach. */
async function sound(page: Page, name: string) {
  const found = await page.evaluate(() => {
    const seen = (e: Element) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && !e.closest(".maplibregl-map, .hidden") }
    const small = [...document.querySelectorAll("button, a, summary, input, [role=radio], [role=checkbox]")].filter(seen).filter(e => { const r = (e.matches("input[type=checkbox]") ? e.closest("label") ?? e : e).getBoundingClientRect(); return r.height < 44 || r.width < 44 }).map(e => e.outerHTML.slice(0, 120))
    return { wide: document.documentElement.scrollWidth - innerWidth, small, unnamed: [...document.querySelectorAll("button, a, input")].filter(seen).filter(e => !(e.textContent?.trim() || e.getAttribute("aria-label") || (e as HTMLInputElement).labels?.length)).map(e => e.outerHTML.slice(0, 120)) }
  })
  expect.soft(found.wide, name + " sideways").toBeLessThanOrEqual(0); expect.soft(found.small, name + " small").toEqual([]); expect.soft(found.unnamed, name + " unnamed").toEqual([])
}
test("fits every size", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "sizes are set here")
  await page.goto("/"); await addBurger(page); await page.goto("/p/" + session.combo.id); await page.getByRole("button", { name: /Adicionar/ }).click()
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height })
    for (const path of ["/", "/p/" + session.pizza.id, "/carrinho", "/finalizar", "/conta", "/sobre", "/mesa/x"]) {
      await page.goto(path); await expect(page.getByRole("heading", { level: 1 })).toBeVisible(); await page.waitForTimeout(80)
      await sound(page, `${width}×${height} ${path}`)
    }
  }
})
test("works with the keyboard alone", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "keyboard")
  await page.goto("/p/" + session.burger.id)
  const add = page.getByRole("button", { name: /Adicionar ao carrinho/ })
  for (let i = 0; i < 40 && !await add.evaluate(e => e === document.activeElement); i++) await page.keyboard.press("Tab")
  await expect(add).toBeFocused(); expect(await add.evaluate(e => getComputedStyle(e).outlineStyle)).toBe("solid")
  await page.keyboard.press("Enter"); await page.goto("/carrinho"); await expect(page.getByText(session.burger.name).first()).toBeVisible()
})
test("shares a product without private pages", async ({ page }) => {
  const html = await (await page.request.get("/p/" + session.burger.id)).text()
  expect(html).toContain(`<title>${session.burger.name} · Primos Teste</title>`); expect(html).toContain('property="og:title"'); expect(html).toContain("noindex")
  const hidden = await page.request.get("/pedido"); expect(hidden.headers()["x-robots-tag"]).toContain("noindex"); expect(await hidden.text()).not.toContain("og:title")
  expect(await (await page.request.get("/robots.txt")).text()).toBe("User-agent: *\nDisallow: /\n")
  const manifest = await (await page.request.get("/manifest.webmanifest")).json(); expect(manifest).toMatchObject({ name: "Primos Teste", scope: "/", display: "standalone" })
})
