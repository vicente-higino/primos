import { randomUUID } from "node:crypto"
import { expect, test, type Locator } from "@playwright/test"
import { everyItem } from "../../src/crm/offers"
import { session, signIn } from "./session"

test("the Totem shows an automatic promotion and charges what it showed", async ({ page, browser, hasTouch, isMobile, viewport }, info) => {
  const tap = (loc: Locator) => hasTouch ? loc.tap() : loc.click()
  const headers = await signIn(page), name = "Dez no Totem " + info.project.name
  const api = async (path: string, data?: object) => { const reply = await page.request.fetch("/api/" + path, { headers, data, method: data ? "POST" : "GET" }); expect(reply.ok(), path + " " + await reply.text()).toBe(true); return reply.json() }
  const run = (action: string, body: object) => api("crm", { action, requestId: randomUUID(), ...body }).then(r => r.id as number)
  const revision = async () => (await api("crm/offers?kinds=promotion")).find((o: { id: number }) => o.id === id).revision
  const id = await run("saveOffer", { kind: "promotion", name, campaignId: null, definition: { text: "", internal: "", trigger: "auto", priority: 0, combine: "together", group: "", limits: {}, benefits: [{ kind: "percent", percent: 1_000, of: everyItem }], rules: { all: true, groups: [{ all: true, items: [{ kind: "source", in: ["Kiosk"] }] }] } } })
  const context = await browser.newContext({ hasTouch, isMobile, viewport, baseURL: info.project.use.baseURL }), totem = await context.newPage()
  try {
    await run("publishOffer", { id, revision: await revision() })
    await totem.addInitScript(device => localStorage.setItem("primos-device-token-v1", device), session.kioskDevice)
    await totem.goto("/")
    await tap(totem.getByRole("button", { name: "Para levar" }))
    await tap(totem.getByRole("button", { name: new RegExp("^Colocar " + session.draft.lines[0].name + " no carrinho") }).first()); await tap(totem.getByRole("button", { name: /Ver pedido/ }))
    // Nothing takes a Pix here, so the only way is the counter.
    const discount = totem.locator("dl > div").filter({ hasText: name }), forward = totem.getByRole("button", { name: /^Continuar · / }), skip = totem.getByRole("button", { name: "Pular" })
    await expect(forward).toBeEnabled()
    await expect(discount).toBeVisible()
    const off = Number(/([\d,]+)$/.exec((await discount.innerText()).trim())![1].replace(",", "."))
    expect(off).toBeGreaterThan(0)
    expect(await totem.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await totem.screenshot({ path: info.outputPath("totem.png") })
    // It ends while the customer is still choosing: the old total is refused and the new one appears.
    const total = async () => Number(/R\$\s([\d.,]+)/.exec(await totem.locator("dl > div").last().innerText())![1].replace(",", "."))
    const cheap = await total()
    await totem.route("**/api/crm/totem*", route => route.fulfill({ json: { totalCents: 1, items: [{ name, cents: 1 }] } }), { times: 1 })
    await tap(totem.getByRole("button", { name: /^Mais / }).first()); await expect(forward).toBeEnabled(); await tap(forward); await tap(skip)
    await expect(totem.getByRole("alert")).toContainText("O total com os benefícios agora é")
    await tap(totem.getByRole("button", { name: "Voltar" }))
    await expect.poll(total).toBeCloseTo(cheap * 2, 1)
    await expect(forward).toBeEnabled(); await tap(forward); await tap(skip)
    await expect(totem.getByRole("status").filter({ hasText: "Pedido" })).toBeVisible()
    await expect(totem.getByText(/pague/)).toContainText((cheap * 2).toFixed(2).replace(".", ","))
    await totem.screenshot({ path: info.outputPath("recibo.png") })
  } finally { await run("setOffer", { id, revision: await revision(), status: "archived" }); await context.close() }
})
