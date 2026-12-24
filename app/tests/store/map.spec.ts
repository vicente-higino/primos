import { expect, test, type Page } from "@playwright/test"
import { addBurger, boss, press } from "./session"

// Google is never contacted: its script is replaced by one with the few parts the frame uses.
const key = "chave-ficticia-do-mapa-123"
const fake = `const spot = p => ({ lat: () => p.lat, lng: () => p.lng })
window.google = { maps: { Marker: class { setMap(m) { document.body.dataset.pin = m ? "yes" : "" } setPosition() {} },
  Map: class { on = {}; constructor(el, o) { this.o = o; this.at = o.center; el.addEventListener("click", () => this.on.click({ latLng: spot({ lat: -22.805, lng: -43.315 }) })); this.told() }
    told() { document.body.dataset.at = this.at.lat + "," + this.at.lng; setTimeout(() => this.on.idle?.(), 50) } addListener(name, run) { this.on[name] = run } setCenter(p) { this.at = p; this.told() } setZoom(z) { this.o.zoom = z } getZoom() { return this.o.zoom } getCenter() { return spot(this.at) } } } }
`
const save = async (page: Page, value: string | null) => (await boss(page)).post("settings", { values: { STORE_MAPS_KEY: value } })
async function openMap(page: Page, script: string | null) {
  const asked: URL[] = [], tap = press(page)
  await page.context().route("https://maps.googleapis.com/**", route => { asked.push(new URL(route.request().url())); return script === null ? route.abort() : route.fulfill({ contentType: "text/javascript", body: script }) })
  await addBurger(page); await page.goto("/finalizar"); await tap(page.getByRole("radio", { name: /Entrega/ }).first()); await tap(page.getByRole("button", { name: "Marcar no mapa" }))
  return { asked, tap, frame: page.locator("iframe[title^='Mapa do Google']"), local: page.getByRole("application", { name: /Mapa/ }) }
}
test.beforeEach(({ page }) => save(page, key))
test.afterEach(async ({ page }) => { await save(page, null); await page.context().unrouteAll({ behavior: "ignoreErrors" }) })

test("Google's map marks the place and follows the chosen street", async ({ page }) => {
  const problems: string[] = []; page.on("console", m => { if (/Content Security Policy/.test(m.text())) problems.push(m.text()) })
  await page.route("**/api/store/streets", route => route.request().postDataJSON().action === "point" ? route.continue() : route.fulfill({ json: { available: true, rows: [{ street: "Rua Longe", district: "Bairro Teste", city: "Cidade Teste", number: "", point: { lat: -22.6, lng: -43.6 }, exact: false }] } }))
  const { asked, tap, frame, local } = await openMap(page, fake + "window[new URL(document.currentScript.src).searchParams.get('callback')]()")
  const inside = frame.contentFrame().locator("body")
  await expect(page.getByRole("button", { name: "Marcar o centro" })).toBeVisible(); await expect(inside).toHaveAttribute("data-at", "-22.81,-43.323"); await expect(local).toHaveCount(0)
  expect(asked.map(u => u.searchParams.get("key"))).toEqual([key])
  await page.getByLabel("Rua").fill("Rua Longe"); await tap(page.getByRole("button", { name: /Rua Longe/ })); await expect(inside).toHaveAttribute("data-at", "-22.6,-43.6")
  await tap(frame.contentFrame().locator("#map")); await expect(page.getByText(/Entregamos aí · Perto/)).toBeVisible(); await expect(inside).toHaveAttribute("data-pin", "yes")
  await tap(page.getByRole("button", { name: "Mover para Norte" })); await expect(inside).toHaveAttribute("data-at", "-22.8049,-43.315")
  expect(problems).toEqual([]); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})
for (const [name, script] of [["the network blocks Google", null], ["Google refuses the key", fake + "window[new URL(document.currentScript.src).searchParams.get('callback')](); setTimeout(() => window.gm_authFailure(), 100)"],
  ["Google covers it with an error", fake + "window[new URL(document.currentScript.src).searchParams.get('callback')](); setTimeout(() => { const b = document.createElement('button'); b.className = 'dismissButton'; document.getElementById('map').append(b) }, 100)"]] as const)
  test("the local map takes over when " + name, async ({ page }) => {
    const { frame, local } = await openMap(page, script)
    await expect(local.locator("canvas")).toBeVisible(); await expect(frame).toHaveCount(0); await expect(page.getByRole("button", { name: "Marcar o centro" })).toBeVisible()
  })
test("without a key nothing asks Google", async ({ page }) => {
  await save(page, null)
  const { asked, local } = await openMap(page, fake); await expect(local.locator("canvas")).toBeVisible(); expect(asked).toEqual([])
})
