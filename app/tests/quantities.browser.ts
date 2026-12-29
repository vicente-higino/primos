import assert from "node:assert/strict"
import { browserTest } from "./browser.ts"
import { openView } from "./management.ts"
import { currentMenu, publish } from "../server/menu.ts"
import type { Group } from "../src/catalog.ts"
import type { RestaurantOrder } from "../src/domain.ts"

await browserTest(async ({ screen, button, fit }) => {
  let menu = await currentMenu()
  let group: Group = { label: "Carnes", linkId: "test-carnes", min: 1, max: 1, options: [
    { label: "Bovina", price: 0, parts: [{ name: "Hambúrguer", amount: 1, unit: "un", station: "Grill" }] },
    { label: "Premium", price: 2, parts: [{ name: "Carne premium", amount: 1, unit: "un", station: "Grill" }] },
  ] }
  for (const name of ["X-burguer", "X-duplo"]) {
    const burger = menu.items.find(item => item.name === name)!
    menu = await publish({ version: menu.version, product: {
      ...burger, parts: burger.parts.filter(p => p.name !== "Hambúrguer"), groups: [group],
    } }, "test")
    group = menu.items.find(item => item.name === name)!.groups[0]
  }

  for (const [width, height, device, fee] of [[1366, 768, "desktop", 5], [390, 844, "mobile", 6], [844, 390, "mobile", 7]] as const) {
    const page = await screen(width, height, undefined, device)
    const press = (label: string) => device === "mobile" ? button(page, label).tap() : button(page, label).click()
    await openView(page, "Cardápio", target => device === "mobile" ? target.tap() : target.click())
    await press("Grupos")
    await press("Editar grupo Carnes")
    const dialog = page.getByRole("dialog")
    const select = (name: RegExp) => {
      const target = dialog.getByRole("button", { name })
      return device === "mobile" ? target.tap() : target.click()
    }
    await select(/^X-duplo/)
    const repeat = dialog.getByText("Permitir repetir e misturar opções neste produto")
    if (device === "desktop") await repeat.click()
    await dialog.getByLabel("Quantidade inclusa").fill("2")
    await dialog.getByLabel("Máximo total").fill("3")
    await dialog.getByLabel("Preço por unidade extra").fill(String(fee))
    await press("Bovina 2×")
    await button(page, "Bovina 2×").scrollIntoViewIfNeeded()
    await fit(page, "quantity-group-" + width)
    if (device === "mobile") {
      await select(/^X-burguer/)
      if (width === 390) await repeat.tap()
      await dialog.getByLabel("Máximo total").fill("2")
      await dialog.getByLabel("Preço por unidade extra").fill(String(fee + 1))
      await press("Bovina 1×")
      await select(/^X-duplo/)
      assert.equal(await dialog.getByLabel("Preço por unidade extra").inputValue(), String(fee))
      page.once("dialog", async confirmation => {
        assert.match(confirmation.message(), /X-burguer/)
        await confirmation.accept()
      })
    }
    const before = (await currentMenu()).version
    await press("Publicar alterações")
    await dialog.waitFor({ state: "hidden" })
    const updated = await currentMenu()
    const single = updated.items.find(item => item.name === "X-burguer")!.groups[0]
    assert.equal(updated.version, before + 1)
    assert.deepEqual([single.min, single.max, single.extraPrice], device === "desktop" ? [1, 1, undefined] : [1, 2, fee + 1])
    assert.equal(single.defaultLabel, device === "desktop" ? undefined : "Bovina")
    const double = updated.items.find(item => item.name === "X-duplo")!.groups[0]
    assert.deepEqual([double.min, double.max, double.extraPrice], [2, 3, fee])
    assert.equal(double.defaultLabel, "Bovina")
    // Opened at once, maybe before the published menu arrives: it follows the new menu by itself.
    await press("Editar grupo Carnes em X-duplo")
    await dialog.getByLabel("Preço por unidade extra").waitFor()
    for (let tries = 0; tries < 50 && await dialog.getByLabel("Preço por unidade extra").inputValue() !== String(fee); tries++) await page.waitForTimeout(100)
    assert.equal(await dialog.getByLabel("Quantidade inclusa").inputValue(), "2")
    assert.equal(await dialog.getByLabel("Preço por unidade extra").inputValue(), String(fee))
    assert.equal(await dialog.getByText("O cardápio mudou").count(), 0)
    assert.equal(await button(page, "Bovina 2×").getAttribute("aria-pressed"), "true")
    await press("Fechar")
    await press("Pedidos")
    await press("Novo pedido")
    await press("Adicionar X-duplo")
    await dialog.getByText("Carnes · 2/3 (mín. 2)").waitFor()
    assert.equal(await button(page, "Completar item").count(), 0)
    // One tap on a name moves both units there.
    await press("Trocar para Premium")
    await dialog.getByText("Carnes · 2/3 (mín. 2)").waitFor()
    assert.ok(await button(page, "Diminuir Bovina").isDisabled())
    assert.equal(await button(page, "Mais 1 · Premium").count(), 1)
    await press("Trocar para Bovina")
    assert.ok(await button(page, "Diminuir Premium").isDisabled())
    await dialog.getByText("Carnes · 2/3 (mín. 2)").waitFor()
    const stepper = await button(page, "Diminuir Bovina").boundingBox()
    await press("Diminuir Bovina")
    await button(page, "Completar item").waitFor()
    // The open editor shows the shortfall in its legend; nothing above it may push the steppers down.
    assert.equal(await dialog.getByText(/^Escolha:/).count(), 0)
    const y = (await button(page, "Diminuir Bovina").boundingBox())?.y
    assert.equal(y, stepper?.y)
    await press("Diminuir Bovina")
    await dialog.getByText("Carnes · 0/3 (mín. 2)").waitFor()
    assert.ok(await button(page, "Diminuir Bovina").isDisabled())
    await press("Aumentar Premium")
    await press("Aumentar Premium")
    await dialog.getByText(/R\$\s*22,00/).filter({ visible: true }).first().waitFor()
    await press("Diminuir Premium")
    await press("Aumentar Bovina")
    await dialog.getByText(/R\$\s*20,00/).filter({ visible: true }).first().waitFor()
    await press("Aumentar Bovina")
    assert.ok(await button(page, "Aumentar Bovina").isDisabled())
    await dialog.getByText("Carnes · 3/3 (mín. 2)").waitFor()
    await dialog.getByText(new RegExp("R\\$\\s*" + (20 + fee) + ",00")).filter({ visible: true }).first().waitFor()
    await fit(page, "quantity-order-" + width)
    await press("Diminuir Bovina")
    await dialog.getByText(/R\$\s*20,00/).filter({ visible: true }).first().waitFor()
    await press("Aumentar Premium")
    await dialog.getByText(new RegExp("R\\$\\s*" + (22 + fee) + ",00")).filter({ visible: true }).first().waitFor()
    const saved = page.waitForResponse(r => r.url().endsWith("/api/orders") && r.request().method() === "POST")
    await press("Adicionar à fila")
    const response = await saved
    assert.equal(response.status(), 201)
    const order: RestaurantOrder = await response.json()
    assert.equal(order.total, 22 + fee)
    assert.equal(order.lines[0].parts?.find(p => p.name === "Carne premium")?.amount, 2)
    assert.ok(order.lines[0].parts?.some(p => p.instruction === "Carnes: 2× Premium"))
    await page.close()
  }
})
