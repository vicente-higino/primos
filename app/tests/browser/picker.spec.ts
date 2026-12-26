import { expect, test, type Locator } from "@playwright/test"

test("Removals and add-ons share one header layout with the count on the right", async ({ page, hasTouch }, info) => {
  const activate = (locator: Locator) => hasTouch ? locator.tap() : locator.click()
  await page.goto("/tests/browser/picker.html")
  const removals = page.locator("summary").filter({ hasText: "Retirar ingredientes" })
  const extras = page.locator("summary").filter({ hasText: "Adicionais" })
  const removedCount = removals.getByText(/^\d+\/\d+$/)
  const extraCount = extras.getByText(/^\d+\/\d+$/)
  await expect(removedCount).toHaveText(/^0\/\d+$/)
  await expect(extraCount).toHaveText("0/7")
  for (const summary of [removals, extras]) expect((await summary.boundingBox())!.height).toBeGreaterThanOrEqual(48)
  // Both counts end at the same right edge.
  const [a, b] = [await removedCount.boundingBox(), await extraCount.boundingBox()]
  expect(Math.abs(a!.x + a!.width - (b!.x + b!.width))).toBeLessThan(1)

  await activate(removals)
  await activate(page.getByRole("button", { name: "Ketchup" }))
  await expect(removedCount).toHaveText(/^1\/\d+$/)
  await activate(extras)
  await activate(page.getByRole("button", { name: /^Acrescentar / }).first())
  await expect(extraCount).toHaveText("1/7")
  // A chosen count is filled, an untouched one stays plain.
  const fill = (count: Locator) => count.evaluate(el => getComputedStyle(el).backgroundColor)
  expect(await fill(extraCount)).not.toBe("rgba(0, 0, 0, 0)")
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: info.outputPath("picker-sections.png"), fullPage: true })
})

test("Option names swap meats, add one more of the chosen meat and add add-ons", async ({ page, hasTouch }, info) => {
  const activate = (locator: Locator) => hasTouch ? locator.tap() : locator.click()
  const button = (name: string) => page.getByRole("button", { name, exact: true })
  await page.goto("/tests/browser/picker.html")
  const legend = page.locator("legend").filter({ hasText: "Carnes" })
  await expect(legend).toHaveText("Carnes · 2/3 (mín. 2)")
  await activate(button("Trocar para Frango"))
  await expect(legend).toHaveText("Carnes · 2/3 (mín. 2)")
  await expect(button("Diminuir Bovina")).toBeDisabled()
  // Frango now holds both units, so its name adds a third, up to the maximum.
  await activate(button("Mais 1 · Frango"))
  await expect(legend).toHaveText("Carnes · 3/3 (mín. 2)")
  await expect(button("Mais 1 · Frango")).toBeDisabled()
  await activate(button("Trocar para Premium"))
  await expect(legend).toHaveText("Carnes · 3/3 (mín. 2)")
  await expect(button("Diminuir Frango")).toBeDisabled()

  await activate(page.locator("summary").filter({ hasText: "Adicionais" }))
  const extra = page.locator("details").filter({ hasText: "Adicionais" }).getByRole("button", { name: /^Mais 1 · / }).first()
  expect((await extra.boundingBox())!.height).toBeGreaterThanOrEqual(48)
  await activate(extra)
  await activate(extra)
  await expect(page.locator("summary").filter({ hasText: "Adicionais" })).toContainText("2/7")

  const note = page.getByLabel(/^Observação ·/)
  const empty = (await note.boundingBox())!.height
  await note.fill("Sem sal na carne")
  await expect(page.getByText("16/140")).toBeVisible()
  expect((await note.boundingBox())!.height).toBe(empty)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: info.outputPath("picker-names.png"), fullPage: true })
})

test("Completar item outlines every required choice still missing", async ({ page, hasTouch }, info) => {
  const activate = (locator: Locator) => hasTouch ? locator.tap() : locator.click()
  await page.goto("/tests/browser/picker.html?complete")
  await activate(page.getByRole("button", { name: /^X-teste/ }))
  // Nothing is flagged before the operator asks to complete the item.
  await expect(page.locator("[data-missing]")).toHaveCount(0)
  await activate(page.getByRole("button", { name: "Completar item" }))
  const meats = page.locator("fieldset[data-missing]").filter({ hasText: "Carnes" })
  const topping = page.getByRole("group", { name: "Cobertura" })
  await expect(meats).toContainText("Escolha 2 opções")
  await expect(topping).toHaveAttribute("data-missing", "true")
  await expect(topping).toContainText("Escolha uma opção")
  await expect(page.locator(":focus")).toHaveAccessibleName("Trocar para Bovina")
  const red = await topping.locator("span").first().evaluate(el => getComputedStyle(el).color)
  await expect(topping.getByRole("button", { name: "Com cheddar" })).toHaveCSS("border-color", red)
  await page.screenshot({ path: info.outputPath("picker-complete.png") })
  // Each mark clears once its choice is made.
  await activate(page.getByRole("button", { name: "Com cheddar" }))
  await expect(topping).not.toHaveAttribute("data-missing")
  await activate(page.getByRole("button", { name: "Trocar para Frango" }))
  await expect(page.locator("[data-missing]")).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Completar item" })).toHaveCount(0)
})

test("Phrases go into the notes and come out with a tap", async ({ page, hasTouch }, info) => {
  const activate = (locator: Locator) => hasTouch ? locator.tap() : locator.click()
  await page.goto("/tests/browser/picker.html?complete")
  await activate(page.getByRole("button", { name: /^X-teste/ }))
  for (const [group, name, label] of [["Frases para a cozinha", "Cortar ao meio", /^Observação ·/], ["Frases para o pedido", "Mandar talheres", "Observação do pedido"]] as const) {
    const note = page.getByLabel(label), phrase = page.getByRole("group", { name: group }).getByRole("button", { name })
    await note.fill("Sem pressa")
    expect((await phrase.boundingBox())!.height).toBeGreaterThanOrEqual(48)
    await activate(phrase)
    await expect(note).toHaveValue("Sem pressa, " + name)
    await expect(phrase).toHaveAttribute("aria-pressed", "true")
    await page.screenshot({ path: info.outputPath(name + ".png") })
    await activate(phrase)
    await expect(note).toHaveValue("Sem pressa")
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test("Observação do pedido sits below the items and counts up to 200 characters", async ({ page, hasTouch }, info) => {
  await page.goto("/tests/browser/picker.html?complete")
  const note = page.getByLabel("Observação do pedido")
  await note.scrollIntoViewIfNeeded()
  if (hasTouch) await note.tap(); else await note.click()
  await page.keyboard.type("Entregar tudo junto")
  await expect(page.getByText("19/200")).toBeVisible()
  expect(await note.getAttribute("maxlength")).toBe("200")
  // Below the last item, and still visible above the footer once focused.
  const item = (await page.locator("#o1").boundingBox())!
  const box = (await note.boundingBox())!
  expect(box.y).toBeGreaterThan(item.y + item.height - 1)
  const footer = (await page.getByRole("button", { name: "Completar item" }).boundingBox())!
  expect(box.y).toBeLessThan(footer.y)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: info.outputPath("picker-order-note.png") })
})
