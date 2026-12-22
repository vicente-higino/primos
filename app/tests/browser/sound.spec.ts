import { expect, test, type Locator, type Page } from "@playwright/test"

// Counts the notes each chime starts; whether a tablet is loud enough can only be heard on the tablet.
async function open(page: Page, path: string) {
  await page.route("**/api/ingredients", route => route.fulfill({ json: [] }))
  await page.addInitScript(() => {
    const counter = window as unknown as { notes: number }
    counter.notes = 0
    const start = OscillatorNode.prototype.start
    OscillatorNode.prototype.start = function (when) { counter.notes++; start.call(this, when) }
  })
  await page.goto(path)
}
const notes = (page: Page) => page.evaluate(() => (window as unknown as { notes: number }).notes)

test("a station screen plays a sound for each new ticket once sound is allowed", async ({ page, hasTouch }) => {
  const activate = (locator: Locator) => hasTouch ? locator.tap() : locator.click()
  await open(page, "/tests/browser/sound.html")
  const sound = page.locator("[data-sound]")
  await expect(sound).toHaveText("Tocar para ativar o som")
  expect((await sound.boundingBox())!.height).toBeGreaterThanOrEqual(48)
  await activate(sound)
  await expect(sound).toHaveText("Som ligado")
  await expect(sound).toHaveAttribute("aria-pressed", "true")
  expect(await notes(page), "a sample when switched on").toBe(2)
  await activate(page.getByRole("button", { name: "Recarregar" }))
  expect(await notes(page), "nothing new").toBe(2)
  await activate(page.getByRole("button", { name: "Novo na chapa" }))
  await expect.poll(() => notes(page)).toBe(4)

  await activate(sound)
  await expect(sound).toHaveText("Som desligado")
  await activate(page.getByRole("button", { name: "Novo na chapa" }))
  await expect(page.getByRole("article")).toHaveCount(3)
  expect(await notes(page)).toBe(4)
  await page.reload()
  await expect(sound).toHaveText("Som desligado")
})

test("any first tap allows the sound", async ({ page, hasTouch }) => {
  const activate = (locator: Locator) => hasTouch ? locator.tap() : locator.click()
  await open(page, "/tests/browser/sound.html")
  await activate(page.getByRole("button", { name: "Recarregar" }))
  await expect(page.locator("[data-sound]")).toHaveText("Som ligado")
  await activate(page.getByRole("button", { name: "Novo na chapa" }))
  await expect.poll(() => notes(page)).toBe(2)
})

test("Cozinha starts silent and sounds only for the station shown", async ({ page, hasTouch }) => {
  const activate = (locator: Locator) => hasTouch ? locator.tap() : locator.click()
  await open(page, "/tests/browser/sound.html?board")
  const sound = page.locator("[data-sound]")
  await expect(sound).toHaveText("Som desligado")
  await activate(sound)
  await expect.poll(() => notes(page)).toBe(2)
  const filter = page.getByRole("group", { name: "Filtrar por estação" })
  await activate(filter.getByRole("button", { name: /^Embalagem/ }))
  // Packing still waits for the grill, so nothing can be worked on here yet.
  await activate(page.getByRole("button", { name: "Novo com embalagem" }))
  await expect(page.getByRole("article")).toHaveCount(1)
  expect(await notes(page)).toBe(2)
  await activate(filter.getByRole("button", { name: /^Chapa/ }))
  expect(await notes(page), "changing the filter is silent").toBe(2)
  await activate(page.getByRole("button", { name: "Novo na chapa" }))
  await expect.poll(() => notes(page)).toBe(4)
})
