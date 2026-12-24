import assert from "node:assert/strict"
import type { Locator, Page } from "playwright"
import { browserTest, openDetails } from "./browser.ts"
import { currentMenu, publish } from "../server/menu.ts"
import { saveOrder } from "../server/orders.ts"
import { audit, sale } from "./operations.ts"

// Sample rendered frames, including changes immediately following a tap that
// the browser's cumulative layout shift score excludes as user-initiated.
async function movement(page: Page, target: Locator, touch: boolean) {
  await target.evaluate(element => element.scrollIntoView({ block: "center" }))
  const box = await target.boundingBox()
  assert.ok(box && box.width >= 48 && box.height >= 48)
  const trace = await page.evaluateHandle(() => {
    const controls = [...document.querySelectorAll(
      "form header, form section[aria-label='Itens do pedido'], form [data-next], details summary, details button, details input"
    )].filter(node => node.getBoundingClientRect().height)
    if (controls.length < 3) throw new Error("Nothing to measure")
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
  return changes
}

async function stableClick(page: Page, target: Locator, touch: boolean) {
  assert.deepEqual(await movement(page, target, touch), [], "Movement at " + page.viewportSize()?.width + "px on " + await target.innerText())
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
    const part = (name: string) => p.locator("details").filter({ has: p.locator("summary", { hasText: name }) }).first()
    for (const section of [part("Retirar ingredientes"), part("Adicionais")])
      // Staff screens start with both open; the Totem starts folded.
      if (!await section.evaluate(element => (element as HTMLDetailsElement).open)) await section.locator("summary").click()
    const ingredients = part("Retirar ingredientes").locator("button")
    const extras = part("Adicionais").locator("div:has(> button[aria-label^='Mais 1'])")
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
        for (const [name, count] of [[/^Acrescentar /, "1"], [/^Diminuir /, "0"]] as const) {
          await stableClick(p, row.getByRole("button", { name }), touch)
          assert.equal(await row.locator("div > span").innerText(), count)
        }
      }
      console.log(mode, width, height, "stable")
    }
  }
  await button(page, "Novo pedido").click()
  await button(page, "Adicionar X-duplo").click()
  // Known issue: Fixar combinação comes and goes below the items with the first choice, so the list shrinks and jumps
  // when it is scrolled to its end. When this fails, the issue is fixed: delete it and the first customised item below.
  const customise = page.locator("details").filter({ hasText: "Adicionais" })
  await page.setViewportSize({ width: 768, height: 1024 })
  await customise.getByRole("button", { name: /^Acrescentar / }).last().click()
  assert.notDeepEqual(await movement(page, customise.getByRole("button", { name: /^Diminuir / }).last(), false), [])
  // One customised item keeps Fixar combinação in place, so everything else is still held to no movement at all.
  await page.locator("details").filter({ hasText: "Retirar ingredientes" }).getByRole("button").first().click()
  await button(page, "Fixar combinação").waitFor()
  await button(page, "Adicionar X-duplo").click()
  await exercise(page, "cart")
  await button(page, "Fechar").click()
  await (await openDetails(page, saved.number, false)).getByText("Editar pedido").click()
  await page.getByRole("button", { name: /Personalizar$/ }).first().click()
  await exercise(page, "correction")
  await button(page, "Fechar").click()
  await button(page, "Estoque").click()
  await button(page, "Custos").click()
  await page.getByRole("button", { name: /^Sem custo/ }).click()
  await page.getByRole("button", { name: /^X-duplo/ }).click()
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
