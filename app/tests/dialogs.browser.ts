import assert from "node:assert/strict"
import { browserTest, openDetails } from "./browser.ts"
import { openSection, openView } from "./management.ts"
import { audit, checkout, sale } from "./operations.ts"
import { saveOrder } from "../server/orders.ts"

await browserTest(async ({ screen, button }) => {
  const saved = await saveOrder(await sale(), audit, false)
  const paid = await checkout()
  const page = await screen(1366, 820)
  const dialog = page.locator("dialog[open]")
  const click = (name: string) => button(page, name).click()

  async function dismiss(touch = false) {
    await dialog.waitFor()
    const box = await dialog.boundingBox()
    assert.ok(box && (box.x > 2 || box.y > 2))
    await dialog.locator("h2").first().click()
    assert.ok(await dialog.isVisible())
    if (touch) await page.touchscreen.tap(1, 1)
    else await page.mouse.click(1, 1)
    await page.locator("dialog").waitFor({ state: "detached" })
  }

  await click("Buscar cliente")
  await dismiss()
  await openDetails(page, saved.number, false)
  await dismiss()
  await (await openDetails(page, saved.number, false)).getByText("Cancelar pedido").click()
  await dismiss()
  await click("Histórico")
  // Repeating opens the order full screen. With that draft open, repeating again asks before replacing it.
  await (await openDetails(page, paid.number, false)).getByText("Repetir pedido").click()
  await button(page, "Adicionar à fila").waitFor()
  await click("Fechar")
  await (await openDetails(page, paid.number, false)).getByText("Repetir pedido").click()
  await button(page, "Substituir rascunho").waitFor()
  await dismiss()
  await openView(page, "Cardápio")
  await click("Novo produto")
  const box = await dialog.boundingBox()
  assert.ok(box)
  await page.mouse.move(box.x + 10, box.y + 10)
  await page.mouse.down()
  await page.mouse.move(1, 1)
  await page.mouse.up()
  assert.ok(await dialog.isVisible())
  await dismiss()
  await page.setViewportSize({ width: 768, height: 1024 })
  await openView(page, "Estoque")
  await click("Novo ingrediente")
  await dismiss(true)
  await page.setViewportSize({ width: 390, height: 844 })
  await openView(page, "Gestão")
  await openSection(page, "Equipe")
  await click("Adicionar funcionário")
  await dismiss(true)
  await click("Adicionar funcionário")
  await dialog.getByLabel("Usuário").fill("teste")
  const gate = Promise.withResolvers<void>()
  await page.route("**/api/manager", async route => {
    if (route.request().method() !== "POST") return route.continue()
    await gate.promise
    await route.fulfill({ status: 409, json: { error: "Teste de gravação" } })
  })
  await click("Confirmar")
  await dialog.getByText("Salvando…").waitFor()
  await page.touchscreen.tap(1, 1)
  assert.ok(await dialog.isVisible(), "outside tap during save")
  gate.resolve()
  await dialog.getByText("Teste de gravação").waitFor()
  await page.keyboard.press("Escape")
  await dialog.waitFor({ state: "detached" })
  // Simulate a browser that exposes only the older dialog API.
  await page.evaluate(() => Reflect.deleteProperty(HTMLDialogElement.prototype, "closedBy"))
  await click("Adicionar funcionário")
  await dismiss(true)
  console.log("Chrome: mouse and touch backdrop, inside clicks, drag, busy state and Escape passed")
})
