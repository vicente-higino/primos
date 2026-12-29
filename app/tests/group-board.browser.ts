import assert from "node:assert/strict"
import { currentMenu } from "../server/menu.ts"
import { browserTest } from "./browser.ts"
import { openView } from "./management.ts"

await browserTest(async ({ screen, button, fit }) => {
  // The seed's own list of meats, shared by its eight burgers.
  const { items } = await currentMenu()
  assert.equal(items.filter(i => i.groups.some(g => g.linkId === "carnes-sanduiches")).length, 8)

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
    const extras = page.getByRole("article").filter({ has: button(page, "Editar adicionais em X-tudo") }).getByRole("button", { name: "Editar adicionais", exact: true })
    await (device === "mobile" ? extras.tap() : extras.click())
    await page.getByRole("dialog", { name: /Editar adicionais/ }).waitFor()
    await press("Fechar")
    await page.close()
  }
})
