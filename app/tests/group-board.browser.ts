import assert from "node:assert/strict"
import { currentMenu, publish } from "../server/menu.ts"
import type { Group } from "../src/catalog.ts"
import { browserTest } from "./browser.ts"
import { openView } from "./management.ts"

await browserTest(async ({ screen, button, fit }) => {
  let menu = await currentMenu()
  let group: Group = { label: "Carne", linkId: "test-carne", extraPrice: 6, defaultLabel: "Hambúrguer",
    options: ["Hambúrguer", "Hambúrguer de frango", "Hambúrguer de picanha"].map((label, i) => ({
      label, price: i === 2 ? 5 : 0, parts: [{ name: label, unit: "un", amount: 1, station: "Grill" }],
    })) }
  const burgers = menu.items.filter(item => item.parts.some(p => p.name === "Hambúrguer"))
  assert.equal(burgers.length, 8)
  for (const item of burgers) {
    const min = item.parts.find(p => p.name === "Hambúrguer")!.amount
    menu = await publish({ version: menu.version, product: { ...item,
      parts: item.parts.filter(p => p.name !== "Hambúrguer"), removable: item.removable.filter(n => n !== "Hambúrguer"),
      extras: item.extras.filter(e => e.label !== "Carne"), groups: [{ ...group, min, max: min + 2 }],
    } }, "test")
    group = menu.items.find(i => i.id === item.id)!.groups[0]
  }

  for (const [width, height, device] of [[1366, 768, "desktop"], [1024, 768, "mobile"], [390, 844, "mobile"], [844, 390, "mobile"], [320, 568, "mobile"]] as const) {
    const page = await screen(width, height, undefined, device)
    const press = (name: string) => device === "mobile" ? button(page, name).tap() : button(page, name).click()
    await openView(page, "Cardápio", target => device === "mobile" ? target.tap() : target.click())
    await press("Grupos")
    const article = page.getByRole("article").filter({ has: button(page, "Editar grupo Carne") })
    const singles = article.getByRole("group", { name: /^1× Hambúrguer/ })
    const doubles = article.getByRole("group", { name: /^2× Hambúrguer/ })
    await singles.waitFor()
    assert.equal(await singles.getByRole("button").count(), 5)
    assert.equal(await doubles.getByRole("button").count(), 3)
    assert.equal(await article.getByText(/R\$\s*6,00/).count(), 2)
    const boxes = await article.getByRole("button").evaluateAll(buttons => buttons.map(b => b.getBoundingClientRect().toJSON()))
    assert.ok(boxes.every(b => b.width >= 48 && b.height >= 48))
    assert.ok(boxes[0].bottom <= boxes[1].top)
    assert.equal(boxes[1].top, boxes[2].top)
    if (width >= 1024) assert.equal(boxes[1].top, boxes[5].top)
    assert.equal(boxes[1].left, boxes[6].left)
    await article.evaluate(el => el.scrollIntoView({ block: "center" }))
    await fit(page, "group-board-" + width)
    if (height >= 768) await article.screenshot({ path: "data/linked-group-" + width + ".png", animations: "disabled" })
    await press("Editar grupo Carne")
    await page.getByRole("dialog", { name: /Editar grupo/ }).waitFor()
    await press("Fechar")
    await press("Editar grupo Carne em Big primo")
    assert.equal(await page.getByLabel("Quantidade inclusa").inputValue(), "2")
    await press("Fechar")
    await press("Editar grupo Carne em X-tudo")
    assert.equal(await page.getByLabel("Quantidade inclusa").inputValue(), "1")
    await press("Fechar")
    await press("Adicionais")
    await press("Editar adicionais de X-tudo")
    await page.getByRole("dialog", { name: /Editar adicionais/ }).waitFor()
    await press("Fechar")
    await page.close()
  }
})
