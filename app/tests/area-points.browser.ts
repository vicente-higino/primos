import assert from "node:assert/strict"
import type { Locator, Page } from "playwright"
import { browserTest } from "./browser.ts"
import { deliveryPlan } from "../server/areas.ts"

// Playwright's touchscreen.tap has no move phase. Send a full touch gesture to Chrome.
async function drag(page: Page, map: Locator, mobile: boolean, x: number, y: number, preview: () => Promise<void>, gesture: "drag" | "fast" | "cancel" = "drag") {
  await map.evaluate(el => el.scrollIntoView({ block: "center" }))
  const box = await map.boundingBox()
  assert.ok(box)
  const start = { x: box.x + x, y: box.y + y }
  const end = { x: start.x + 32, y: start.y + 45 }
  if (mobile) {
    const session = await page.context().newCDPSession(page)
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [start] })
    for (const fraction of gesture === "fast" ? [1] : [.25, .5, .75, .9, .96, .99, 1]) {
      const x = start.x + (end.x - start.x) * fraction
      const y = start.y + (end.y - start.y) * fraction
      await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y }] })
    }
    await preview()
    await session.send("Input.dispatchTouchEvent", { type: gesture === "cancel" ? "touchCancel" : "touchEnd", touchPoints: [] })
    await session.detach()
  } else {
    await page.mouse.move(start.x, start.y)
    await page.mouse.down()
    await page.mouse.move(end.x, end.y, { steps: 6 })
    await preview()
    await page.mouse.up()
  }
}

await browserTest(async ({ screen, button, fit }) => {
  for (const [width, height, device] of [[1366, 768, "desktop"], [390, 844, "mobile"], [844, 390, "mobile"]] as const) {
    const page = await screen(width, height, undefined, device)
    const name = "Área " + width
    const press = (label: string) => device === "mobile" ? button(page, label).tap() : button(page, label).click()
    await press("Entregas")
    await press("Áreas")
    await press("+ Nova área")
    await page.getByLabel("Nome da área").fill(name)
    const map = page.getByRole("group", { name: /Mapa local/ })
    const outline = map.locator("svg > polygon")
    await outline.waitFor({ state: "attached" })
    assert.equal(await page.getByLabel("Próximo toque no mapa").count(), 0)
    const selected = map.getByRole("button", { pressed: true })
    assert.equal(await button(page, "Desfazer").isDisabled(), true)
    const place = (x: number, y: number) => device === "mobile"
      ? map.tap({ position: { x, y } }) : map.click({ position: { x, y } })
    async function doubleTap(x: number, y: number) {
      if (device === "desktop") return map.dblclick({ position: { x, y } })
      await map.evaluate(el => el.scrollIntoView({ block: "center" }))
      const bounds = await map.boundingBox()
      assert.ok(bounds)
      await page.touchscreen.tap(bounds.x + x, bounds.y + y)
      await page.touchscreen.tap(bounds.x + x + 4, bounds.y + y - 3)
    }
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
    const restored = map.locator(`svg > polygon[points="${await outline.getAttribute("points")}"]`)
    async function undo() {
      await press("Desfazer")
      await restored.waitFor({ state: "attached" })
    }
    await map.evaluate(el => el.scrollIntoView({ block: "center" }))
    await fit(page, "area-edges-" + width)

    await doubleTap(right, 70)
    await page.getByText("3/100 pontos").waitFor()
    assert.deepEqual(await corners(), original.toSpliced(1, 1))
    assert.equal(await selected.count(), 0)
    await undo()

    // Starting from a point already selected with the keyboard must also work.
    await button(page, "Ponto 1").press("Enter")
    assert.equal(await button(page, "Ponto 1").getAttribute("aria-pressed"), "true")
    assert.ok(await button(page, "Ponto 1").evaluate(el => el === document.activeElement))
    await doubleTap(60, 70)
    await page.getByText("3/100 pontos").waitFor()
    assert.deepEqual(await corners(), original.slice(1))
    await undo()

    // An expired pair must not remove the dot. Dragging it must still work.
    await place(60, 70)
    await page.waitForTimeout(450)
    await place(60, 70)
    await button(page, "Remover ponto 1").waitFor()
    assert.deepEqual(await corners(), original)
    await drag(page, map, device === "mobile", 70, 75, async () => {
      await restored.waitFor({ state: "detached" })
      const preview = await corners()
      assert.ok(Math.hypot(preview[0][0] - 92, preview[0][1] - 115) < 2)
      assert.deepEqual(preview.slice(1), original.slice(1))
    }, "fast")
    await map.locator("circle[r='19']").waitFor({ state: "detached" })
    assert.ok(Math.abs((await corners())[0][0] - 92) < 2)
    await undo()

    // Drag the closing + from its padded target. One undo must remove the whole insertion.
    const closingY = (70 + bottom)/2
    await drag(page, map, device === "mobile", 70, closingY, async () => {
      await page.getByText("Novo ponto 5").waitFor()
      const preview = await corners()
      assert.deepEqual(preview.slice(0, 4), original)
      assert.ok(Math.hypot(preview[4][0] - 92, preview[4][1] - closingY - 45) < 2)
    }, "fast")
    await page.getByText("5/100 pontos").waitFor()
    assert.deepEqual((await corners()).slice(0, 4), original)
    await undo()

    if (device === "desktop") {
      await button(page, "Inserir ponto entre 4 e 1").press("Enter")
      await page.getByText("5/100 pontos").waitFor()
      assert.deepEqual((await corners()).slice(0, 4), original)
      await undo()
    } else {
      await drag(page, map, true, 60, closingY, async () => {
        await page.getByText("Novo ponto 5").waitFor()
      }, "cancel")
      await restored.waitFor({ state: "attached" })
      await page.getByText("4/100 pontos").waitFor()
    }

    // Tap away from the + on both a middle edge and the closing edge.
    for (const [x, y, index] of [[right, 110, 2], [60, bottom - 40, 4]]) {
      await place(x, y)
      await page.getByText("5/100 pontos").waitFor()
      const inserted = await corners()
      assert.deepEqual(inserted.toSpliced(index, 1), original)
      assert.ok(Math.hypot(inserted[index][0] - x, inserted[index][1] - y) < 2)
      await undo()
    }

    // Hit the padding around the first dot, then switch directly to the second.
    await place(80, 70)
    await button(page, "Remover ponto 1").waitFor()
    await place(right, 70)
    await button(page, "Remover ponto 2").waitFor()
    assert.equal(await button(page, "Ponto 2").getAttribute("aria-pressed"), "true")
    assert.deepEqual(await corners(), original)
    await map.evaluate(el => el.scrollIntoView({ block: "center" }))
    await fit(page, "area-point-" + width)
    await press("Cancelar")
    assert.equal(await selected.count(), 0)
    assert.deepEqual(await corners(), original)

    // Small adjustments inside the original hit target must still move the point.
    await place(60, 70)
    await place(70, 80)
    await page.getByText("4/100 pontos").waitFor()
    const moved = await corners()
    assert.deepEqual(moved.slice(1), original.slice(1))
    assert.ok(Math.hypot(moved[0][0] - 70, moved[0][1] - 80) < 2)
    await undo()

    // Two overlapping touch targets should resolve to the closer dot.
    await place(60, 100)
    await page.getByText("5/100 pontos").waitFor()
    await place(60, 80)
    await button(page, "Remover ponto 1").waitFor()
    await place(60, 90)
    await button(page, "Remover ponto 5").waitFor()
    await press("Cancelar")
    await undo()

    await place(60, 70)
    await place(100, 105)
    await page.getByText("4/100 pontos").waitFor()
    const final = await corners()
    assert.deepEqual(final.slice(1), original.slice(1))
    assert.ok(Math.hypot(final[0][0] - 100, final[0][1] - 105) < 2)
    await press("Inserir ponto entre 1 e 2")
    await page.getByText("5/100 pontos").waitFor()
    const inserted = await corners()
    assert.deepEqual(inserted.toSpliced(1, 1), final)
    const [mx, my] = inserted[1]
    assert.ok(Math.hypot(mx - (100 + right)/2, my - 87.5) < 2)
    await drag(page, map, device === "mobile", mx, my, async () => {
      await map.locator("circle[r='19']").waitFor()
    })
    await map.locator("circle[r='19']").waitFor({ state: "detached" })
    assert.ok(Math.abs((await corners())[1][1] - my - 45) < 2)
    await press("Desfazer")
    await press("Desfazer")
    await page.getByText("4/100 pontos").waitFor()
    assert.deepEqual(await corners(), final)

    // Insert and position in a single gesture on a sloped edge. No extra click on release.
    await drag(page, map, device === "mobile", mx, my, async () => {
      await page.getByText("Novo ponto 2").waitFor()
      const preview = await corners()
      assert.deepEqual(preview.toSpliced(1, 1), final)
      assert.ok(Math.hypot(preview[1][0] - mx - 32, preview[1][1] - my - 45) < 2)
      await fit(page, "area-insert-" + width)
    })
    await page.getByText("5/100 pontos").waitFor()
    const placed = await corners()
    assert.deepEqual(placed.toSpliced(1, 1), final)
    assert.ok(Math.hypot(placed[1][0] - mx - 32, placed[1][1] - my - 45) < 2)
    await press("Salvar área")
    await page.getByText("Configuração salva.").waitFor()
    const saved = (await deliveryPlan()).areas.find(area => area.name === name)
    assert.equal(saved?.points.length, 5)
    assert.ok(saved.points[0].lat < saved.points[2].lat && saved.points[0].lng > saved.points[4].lng)
    assert.ok(saved.points[1].lat < saved.points[0].lat && saved.points[1].lng < saved.points[2].lng)
    const edit = page.getByText(name + " · Editar")
    if (device === "mobile") await edit.tap()
    else await edit.click()
    await page.getByText("5/100 pontos").waitFor()
    await outline.waitFor({ state: "attached" })
    const [x, y] = (await corners())[0]
    await place(x, y)
    await button(page, "Remover ponto 1").waitFor()
    const [secondX, secondY] = (await corners())[1]
    await doubleTap(secondX, secondY)
    await page.getByText("4/100 pontos").waitFor()
    await press("Salvar área")
    await page.getByText("Configuração salva.").waitFor()
    const updated = (await deliveryPlan()).areas.find(area => area.name === name)
    assert.deepEqual(updated?.points, saved.points.toSpliced(1, 1))
    await page.close()
    console.log(device, width, height, "double removal gesture, dot and + drags, insertion, undo, save and reopen passed")
  }
})
