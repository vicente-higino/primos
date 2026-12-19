import assert from "node:assert/strict"
import { browserTest } from "./browser.ts"
import { deliveryPlan } from "../server/areas.ts"

await browserTest(async ({ screen, button, fit }) => {
  for (const [width, height, device] of [[1366, 768, "desktop"], [390, 844, "mobile"], [844, 390, "mobile"]] as const) {
    const page = await screen(width, height, undefined, device)
    const name = "Área " + width
    const press = (label: string) => device === "mobile" ? button(page, label).tap() : button(page, label).click()
    await press("Entregas")
    await press("Áreas")
    await press("+ Nova área")
    await page.getByLabel("Nome da área").fill(name)
    const map = page.getByRole("img", { name: /Mapa local/ })
    const outline = map.locator("svg > polygon")
    await outline.waitFor({ state: "attached" })
    const choice = page.getByLabel("Próximo toque no mapa")
    const place = (x: number, y: number) => device === "mobile"
      ? map.tap({ position: { x, y } }) : map.click({ position: { x, y } })
    const corners = async () => (await outline.getAttribute("points"))!.split(" ").map(pair => pair.split(",").map(Number))
    const box = await map.boundingBox()
    assert.ok(box)
    const right = Math.floor(box.width - 60), bottom = Math.floor(box.height - 60)
    await place(60, 70)
    await place(right, 70)
    await place(right, bottom)
    await place(60, bottom)
    await page.getByText("4/100 pontos").waitFor()
    const original = await corners()

    // Hit the padding around the first dot, then switch directly to the second.
    await place(80, 70)
    await button(page, "Remover ponto 1").waitFor()
    await place(right, 70)
    await button(page, "Remover ponto 2").waitFor()
    assert.equal(await choice.inputValue(), "1")
    assert.deepEqual(await corners(), original)
    await map.evaluate(el => el.scrollIntoView({ block: "center" }))
    await fit(page, "area-point-" + width)
    await press("Cancelar")
    assert.equal(await choice.inputValue(), "-1")
    assert.deepEqual(await corners(), original)

    // Small adjustments inside the original hit target must still move the point.
    await place(60, 70)
    await place(70, 80)
    await page.getByText("4/100 pontos").waitFor()
    const moved = await corners()
    assert.deepEqual(moved.slice(1), original.slice(1))
    assert.ok(Math.hypot(moved[0][0] - 70, moved[0][1] - 80) < 2)
    await press("Desfazer")
    assert.deepEqual(await corners(), original)

    // Two overlapping touch targets should resolve to the closer dot.
    await place(60, 100)
    await page.getByText("5/100 pontos").waitFor()
    await place(60, 80)
    await button(page, "Remover ponto 1").waitFor()
    await place(60, 90)
    await button(page, "Remover ponto 5").waitFor()
    await press("Cancelar")
    await press("Desfazer")
    assert.deepEqual(await corners(), original)

    await place(60, 70)
    await place(100, 105)
    await page.getByText("4/100 pontos").waitFor()
    const final = await corners()
    assert.deepEqual(final.slice(1), original.slice(1))
    assert.ok(Math.hypot(final[0][0] - 100, final[0][1] - 105) < 2)
    await press("Salvar área")
    await page.getByText("Configuração salva.").waitFor()
    const saved = (await deliveryPlan()).areas.find(area => area.name === name)
    assert.equal(saved?.points.length, 4)
    assert.ok(saved.points[0].lat < saved.points[1].lat && saved.points[0].lng > saved.points[3].lng)
    const edit = page.getByText(name + " · Editar")
    if (device === "mobile") await edit.tap()
    else await edit.click()
    await page.getByText("4/100 pontos").waitFor()
    await outline.waitFor({ state: "attached" })
    const [x, y] = (await corners())[0]
    await place(x, y)
    await button(page, "Remover ponto 1").waitFor()
    await page.close()
    console.log(device, width, height, "select, switch, cancel, move, undo, nearby points, save and reopen passed")
  }
})
