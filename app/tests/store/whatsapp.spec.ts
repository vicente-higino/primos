import { mkdirSync } from "node:fs"
import { expect, test, type BrowserContext, type Page } from "@playwright/test"
import { ports } from "./ports"
import { boss, press, session, signIn, staff } from "./session"

// Both journeys of an order that starts in WhatsApp, with a stand-in of WhatsApp (tests/store/serve.ts). Its application is never
// opened: wa.me is answered by a page of the test.
const shots = "data/store-shots", chat = "http://127.0.0.1:" + ports.chat
const mine = (page: Page) => page.viewportSize()!.width < 600 ? "+5511900000202" : "+5511900000201"
const phoneOf = async (page: Page): Promise<{ received: string[]; wrote: number }> => (await page.request.get(chat + "/?phone=" + mine(page).slice(1))).json()
/** Writes in the chat, or taps a button shown as [title](id), and gives what came back. */
async function say(page: Page, body: string) {
  const { received } = await phoneOf(page); await page.request.post(chat, { data: { from: mine(page), body } })
  await expect.poll(async () => (await phoneOf(page)).received.length, { timeout: 10_000 }).toBeGreaterThan(received.length)
  return (await phoneOf(page)).received.at(-1)!
}
const last = async (page: Page, text: RegExp) => { await expect.poll(async () => (await phoneOf(page)).received.at(-1), { timeout: 10_000 }).toMatch(text); return (await phoneOf(page)).received.at(-1)! }
const button = (text: string, title: string) => { const found = [...text.matchAll(/\[([^\]]+)\]\(([^)]+)\)/g)].find(m => m[1] === title); expect(found, title + " in " + text).toBeTruthy(); return found![0] }
/** Asks for the menu and then for the link, as a customer would. */
async function invited(page: Page) {
  const menu = await say(page, "cardápio"), link = /http:\/\/\S+\/montar#[\w-]{43}/.exec(await say(page, button(menu, "Montar pedido")))?.[0]
  expect(link).toBeTruthy(); return link!
}
async function answerWa(context: BrowserContext) { const seen: string[] = []; await context.route("https://wa.me/**", route => { seen.push(route.request().url()); return route.fulfill({ contentType: "text/html", body: "<h1>Conversa</h1>" }) }); return seen }
async function choose(page: Page, tap: ReturnType<typeof press>) {
  await page.getByLabel("Buscar no cardápio").or(page.getByRole("searchbox")).first().fill(session.burger.name)
  await tap(page.getByRole("link", { name: new RegExp(session.burger.name) }).first()); await tap(page.getByRole("button", { name: /Adicionar ao carrinho/ }))
}
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
const cartOf = (page: Page) => page.evaluate(() => localStorage.getItem("loja-carrinho"))

test.beforeAll(() => { mkdirSync(shots, { recursive: true }) })
test.beforeEach(async ({ page }) => { await page.request.post(chat, { data: { forget: mine(page) } }) })

test("from the chat to the store and back, confirmed in WhatsApp", async ({ page, context, browser }, info) => {
  const tap = press(page), opened = await answerWa(context), number = "https://wa.me/5511900000100"
  // This browser already had a cart and somebody's details of its own.
  await page.goto("/p/" + session.burger.id); await tap(page.getByRole("button", { name: /Adicionar ao carrinho/ })); await page.evaluate(() => localStorage.setItem("loja-dados", JSON.stringify({ name: "Outra Pessoa", phone: "(21) 90000-1234", place: null, remember: true })))
  await expect.poll(() => cartOf(page)).toContain(session.burger.id); const own = await cartOf(page)
  const link = await invited(page); await page.goto(link)
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible(); await expect(page).not.toHaveURL(/#/); expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, location.href]))).not.toContain(link.split("#")[1])
  await expect(page.getByRole("button", { name: "Ver carrinho" })).toBeHidden(); await expect(page.getByRole("link", { name: "Minha conta e pedidos" })).toBeHidden()
  // Another browser with the same link sees nothing.
  const other = await browser.newContext(), stranger = await other.newPage(); await stranger.goto(link); await expect(stranger.getByRole("heading", { name: "Link indisponível" })).toBeVisible(); await expect(stranger.getByRole("alert")).toContainText("Peça um novo link pelo WhatsApp"); await expect(stranger.getByRole("link", { name: "Pedir novo link pelo WhatsApp" })).toHaveAttribute("href", number); await other.close()

  await choose(page, tap); await page.reload(); await tap(page.getByRole("button", { name: /Ver carrinho/ }))
  const back = page.getByRole("button", { name: "Continuar no WhatsApp" }), here = page.getByRole("button", { name: /^Finalizar aqui/ })
  for (const one of [back, here]) { await expect(one).toBeEnabled(); expect((await one.boundingBox())!.height).toBeGreaterThanOrEqual(48) }
  await page.screenshot({ path: `${shots}/${info.project.name}-whatsapp-cart.png`, fullPage: true })
  const size = page.viewportSize()!
  for (const [width, height] of [[320, 568], [740, 360], [1024, 700]]) { await page.setViewportSize({ width, height }); await fits(page); await back.scrollIntoViewIfNeeded(); await expect(back).toBeInViewport(); await here.scrollIntoViewIfNeeded(); await expect(here).toBeInViewport() }
  await page.setViewportSize(size)
  // Without signal the items stay, and the answer lost on the way is the same return.
  await context.setOffline(true); await tap(back); await expect(page.getByText("Seus itens continuam aqui.")).toBeVisible(); await context.setOffline(false)
  const before = await phoneOf(page); let lost = true
  await page.route("**/api/store/whatsapp/return", async route => { if (!lost) return route.continue(); lost = false; await route.fetch(); await route.abort() })
  await tap(back); await tap(page.getByRole("button", { name: "Tentar de novo" }))
  await expect.poll(() => page.url()).toContain("wa.me"); expect(opened).toEqual([number])
  // The next question comes by itself: the customer sent nothing.
  const asked = await last(page, /entrega ou retirada/i), after = await phoneOf(page); expect(after.wrote).toBe(before.wrote); expect(after.received.length).toBe(before.received.length + 1)
  const pays = await say(page, button(asked, "Retirada")), summary = await say(page, button(pays, "Pix")); expect(summary).toContain("Confira o seu pedido"); expect(summary).toContain("1× " + session.burger.name)
  const done = await say(page, button(summary, "Confirmar pedido")); expect(done).toMatch(/Pedido confirmado! O número é \*#\d+/)
  // The ordinary cart is as it was.
  await page.goto("/"); expect(await cartOf(page)).toBe(own); expect(await page.evaluate(() => localStorage.getItem("loja-dados"))).toContain("Outra Pessoa")
  await page.goto("/finalizar"); await expect(page.getByLabel("Telefone com DDD")).toBeVisible()
  const number_ = /#(\d+)/.exec(done)![1], manager = await boss(page), order = (await manager.get("queue")).orders.find((o: { number: string }) => o.number === number_); expect(order.source).toBe("WhatsApp")
})

test("a browser that does not leave shows the way back", async ({ page, context }, info) => {
  const tap = press(page); // An answer without a page leaves the browser where it is, as when the application is not allowed to open.
  await context.route("https://wa.me/**", route => route.fulfill({ status: 204 }))
  await page.goto(await invited(page)); await choose(page, tap); await tap(page.getByRole("button", { name: /Ver carrinho/ })); await tap(page.getByRole("button", { name: "Continuar no WhatsApp" }))
  await expect(page.getByText("Seus itens foram enviados para a conversa.")).toBeVisible(); await expect(page.getByRole("link", { name: "Voltar ao WhatsApp" })).toHaveAttribute("href", "https://wa.me/5511900000100")
  await last(page, /entrega ou retirada/i); await page.screenshot({ path: `${shots}/${info.project.name}-whatsapp-sent.png` })
  // Reloaded, it still says so, and a checkout left open sends nothing.
  await page.reload(); await expect(page.getByText("Seus itens foram enviados para a conversa.")).toBeVisible()
  // Another page in the same tab is the ordinary store.
  await page.goto("/"); await expect(page.getByRole("link", { name: "Minha conta e pedidos" })).toBeVisible()
})

test("finished in the store, without the phone, and told in WhatsApp", async ({ page, context }, info) => {
  const tap = press(page); await answerWa(context); const name = "Loja Fictícia " + info.project.name
  await page.goto(await invited(page)); await choose(page, tap); await tap(page.getByRole("button", { name: /Ver carrinho/ }))
  await tap(page.getByRole("button", { name: "Retirada" }).or(page.getByRole("radio", { name: "Retirada" })).first()); await tap(page.getByRole("button", { name: /^Finalizar aqui/ }))
  await expect(page.getByRole("heading", { name: "Finalizar pedido" })).toBeVisible(); await expect(page.getByLabel("Telefone com DDD")).toHaveCount(0); await expect(page.locator('input[type="tel"]')).toHaveCount(0)
  await expect(page.getByText("Vamos usar o número desta conversa do WhatsApp para acompanhar seu pedido.")).toBeVisible(); expect(await page.content()).not.toContain("90000020")
  await page.getByLabel("Nome", { exact: true }).fill(name); await tap(page.getByRole("radio", { name: /^Pix/ }).first())
  await page.screenshot({ path: `${shots}/${info.project.name}-whatsapp-checkout.png`, fullPage: true }); await fits(page)
  // The answer never comes. The same order is found, and not sent twice.
  let lost = true; await page.route("**/api/store/whatsapp/orders", async route => { if (!lost) return route.continue(); lost = false; await route.fetch(); await route.abort() })
  const { wrote } = await phoneOf(page); await tap(page.getByRole("button", { name: "Enviar pedido" })); await expect(page.getByText("Não sabemos se o pedido chegou")).toBeVisible()
  await page.reload(); await expect(page).toHaveURL(/\/pedido#/); await expect(page.getByRole("heading", { name: "Aguardando o restaurante" })).toBeVisible()
  await page.request.post(chat, { data: { clock: 8_000 } }); await last(page, /Recebemos seu pedido/)
  await signIn(page); await tap(page.getByRole("button", { name: "Ver pedidos online" })); const card = page.getByRole("article").filter({ hasText: name }); await expect(card).toContainText("iniciado no WhatsApp"); await expect(card).toHaveCount(1)
  await page.screenshot({ path: `${shots}/${info.project.name}-whatsapp-inbox.png` }); await tap(card.getByRole("button", { name: "Aceitar pedido" }))
  const told = await last(page, /^Pedido confirmado!/); expect(told).toContain("Pagamento na retirada: Pix"); expect((await phoneOf(page)).wrote).toBe(wrote)
  await page.request.post(chat, { data: { clock: 0 } })
})
