import assert from "node:assert/strict"
import type { Locator, Page } from "playwright"
import { browserTest } from "./browser.ts"
import { currentMenu, publish } from "../server/menu.ts"
import { saveOrder } from "../server/orders.ts"
import { audit, sale } from "./operations.ts"

// Sample rendered frames, including changes immediately following a tap that
// the browser's cumulative layout shift score excludes as user-initiated.
async function stableClick(page: Page, target: Locator, touch: boolean) {
  await target.evaluate(element => element.scrollIntoView({ block: "center" }))
  const box = await target.boundingBox()
  assert.ok(box && box.width >= 48 && box.height >= 48)
  const trace = await page.evaluateHandle(() => {
    const controls = [...document.querySelectorAll(
      ".entry-heading, .entry-checkout button, .entry-cart, .customize summary, .customize button, .customize input"
    )].filter(node => node.getBoundingClientRect().height)
    function dimensions(node: Element) {
      const { x, y, width, height } = node.getBoundingClientRect()
      return [x, y, width, height]
    }
    const initial = controls.map(dimensions)
    const moved = new Set<string>()
    let frame: number
    function measure() {
      controls.forEach((node, index) => {
        const rect = dimensions(node)
        if (rect.some((value, i) => value !== initial[index][i])) {
          moved.add(node.tagName + "." + node.className + " " + initial[index] + " → " + rect)
        }
      })
      frame = requestAnimationFrame(measure)
    }
    measure()
    return () => { cancelAnimationFrame(frame); return [...moved] }
  })
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  if (touch) await page.touchscreen.tap(x, y)
  else await page.mouse.click(x, y)
  const changes = await trace.evaluate(async stop => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    return stop()
  })
  await trace.dispose()
  assert.deepEqual(changes, [], "Movement at " + page.viewportSize()?.width + "px on " + await target.innerText())
}

await browserTest(async ({ screen, button, fit }) => {
  const menu = await currentMenu()
  const burger = menu.items.find(item => item.name === "X-duplo")!
  await publish({ version: menu.version, product: {
    name: "Combo teste", category: "Combos", base: 96, availability: "active",
    minutes: null, prices: {}, station: "Packing", parts: [], removable: [],
    components: [{ productId: burger.id, quantity: 2 }],
  } }, "test")
  const saved = await saveOrder(await sale(), audit, false)
  const page = await screen(1366, 768)
  const kiosk = await screen(768, 1024, "Kiosk")
  const sizes = [[390, 844], [320, 568], [844, 390], [768, 1024], [1024, 768], [1366, 768]] as const
  async function exercise(p: Page, mode: string) {
    await p.locator(".customize summary").filter({ hasText: "Retirar ingredientes" }).first().click()
    await p.locator(".customize summary").filter({ hasText: "Adicionais" }).first().click()
    const ingredients = p.locator(".remove-grid button")
    const extras = p.locator(".extra-row")
    const count = await ingredients.count()
    assert.ok(count > 0 && await extras.count() > 0)
    for (const [width, height] of sizes) {
      await p.setViewportSize({ width, height })
      await p.waitForFunction(() => !document.querySelector("dialog") ||
        document.querySelector("dialog")?.clientHeight === innerHeight)
      const touch = width < 1200
      const sample = mode === "cart" ? count : 1
      for (const pressed of [true, false]) {
        for (let i = 0; i < sample; i++) {
          const item = ingredients.nth(i)
          await stableClick(p, item, touch)
          assert.equal(await item.getAttribute("aria-pressed"), String(pressed))
        }
        if (pressed && mode === "cart") await fit(p, "removals-" + width)
      }
      for (let i = 0; i < (mode === "cart" ? await extras.count() : 1); i++) {
        const row = extras.nth(i)
        for (const index of [1, 0]) {
          await stableClick(p, row.locator("button").nth(index), touch)
          assert.equal(await row.locator(".quantity-control span").innerText(), String(index))
        }
      }
      console.log(mode, width, height, "stable")
    }
  }
  await button(page, "Novo pedido").click()
  await button(page, "Adicionar X-duplo").click()
  await exercise(page, "cart")
  await button(page, "Fechar").click()
  const order = page.locator(".order-row").filter({ hasText: "#" + saved.number })
  await order.locator("summary").click()
  await order.getByText("Corrigir itens").click()
  await page.locator(".draft-line .edit-line").first().click()
  await exercise(page, "correction")
  await button(page, "Fechar").click()
  await button(page, "Estoque").click()
  await button(page, "Custos").click()
  await page.getByRole("combobox", { name: "Produto" }).selectOption({ label: "X-duplo" })
  await exercise(page, "cost")
  await button(kiosk, "Comer aqui").tap()
  await button(kiosk, "Adicionar X-duplo").tap()
  await exercise(kiosk, "kiosk")
  await button(kiosk, "Cancelar pedido").tap()
  await kiosk.touchscreen.tap(4, 4)
  await button(kiosk, "Confirmar pedido").waitFor()
  await button(kiosk, "Combos").click()
  await button(kiosk, "Adicionar Combo teste").click()
  await exercise(kiosk, "combo")
})
