import { createECDH, randomBytes } from "node:crypto"
import { expect, test, type Page } from "@playwright/test"
import { addBurger, boss, press } from "./session"

const pair = createECDH("prime256v1"); pair.generateKeys()
/** The reduced browser of the tests has no push service and refuses every notice, so both answers are made up. The worker is the real one. */
const standIn = (page: Page, endpoint: string) => page.addInitScript(({ endpoint, p256dh, auth }) => {
  let own: ArrayBuffer | null = null
  Object.defineProperty(Notification, "permission", { get: () => localStorage.getItem("teste-permissao") ?? "default" })
  Notification.requestPermission = async () => { localStorage.setItem("teste-permissao", "granted"); return "granted" }
  const subscription = () => own && { endpoint, options: { applicationServerKey: own }, toJSON: () => ({ endpoint, keys: { p256dh, auth } }), unsubscribe: async () => { own = null; sessionStorage.removeItem("teste-push"); return true } }
  const before = sessionStorage.getItem("teste-push"); if (before) own = Uint8Array.from(JSON.parse(before)).buffer
  PushManager.prototype.getSubscription = async () => subscription() as never
  PushManager.prototype.subscribe = async options => { const key = options!.applicationServerKey as Uint8Array; own = key.slice().buffer as ArrayBuffer; sessionStorage.setItem("teste-push", JSON.stringify([...key])); return subscription() as never }
}, { endpoint, p256dh: pair.getPublicKey().toString("base64url"), auth: randomBytes(16).toString("base64url") })
async function order(page: Page, phone: string) {
  const tap = press(page); await addBurger(page); await page.goto("/finalizar")
  await tap(page.getByRole("radio", { name: /Retirada/ })); await page.getByLabel("Nome", { exact: true }).fill("Cliente Avisado"); await page.getByLabel("Telefone com DDD").fill(phone); await tap(page.getByRole("radio", { name: "Pix" }))
  await tap(page.getByRole("button", { name: "Enviar pedido" })); await expect(page.getByRole("heading", { name: "Aguardando o restaurante" })).toBeVisible()
  return (await page.getByRole("heading", { level: 1 }).textContent())!.replace("Pedido ", "")
}
const small = (page: Page) => page.viewportSize()!.width < 600

test("turns the notices of an order on, receives one and opens the order from it", async ({ page, context }) => {
  const tap = press(page), errors: string[] = []; page.on("pageerror", e => errors.push(e.message))
  await standIn(page, "https://fcm.googleapis.com/fcm/send/" + (small(page) ? "phone" : "desktop"))
  const code = await order(page, small(page) ? "21977001111" : "21977002222"), ask = page.getByRole("button", { name: "Receber avisos do pedido" })
  await expect(ask).toBeVisible(); expect((await ask.boundingBox())!.height).toBeGreaterThanOrEqual(48)
  await page.screenshot({ path: test.info().outputPath("off.png"), fullPage: true })
  const saved = page.waitForResponse("**/api/store/track/notify"); await tap(ask); expect((await saved).status()).toBe(200)
  await expect(page.getByText("Avisos ligados neste aparelho")).toBeVisible(); await page.screenshot({ path: test.info().outputPath("on.png"), fullPage: true })
  // The next visit keeps them on by itself.
  const again = page.waitForResponse("**/api/store/track/notify"); await page.reload(); expect((await again).status()).toBe(200); await expect(page.getByText("Avisos ligados neste aparelho")).toBeVisible()
  // A message as the push service hands it to the worker.
  const [worker] = context.serviceWorkers(), arrive = (data: string) => worker.evaluate(async data => {
    type Shown = [string, { body: string; tag: string; data: object }]
    const scope = self as unknown as { registration: { showNotification: (...shown: Shown) => Promise<void> }; dispatchEvent: (e: Event) => void }
    return new Promise<Shown>(done => { scope.registration.showNotification = async (...shown) => done(shown); scope.dispatchEvent(new (globalThis as unknown as { PushEvent: new (type: string, init: object) => Event }).PushEvent("push", { data })) })
  }, data)
  expect(await arrive(JSON.stringify({ title: "Pronto para retirada", body: "Pedido " + code, code }))).toMatchObject(["Pronto para retirada", { body: "Pedido " + code, tag: "pedido-" + code, data: { code } }])
  expect((await arrive("?"))[0]).toBe("Novidade no seu pedido")
  // Tapped with the store open on another page, and with it closed.
  await page.goto("/"); await expect(page.getByRole("heading", { level: 1, name: "Primos Teste" })).toBeVisible()
  await worker.evaluate(async code => { for (const client of await (self as unknown as { clients: { matchAll: () => Promise<{ postMessage: (m: object) => void }[]> } }).clients.matchAll()) client.postMessage({ type: "loja-aviso", code }) }, code)
  await expect(page.getByRole("heading", { level: 1, name: "Pedido " + code })).toBeVisible()
  await page.goto("/pedido?aviso=" + code); await expect(page.getByRole("heading", { level: 1, name: "Pedido " + code })).toBeVisible(); expect(new URL(page.url()).search).toBe("")
  await page.goto("/pedido?aviso=NADA-NADA"); await expect(page.getByRole("button", { name: new RegExp(code) })).toBeVisible()
  // Off means off, also on the next visit.
  await tap(page.getByRole("button", { name: new RegExp(code) })); const quiet = page.waitForResponse("**/api/store/track/quiet"); await tap(page.getByRole("button", { name: "Desligar" })); expect((await quiet).status()).toBe(200)
  await expect(ask).toBeVisible(); await page.reload(); await expect(ask).toBeVisible()
  // Over: nothing left to be told.
  const staff = await boss(page), { rows } = await staff.get("online"); await staff.post("online/reject", { id: rows.find((r: { code: string }) => r.code === code).id, reason: "other", message: "Teste", note: "" }); await expect(page.getByRole("heading", { name: "Pedido recusado" })).toBeVisible(); await expect(ask).toHaveCount(0)
  expect(errors).toEqual([])
})
test("explains on an iPhone that the app has to be installed first", async ({ browser, baseURL }) => {
  const phone = await browser.newContext({ baseURL, viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true, locale: "pt-BR", userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1" }), page = await phone.newPage()
  // Safari has no PushManager outside an installed app.
  await page.addInitScript(() => { delete (window as { PushManager?: unknown }).PushManager })
  await page.goto("/conta"); await expect(page.getByText("Adicionar à Tela de Início")).toBeVisible(); await page.screenshot({ path: test.info().outputPath("iphone.png"), fullPage: true })
  await order(page, small(page) ? "21977003333" : "21977004444"); await expect(page.getByText(/instale o app da loja e faça o próximo pedido por ele/)).toBeVisible(); await expect(page.getByRole("button", { name: "Receber avisos do pedido" })).toHaveCount(0)
  await phone.close()
})
test("invites to install on the home page, and never again once closed", async ({ page, browser, baseURL }) => {
  const tap = press(page), invite = page.getByRole("region", { name: "App da loja" }), title = page.getByRole("heading", { level: 1, name: "Primos Teste" })
  const offer = () => page.evaluate(() => { dispatchEvent(Object.assign(new Event("beforeinstallprompt", { cancelable: true }), { prompt: async () => { document.body.dataset.asked = "1" } })) })
  await page.goto("/"); await expect(title).toBeVisible(); await expect(invite).toHaveCount(0)
  await offer(); await expect(invite).toBeVisible(); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  for (const button of await invite.getByRole("button").all()) { const box = (await button.boundingBox())!; expect(Math.min(box.height, box.width)).toBeGreaterThanOrEqual(48) }
  await page.screenshot({ path: test.info().outputPath("invite.png") })
  await tap(invite.getByRole("button", { name: "Instalar", exact: true })); await expect(page.locator("body")).toHaveAttribute("data-asked", "1"); await expect(invite).toHaveCount(0)
  await page.reload(); await expect(title).toBeVisible(); await offer(); await tap(invite.getByRole("button", { name: "Fechar o convite para instalar" })); await expect(invite).toHaveCount(0)
  await page.reload(); await expect(title).toBeVisible(); await offer(); await page.goto("/conta"); await page.goto("/"); await expect(title).toBeVisible(); await offer(); await expect(invite).toHaveCount(0)
  // Closing it takes nothing from Minha conta.
  await tap(page.getByRole("link", { name: "Minha conta e pedidos" })); await expect(page.getByRole("button", { name: "Instalar neste aparelho" })).toBeVisible()
  const context = await browser.newContext({ baseURL, viewport: { width: 320, height: 640 }, hasTouch: true, isMobile: true, locale: "pt-BR", userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1" }), phone = await context.newPage(), hint = phone.getByRole("region", { name: "App da loja" })
  await phone.goto("/"); await expect(hint).toContainText("Adicionar à Tela de Início"); await expect(hint.getByRole("button")).toHaveCount(1); expect(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true); await phone.screenshot({ path: test.info().outputPath("invite-iphone.png") })
  // Opened from its icon, there is nothing left to install.
  await phone.addInitScript(() => Object.defineProperty(navigator, "standalone", { get: () => true })); await phone.reload(); await expect(phone.getByRole("heading", { level: 1, name: "Primos Teste" })).toBeVisible(); await expect(hint).toHaveCount(0)
  await context.close()
})
test("offers the installation when the browser allows it, and opens without signal after one visit", async ({ page, context }) => {
  const tap = press(page)
  await page.goto("/conta"); await expect(page.getByRole("heading", { name: "Minha conta" })).toBeVisible(); await expect(page.getByRole("button", { name: "Instalar neste aparelho" })).toHaveCount(0)
  await page.evaluate(() => { const offer = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), { prompt: async () => { document.body.dataset.asked = "1" } }); dispatchEvent(offer) })
  await tap(page.getByRole("button", { name: "Instalar neste aparelho" })); await expect(page.locator("body")).toHaveAttribute("data-asked", "1"); await expect(page.getByRole("button", { name: "Instalar neste aparelho" })).toHaveCount(0)
  await page.evaluate(() => navigator.serviceWorker.ready)
  const manifest = await (await page.request.get("/manifest.webmanifest")).json(); for (const icon of manifest.icons) expect((await page.request.get(icon.src)).ok(), icon.src).toBe(true); expect(manifest.icons.some((i: { purpose?: string }) => i.purpose === "maskable")).toBe(true); for (const name of ["badge-96", "apple-touch-icon"]) expect((await page.request.get(`/loja/${name}.png`)).ok(), name).toBe(true)
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", manifest.theme_color)
  // Never opened the menu's page while connected: the worker kept it by itself.
  await context.setOffline(true); await page.goto("/"); await expect(page.getByText(/^Sem conexão com o restaurante\.$/)).toBeVisible(); await expect(page.getByRole("heading", { level: 1, name: "Primos Teste" })).toBeVisible()
})
