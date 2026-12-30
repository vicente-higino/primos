// Screens of the restaurant while the server stops, the network drops and answers are lost, without any internet.
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { join } from "node:path"

const home = process.env.PRIMOS_HOME = mkdtempSync(join(tmpdir(), "primos-sem-rede-"))
const { audit, enroll, manager, sale, setup } = await import("./operations.ts")
const { openSection, openView } = await import("./management.ts")
const { ServerProcess } = await import("./server-process.ts")
const { db } = await import("../server/db.ts")
const { saveOrder } = await import("../server/orders.ts")
type Page = import("playwright").Page

const secret = await setup(), server = new ServerProcess({ PRIMOS_HOME: home }), outside: string[] = [], errors: string[] = []
const { chromium } = createRequire(import.meta.url)("playwright") as typeof import("playwright")
const browser = await chromium.launch({ channel: "chrome", headless: true })
const step = (text: string) => console.log("ok  " + text)
try {
  await server.start()
  const base = `http://127.0.0.1:${server.port}/`
  async function screen(width: number, height: number, station?: string) {
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: true })
    // No internet: anything that is not the restaurant's server fails, and is written down.
    await context.route(url => url.hostname !== "127.0.0.1", route => { outside.push(route.request().url()); return route.abort() })
    const page = await context.newPage()
    page.setDefaultTimeout(8000)
    page.on("pageerror", error => errors.push(error.message))
    const { authorization } = await enroll(station ? { station } : {})
    const token = station ? "" : (await server.call<{ token: string }>("POST", "session", { authorization }, { login: manager.login, secret })).data.token
    await page.addInitScript(([device, session]) => { localStorage.setItem("primos-device-token-v1", device); if (session) localStorage.setItem("primos-staff", session) }, [authorization.slice(7), token])
    await page.goto(base)
    await connected(page)
    return { page, context }
  }
  const connected = (page: Page, timeout = 8000) => page.getByText(/^(Servidor conectado|Conectado)$/).filter({ visible: true }).first().waitFor({ timeout })
  const away = (page: Page) => page.getByText(/^(Servidor indisponível|Sem servidor)$/).filter({ visible: true }).first().waitFor()
  const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: true })
  // Made here and announced by a request, as from another screen.
  const announce = async () => { const boss = await enroll(); const { data } = await server.call<{ token: string }>("POST", "session", boss, { login: manager.login, secret }); return { ...boss, "x-staff-session": data.token } }
  const boss = await announce()
  const place = async () => { const { status, data, error } = await server.call<{ id: string; number: string }>("POST", "orders", boss, await sale()); assert.equal(status, 201, error); return data }

  const desk = await screen(1280, 800), kds = await screen(1024, 768, "Grill")
  const first = await place(), ticket = (number: string) => kds.page.getByRole("article").filter({ hasText: "#" + number })
  await ticket(first.number).waitFor()

  await server.kill()
  await Promise.all([away(desk.page), away(kds.page)])
  await desk.page.getByText("Conexão interrompida. Tentando reconectar ao servidor local…").first().waitFor()
  await kds.page.getByText(/^Fila pausada · Dados das \d\d:\d\d/).first().waitFor()
  assert.ok(await ticket(first.number).getByRole("button", { name: "Iniciar preparo" }).isDisabled(), "nothing can be changed on old data")
  step("a stopped server is told apart, old data says its time and nothing can be tapped")
  // Written while the screens were away, as an order whose notice they never got.
  const missed = await saveOrder(await sale(), audit, false)
  await server.start()
  await Promise.all([connected(desk.page, 20_000), connected(kds.page, 20_000)])
  await ticket(missed.number).waitFor()
  assert.ok(await ticket(first.number).getByRole("button", { name: "Iniciar preparo" }).isEnabled())
  step("both screens come back by themselves with what they missed")

  // The step was saved and its answer never arrived.
  await kds.page.route("**/stations/Grill", async route => { await route.fetch(); await route.abort() }, { times: 1 })
  await ticket(first.number).getByRole("button", { name: "Iniciar preparo" }).tap()
  await ticket(first.number).getByRole("button", { name: "Marcar como pronto" }).waitFor()
  await kds.page.waitForTimeout(700)
  assert.equal(await ticket(first.number).getByRole("alert").count(), 0, "no error invites a second tap, which would mark it ready")
  step("a lost answer in the kitchen shows the ticket as it is")
  await kds.page.route("**/stations/Grill", route => route.fulfill({ status: 409, json: { error: "Este preparo já mudou. Confira a fila." } }), { times: 1 })
  await ticket(first.number).getByRole("button", { name: "Marcar como pronto" }).tap()
  await ticket(first.number).getByText("Este preparo já mudou. Confira a fila.").waitFor()
  step("a refusal in the kitchen gives the server's reason")

  // Long enough for the pause between tries to grow to eight seconds or more.
  await kds.context.setOffline(true)
  await away(kds.page)
  await kds.page.waitForTimeout(8000)
  const during = await place(), back = Date.now()
  await kds.context.setOffline(false)
  await connected(kds.page, 3000)
  await ticket(during.number).waitFor()
  assert.ok(Date.now() - back < 4000, "the network's return is noticed at once")
  step(`Wi-Fi back: the screen was up to date in ${Date.now() - back} ms`)
  for (let i = 0; i < 6; i++) { await kds.context.setOffline(true); await kds.page.waitForTimeout(150); await kds.context.setOffline(false); await kds.page.waitForTimeout(150) }
  await connected(kds.page)
  const last = await place()
  await ticket(last.number).waitFor()
  assert.equal(await ticket(last.number).count(), 1)
  step("many quick drops leave one connection and one ticket for each order")

  // The kitchen has screens here, and a lost slip still reaches whoever takes orders.
  for (const [press, status, says, answer, then] of [["tap", "uncertain", "Confira se saiu no papel", /^Saiu no papel/, ["dismissed"]], ["click", "failed", "Não imprimiu", /^Imprimir de novo/, ["pending", "sending", "captured"]]] as const) {
    const doubt = await place(), slip = { orderId: doubt.id, kind: "kitchen" }
    for (const limit = Date.now() + 8000; await db.printJob.count({ where: { ...slip, status: { in: ["pending", "sending"] } } }); await desk.page.waitForTimeout(50)) assert.ok(Date.now() < limit)
    await db.printJob.updateMany({ where: slip, data: { status } })
    await place()
    const alert = desk.page.getByRole("region", { name: "Comandas não impressas" }).getByRole("listitem").filter({ hasText: "#" + doubt.number })
    await alert.getByText(says).waitFor()
    await alert.getByRole("button", { name: answer })[press]()
    await alert.waitFor({ state: "detached" })
    assert.equal(await db.printJob.count({ where: { ...slip, status: { in: [...then] } } }), 1)
  }
  step("a slip in doubt is settled and a failed one printed again from Pedidos, by touch and by mouse")

  // A tab from before an update asks for a file that no longer exists.
  assert.equal((await fetch(base + "assets/FinanceBoard-antigo.js")).status, 404)
  await desk.page.route(/\/assets\/FinanceBoard[^/]*\.js/, route => route.fulfill({ status: 404, body: "" }))
  const open = async (name: string) => { const target = button(desk.page, name).filter({ visible: true }).first(); if (!await target.isVisible()) await button(desk.page, /^Mais/).first().tap(); await button(desk.page, name).filter({ visible: true }).first().tap() }
  await open("Financeiro")
  await desk.page.getByText("Não foi possível abrir esta tela.").waitFor()
  await open("Pedidos")
  await desk.page.getByText("#" + last.number).first().waitFor()
  assert.equal(await desk.page.getByText("Não foi possível abrir esta tela.").count(), 0)
  step("a screen that cannot open leaves the others working")
  errors.length = 0

  await server.call("POST", "data/backup", boss)
  for (const section of ["Dados", "Diagnóstico"]) {
    await desk.page.setViewportSize({ width: 1280, height: 900 })
    await openView(desk.page, "Gestão", target => target.tap())
    await openSection(desk.page, section, target => target.tap())
    await desk.page.getByRole("region", { name: section === "Dados" ? "Proteção dos dados" : "Situação agora" }).waitFor()
    for (const [width, height] of [[1280, 900], [768, 1024], [390, 844], [844, 390]]) {
      await desk.page.setViewportSize({ width, height })
      assert.ok(await desk.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${section} overflows at ${width}`)
      await desk.page.screenshot({ path: `data/outage-${section === "Dados" ? "dados" : "diagnostico"}-${width}.png`, fullPage: true })
    }
  }
  step("Dados and Diagnóstico fit at four sizes")
  assert.deepEqual(outside, [], "the screens ask nothing of the internet")
  assert.deepEqual(errors, [])
  console.log("Chrome: outages, lost answers, drops, an old tab and the protection of the data passed")
} catch (error) {
  for (const context of browser.contexts()) for (const page of context.pages()) console.error("----", page.url(), (await page.locator("body").innerText().catch(() => "")).slice(0, 700))
  throw error
} finally {
  await browser.close()
  await server.kill()
  await db.$disconnect()
  rmSync(home, { recursive: true, force: true, maxRetries: 5 })
}
