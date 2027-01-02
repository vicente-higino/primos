import { summaryOf } from "../../src/whatsapp/corrections"
import type { Correction } from "../../src/whatsapp/model"
import { expect, test, type Locator, type Page } from "@playwright/test"
import type { ProfileInput } from "../../src/customers"
import type { Ready } from "../../src/whatsapp/answers"
import { chatFilters, type ChatFilter, type ChatPlace, type Performance, type ChatRow, type ChatView, type Entry, type OrderDraft, type OrderMethod, type WhatsappCommand, type WhatsappHealth, type WhatsappOrder } from "../../src/whatsapp/model"

const now = Date.now(), at = (minutes: number) => new Date(now + minutes * 60_000).toISOString()
const row = (id: number, extra: Partial<ChatRow>): ChatRow => ({ id, phone: "+551190000020" + id, name: "", customer: "", state: "agent", reason: "", assignee: null, version: 3, withdrawn: false, muted: false, since: null, last: { text: "Oi", mine: false, at: at(-id) }, problems: 0, approvals: 0, ...extra })
const rows = [row(1, { name: "Ana Fictícia" }), row(2, { name: "Rui Fictício", state: "waiting", reason: "Alergia ou restrição alimentar", since: at(-3) }), row(3, { name: "Bia Fictícia", approvals: 1, since: at(-7) }), row(4, { problems: 1, state: "waiting", reason: "O cliente não recebeu a resposta", since: at(-18) }), row(5, { name: "Um nome fictício bem comprido para caber na tela pequena", state: "human", assignee: "gerente" }), row(6, { name: "Fornecedor Fictício", state: "human", muted: true })]
const sent = (id: number, extra: Partial<Extract<Entry, { from: "agent" | "staff" }>>): Entry => ({ id: "s" + id, at: at(-1), body: "Confira o seu pedido:\n• 1× X-tudo · R$ 21,00\n\n*Total: R$ 21,00*", from: "agent", outboundId: id, state: "accepted", problem: "", actor: "", canResolve: false, ...extra })
const entries: Record<number, Entry[]> = {
  1: [{ id: "m1", at: at(-3), body: "Um x-tudo pra retirar", from: "customer" }, sent(1, { state: "accepted" }), sent(2, { state: "read" })],
  2: [{ id: "m2", at: at(-2), body: "Tenho alergia a leite", from: "customer" }, { id: "m3", at: at(-1), body: "Localização", from: "customer", location: { lat: -22.8, lng: -43.3 } }],
  3: [{ id: "m4", at: at(-2), body: "Um x-tudo", from: "customer" }, sent(5, { state: "approval", buttons: ["Confirmar pedido", "Mudar pedido", "Falar com atendente"] })], 4: [sent(6, { state: "uncertain", problem: "Sem confirmação. Confira no celular se chegou.", canResolve: true })], 5: [], 6: [],
}

const draft: OrderDraft = { lines: [{ id: "l1", productId: "X-tudo", name: "X-tudo", quantity: 1, changes: { "+Bacon": "1" } }, { id: "l2", productId: "Guaravita", name: "Guaravita", quantity: 1, changes: {} }], type: null, address: null, point: null, area: null, method: null, tender: "", name: "" }
const figures: Omit<Performance, "corrections"> & { corrections: Correction[] } = { examples: 3, fresh: 1, days: [{ day: "2026-12-28", chats: 9, orders: 4, alone: 3, canceled: 1, handoffs: { "Alergia ou restrição alimentar": 1, "Cliente pediu atendimento humano": 2 }, corrected: 1, replies: [6, 2, 1, 1, 0, 0], calls: 5, microUsd: 1900 }, { day: "2026-12-29", chats: 0, orders: 0, alone: 0, canceled: 0, handoffs: {}, corrected: 0, replies: [0, 0, 0, 0, 0, 0], calls: 0, microUsd: 0 }],
  corrections: [{ id: 7, chatId: 1, at: at(-90), actor: "gerente", sent: "customer", source: { sure: true, said: [{ at: at(-95), text: "dois x-tudo sem cebola" }], reply: "Confira o seu pedido: 1× X-tudo", talk: "dois x-tudo sem cebola\nAtendente: É para entrega ou retirada?\n[Retirada]" }, before: { lines: [{ name: "X-tudo", quantity: 1, parts: [] }], type: "Pickup", method: "Pix" }, after: { lines: [{ name: "X-tudo", quantity: 2, parts: ["sem cebola crua"] }], type: "Pickup", method: "Pix" }, changed: ["items"], kind: "quantity", verdict: null, example: "" },
    { id: 6, chatId: null, at: at(-200), actor: "gerente", sent: "kitchen", source: null, before: { lines: [], type: "Pickup", method: "Pix" }, after: { lines: [], type: "Delivery", method: "Pix" }, changed: ["type"], kind: "type", verdict: "agent", example: "" }] }
const places: ChatPlace[] = ["Casa", "Trabalho", "Mãe", "Entrega · 02/12/2026"].map((label, i) => ({ label, address: `Rua Fictícia, ${i + 1}, Centro · Nova Iguaçu`, point: { lat: -22.75, lng: -43.45 }, area: null,
  place: { street: "Rua Fictícia", number: String(i + 1), complement: "", district: "Centro", city: "Nova Iguaçu", reference: i ? "" : "Portão azul" } }))
const both: OrderMethod["types"] = ["Delivery", "Pickup"]
const methods: OrderMethod[] = [{ id: "now:pix", name: "Pix agora", cash: false, ahead: true, types: both }, { id: "cash", name: "Dinheiro ao receber", cash: true, ahead: false, types: both }, { id: "pix", name: "Pix ao receber", cash: false, ahead: false, types: both }]
/** As the server does it, in small. */
const inFilter: Record<ChatFilter, (c: ChatRow) => boolean> = { needs: c => inFilter.approval(c) || inFilter.problems(c) || (!c.muted && c.state === "waiting"), mine: c => !c.muted && c.state === "human" && c.assignee === "gerente", approval: c => c.approvals > 0, problems: c => c.problems > 0, all: () => true }
const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
async function open(page: Page, health: Partial<WhatsappHealth> = {}, only = "", more = "") {
  // The fictional waits start relative to the time the worker loaded this file, even on a slow run.
  await page.clock.setFixedTime(now)
  const chats = structuredClone(rows)
  const calls: { path: string; body: WhatsappCommand | WhatsappOrder | { stopped: boolean } }[] = [], state = { report: structuredClone(figures), stopped: null as WhatsappHealth["stopped"], refuse: "", more: [] as Entry[], chats, searches: [] as string[], ready: [] as Ready[], slow: 0, broken: false }
  await page.route("**/api/whatsapp**", async route => {
    const url = new URL(route.request().url())
    /** The last chat of a page says where the next one starts. */
    const listed = (found: ChatRow[], after: string | null | undefined) => {
      const from = after ? found.findIndex(c => c.id === Number(after.split(".")[1])) + 1 : 0, chats = found.slice(from, from + 50)
      return route.fulfill({ json: { chats, upNext: state.chats.filter(c => !c.muted && (inFilter.needs(c) || !!c.since) && (!c.assignee || c.assignee === "gerente")).toSorted((a, b) => (a.since ?? "").localeCompare(b.since ?? "")).slice(0, 2), next: found.length > from + 50 ? "1." + chats.at(-1)!.id : null, counts: Object.fromEntries(Object.keys(chatFilters).map(f => [f, state.chats.filter(inFilter[f as ChatFilter]).length])), agents: ["ana", "gerente"], health: { mode: "on", everyone: false, demo: false, problem: null, link: { phase: "ready", problem: "" }, heardAt: at(0), sendProblem: "", aiProblem: "", account: "active", quality: "GREEN", spentMicroUsd: 0, budgetMicroUsd: 10_000_000, sends: 3, sendLimit: 500, stopped: state.stopped, ...health } satisfies WhatsappHealth } })
    }
    if (url.pathname.endsWith("/search")) {
      const { text, after } = route.request().postDataJSON() as { text: string; after?: string }
      state.searches.push(text)
      if (state.broken) return route.fulfill({ status: 500, json: { error: "" } })
      // The first letters answer last, as on a busy network.
      if (state.slow && text.length < 3) await new Promise(done => setTimeout(done, state.slow))
      return listed(state.chats.filter(c => plain(c.name + c.phone).includes(plain(text))), after).catch(() => {})
    }
    if (route.request().method() === "POST") {
      if (state.refuse) return route.fulfill({ status: 409, json: { error: state.refuse } })
      const body = route.request().postDataJSON()
      calls.push({ path: url.pathname, body })
      if (url.pathname.endsWith("/correction")) Object.assign(state.report.corrections.find(c => c.id === body.id)!, body)
      if (body.action === "take") {
        const chat = chats.find(c => c.id === body.chatId)!
        chat.assignee = "gerente"; chat.state = "human"; chat.version++
      }
      if (url.pathname.endsWith("/order")) return route.fulfill({ json: { number: body.send === "kitchen" ? "1099" : null, told: true } })
      if ("stopped" in body) state.stopped = body.stopped ? { by: "gerente", at: at(0) } : null
      return route.fulfill({ json: { ok: true } })
    }
    if (url.pathname.endsWith("/examples")) return route.fulfill({ json: { menu: [], examples: (url.searchParams.get("only") ? [7] : [5, 6, 7]).map(id => ({ id })) } })
    if (url.pathname.endsWith("/ready")) return route.fulfill({ json: state.ready })
    if (url.pathname.endsWith("/performance")) return state.broken ? route.fulfill({ status: 500, json: {} }) : route.fulfill({ json: { ...state.report, corrections: state.report.corrections.map(summaryOf) } })
    if (url.pathname.endsWith("/correction")) return route.fulfill({ json: state.report.corrections.find(c => c.id === Number(url.searchParams.get("id"))) })
    if (url.pathname.endsWith("/profile")) return route.fulfill({ json: { name: "", since: null, lastDelivery: null, completed: 0, total: null, orders: [], places, more: false, shared: false } })
    if (url.pathname.endsWith("/chat")) {
      const chat = state.chats.find(r => r.id === Number(url.searchParams.get("id")))
      if (!chat) return route.fulfill({ status: 404, json: { error: "Conversa não encontrada." } })
      const view: ChatView = { ...chat, reading: { added: [], gone: [], missing: [], doubt: null, pair: null, alone: false }, alerts: chat.id === 2 ? [{ reason: "Alergia ou restrição alimentar", messages: [{ text: "Tenho alergia a leite", at: at(-2) }] }] : [], draft: chat.id === 2 ? draft : { ...draft, lines: [] }, methods, openUntil: chat.id === 4 ? null : at(600), cart: chat.id === 2 ? ["1× X-tudo · sem cebola crua"] : [], quote: null, paying: chat.id === 3 ? { cents: 2100, until: at(12) } : null, order: chat.id === 1 ? { id: "o1", number: "1057" } : null, entries: [...entries[chat.id] ?? [], ...chat.id === 2 ? state.more : []], more: false, audit: [{ id: 1, actor: "Cliente", action: "Autorizou o uso de IA", at: at(-9) }] }
      return route.fulfill({ json: view })
    }
    const filter = (url.searchParams.get("filter") ?? "all") as ChatFilter, found = state.chats.filter(inFilter[filter])
    return listed(["needs", "approval", "problems"].includes(filter) ? found.toSorted((a, b) => (a.since ?? "").localeCompare(b.since ?? "")) : found, url.searchParams.get("after"))
  })
  await page.goto("/tests/browser/whatsapp.html" + "?" + (only && "only=" + only) + more)
  return { calls, state }
}

test("the team finds who waits, answers, approves, resolves and stops", async ({ page, hasTouch }, info) => {
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click(), button = (name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" })
  const back = async () => { if (hasTouch) await tap(button("Voltar")) }
  const { calls, state } = await open(page, { aiProblem: "Os créditos ou o limite da OpenAI acabaram" })
  await expect(page.getByRole("alert")).toContainText("1 cliente espera a equipe")
  await expect(page.getByText("Só números escolhidos")).toBeVisible()
  await expect(button(/^Precisam da equipe/)).toHaveAttribute("aria-pressed", "true")
  await expect(button(/Ana Fictícia/)).toHaveCount(0)
  await tap(button(/Rui Fictício/))
  const log = page.getByRole("log", { name: "Mensagens" })
  await expect(log).toContainText("Tenho alergia a leite")
  await expect(page.getByRole("status").filter({ hasText: "Alergia ou restrição alimentar" })).toBeVisible()
  await expect(log.getByRole("link", { name: "Abrir no mapa" })).toHaveAttribute("rel", "noreferrer")
  await expect(page.getByText("Rascunho", { exact: true })).toBeVisible()
  await expect(page.getByText("1× X-tudo · sem cebola crua")).toBeVisible()
  await tap(button("Assumir atendimento"))
  await expect.poll(() => calls.at(-1)?.body).toEqual({ action: "take", chatId: 2, version: 3 })
  await page.getByLabel("Resposta", { exact: true }).fill("Oi! Qual é a alergia?")
  state.refuse = "Conversa com ana. Peça para devolver."
  await tap(button("Enviar"))
  await expect(page.getByText(state.refuse)).toBeVisible()
  await expect(page.getByLabel("Resposta", { exact: true })).toHaveValue("Oi! Qual é a alergia?")
  state.refuse = ""
  await tap(button("Enviar"))
  await expect(page.getByLabel("Resposta", { exact: true })).toHaveValue("")
  expect(calls.at(-1)!.body).toMatchObject({ action: "reply", chatId: 2, body: "Oi! Qual é a alergia?" })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  for (const target of await page.locator("button:visible, summary:visible").all()) expect((await target.boundingBox())!.height, await target.innerText()).toBeGreaterThanOrEqual(47.5)
  await page.screenshot({ path: info.outputPath("thread.png"), fullPage: true })

  await back()
  await tap(button(/Bia Fictícia/))
  await expect(log).toContainText("Espera aprovação")
  await expect(page.getByRole("status").filter({ hasText: /Esperando o pagamento de R\$\s*21,00/ })).toBeVisible()
  await expect(log.getByRole("list", { name: "Botões da mensagem" })).toContainText("Confirmar pedido")
  await page.screenshot({ path: info.outputPath("approve.png"), fullPage: true })
  await tap(button("Enviar resposta"))
  await expect.poll(() => calls.at(-1)?.body).toEqual({ action: "approve", chatId: 3, outboundId: 5 })
  await back()
  await tap(button(/\(11\) 90000-0204/))
  await expect(log).toContainText("Sem confirmação. Confira no celular")
  await expect(page.getByLabel("Resposta", { exact: true })).toHaveCount(0)
  await expect(page.getByText(/Passaram 24 horas/)).toBeVisible()
  await tap(button("Enviar de novo"))
  const dialog = page.getByRole("dialog")
  await expect(dialog).toContainText("o cliente vai receber duas")
  await tap(dialog.getByRole("button", { name: "Não está no celular, enviar" }))
  await expect.poll(() => calls.at(-1)?.body).toEqual({ action: "resend", chatId: 4, outboundId: 6 })
  await expect(dialog).toHaveCount(0)

  await back()
  await tap(button(/^Todas/))
  await tap(button(/Um nome fictício/))
  await tap(page.locator("summary", { hasText: "Mais opções" }))
  await expect(page.getByText("O atendente virtual volta sozinho 2 horas depois da última resposta da equipe.")).toBeVisible()
  await back()
  await page.screenshot({ path: info.outputPath("list.png"), fullPage: true })
  await tap(button(/Ana Fictícia/))
  // What the provider took is never shown as delivered.
  await expect(log).toContainText("Aceita, entrega não confirmada")
  await tap(button("Abrir pedido #1057"))
  await expect(page.getByText("Pedido aberto #1057")).toBeVisible()
  await page.getByRole("button", { name: "Fechar" }).click()
  await tap(button("Parar atendente"))
  await tap(page.getByRole("dialog").getByRole("button", { name: "Parar agora" }))
  await expect(page.getByRole("region", { name: "Situação do atendente" }).getByText("Atendente parado", { exact: true })).toBeVisible()
  await expect(page.getByText("Responda pelo celular: o envio pelo Primos está parado.")).toBeVisible()
  await tap(button("Retomar atendente"))
  await expect.poll(() => calls.at(-1)?.body).toEqual({ stopped: false })
})

test("the screens say why customers hear that the restaurant is closed", async ({ page, hasTouch }, info) => {
  const board = page.getByRole("region", { name: "WhatsApp" }), elsewhere = page.getByRole("region", { name: "Outra tela" }), drawer = "Nenhum caixa aberto: o atendente responde que o restaurante está fechado."
  // Open by the published hours, with no drawer.
  await open(page, {}, "", "&agent=closed&opens=-1")
  await expect(board.getByText(drawer)).toBeVisible()
  await expect(elsewhere.getByText(drawer)).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: info.outputPath("closed.png"), fullPage: true })
  const go = elsewhere.getByRole("button", { name: "Ir para o Caixa" })
  expect((await go.boundingBox())!.height).toBeGreaterThanOrEqual(47.5)
  await (hasTouch ? go.tap() : go.click())
  await expect(page).toHaveTitle("Caixa")
  // Before opening time nobody forgot anything, so only the WhatsApp screen tells.
  await open(page, {}, "", "&agent=closed&opens=60")
  await expect(board.getByText(/Fora do horário: .+ Abre .+\./)).toBeVisible()
  await expect(elsewhere.getByRole("status")).toHaveCount(0)
  await page.screenshot({ path: info.outputPath("hours.png"), fullPage: true })
  await open(page, {}, "", "&agent=open")
  await expect(board.getByText(/Sem horário publicado/)).toBeVisible()
  // Stopped or off, it answers nobody.
  await open(page, { mode: "off" }, "", "&agent=closed&opens=-1")
  await expect(page.getByText("Atendente virtual desligado.")).toBeVisible()
  await expect(board.getByText(drawer)).toHaveCount(0)
})

test("whoever may only read gets no action, and off says so", async ({ page }) => {
  await open(page, {}, "orders.view,messaging.view")
  await page.getByRole("button", { name: /Rui Fictício/ }).click()
  await expect(page.getByRole("log", { name: "Mensagens" })).toContainText("Tenho alergia")
  for (const name of ["Assumir atendimento", "Enviar", "Parar atendente", "Apagar conversa"]) await expect(page.getByRole("button", { name, exact: true })).toHaveCount(0)
  await open(page, { mode: "off" })
  await expect(page.getByText("Atendente virtual desligado.")).toBeVisible()
})

test("a supplier is never answered, and can be served again", async ({ page, hasTouch }, info) => {
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click(), button = (name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" })
  const { calls } = await open(page)
  await tap(button(/^Todas/)); await tap(button(/Ana Fictícia/))
  await expect(button("Nunca atender este contato")).toHaveCount(0)
  await tap(page.getByText("Mais opções")); await expect(page.getByText("Fornecedor, família ou outro contato")).toBeVisible()
  await tap(button("Nunca atender este contato"))
  const dialog = page.getByRole("dialog", { name: "Nunca atender este contato?" })
  await expect(dialog).toContainText("não responde mais Ana Fictícia"); expect(calls).toHaveLength(0)
  await page.screenshot({ path: info.outputPath("mute.png") })
  await tap(dialog.getByRole("button", { name: "Nunca atender", exact: true }))
  await expect.poll(() => calls.at(-1)?.body).toEqual({ action: "mute", chatId: 1, version: 3 })
  await expect(dialog).toHaveCount(0)
  if (hasTouch) await tap(button("Voltar"))
  await expect(button(/Fornecedor Fictício/)).toContainText("Nunca atendido")
  await tap(button(/Fornecedor Fictício/))
  await expect(page.getByText("O atendente nunca responde este contato")).toBeVisible()
  for (const name of ["Assumir atendimento", "Devolver à fila", "Voltar ao atendente virtual", "Enviar"]) await expect(button(name)).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  for (const target of await page.locator("button:visible, summary:visible").all()) expect((await target.boundingBox())!.height, await target.innerText()).toBeGreaterThanOrEqual(47.5)
  await page.screenshot({ path: info.outputPath("muted.png"), fullPage: true })
  await tap(button("Voltar a atender"))
  await expect.poll(() => calls.at(-1)?.body).toEqual({ action: "unmute", chatId: 6, version: 3 })
})

test("Enter sends the answer once and keeps the field ready, and Shift+Enter starts a line", async ({ page, hasTouch }) => {
  const { calls, state } = await open(page), field = page.getByLabel("Resposta", { exact: true }), row = page.getByRole("button", { name: /Rui Fictício/ })
  await (hasTouch ? row.tap() : row.click())
  await field.focus()
  // Nothing to send yet.
  await page.keyboard.press("Enter"); await expect(field).toHaveValue(""); expect(calls).toHaveLength(0)
  await page.keyboard.type("Oi!"); await page.keyboard.press("Shift+Enter"); await page.keyboard.type("Qual é a alergia?")
  await expect(field).toHaveValue("Oi!\nQual é a alergia?"); expect(calls).toHaveLength(0)
  // Refused, the text stays without a line added.
  state.refuse = "Conversa com ana. Peça para devolver."
  await page.keyboard.press("Enter"); await expect(page.getByText(state.refuse)).toBeVisible(); await expect(field).toHaveValue("Oi!\nQual é a alergia?")
  state.refuse = ""
  await page.keyboard.down("Enter"); await page.keyboard.down("Enter"); await page.keyboard.up("Enter")
  await expect(field).toHaveValue("")
  expect(calls).toHaveLength(1); expect(calls[0].body).toMatchObject({ action: "reply", chatId: 2, body: "Oi!\nQual é a alergia?" })
  await expect(field).toBeFocused()
})

test("staff use the items the customer chose in the store, only when they say so", async ({ page, hasTouch }, info) => {
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click(), dialog = page.getByRole("dialog"), button = (name: string | RegExp, scope: Page | Locator = page) => scope.getByRole("button", { name, exact: typeof name === "string" })
  await open(page)
  await page.evaluate(() => { const real = window.fetch; window.fetch = async (...args) => { const reply = await real(...args); if (!String(args[0]).includes("/api/whatsapp/chat")) return reply; const body = await reply.json()
    return Response.json({ ...body, returned: { at: new Date().toISOString(), text: ["3× Guaravita"], lines: [{ id: "r1", productId: "Guaravita", name: "Guaravita", quantity: 3, changes: {} }] }, online: null }) } })
  await tap(button(/Rui Fictício/)); await tap(button("Corrigir pedido"))
  await expect(dialog.getByText("O cliente escolheu na loja")).toBeVisible(); await expect(button(/^(Remover|Tirar|Excluir).*X-tudo/, dialog)).toBeVisible(); await page.screenshot({ path: info.outputPath("returned.png") })
  const use = button("Usar estes itens", dialog); expect((await use.boundingBox())!.height).toBeGreaterThanOrEqual(47.5); await tap(use)
  await expect(dialog.getByText("O cliente escolheu na loja")).toBeHidden(); await expect(button(/^(Remover|Tirar|Excluir).*X-tudo/, dialog)).toBeHidden(); await expect(button(/^(Remover|Tirar|Excluir).*Guaravita/, dialog)).toBeVisible()
})

test("staff correct an order, send it back or register it", async ({ page, hasTouch }, info) => {
  const street = { id: 1, street: "Rua Teste das Flores", district: "Centro", city: "Nova Iguaçu", number: "", point: { lat: -22.75, lng: -43.45 } }
  await page.route("**/api/map/info", route => route.fulfill({ status: 404, body: "" }))
  await page.route("**/api/addresses", route => { const body = route.request().postDataJSON(); return route.fulfill({ json: [body.action === "number" ? { ...street, number: body.number } : street] }) })
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click(), dialog = page.getByRole("dialog"), button = (name: string | RegExp, scope: Page | Locator = page) => scope.getByRole("button", { name, exact: typeof name === "string" })
  const { calls, state } = await open(page), last = () => calls.at(-1)!.body as WhatsappOrder
  await tap(button(/Rui Fictício/))
  await tap(button("Corrigir pedido"))
  // The agent is out of the chat before anything is changed.
  await expect.poll(() => calls[0]?.body).toEqual({ action: "take", chatId: 2, version: 3 })
  await expect(dialog.getByText("Corrigir pedido").first()).toBeVisible()
  await expect(button(/^(Remover|Tirar|Excluir).*Guaravita/, dialog)).toBeVisible()
  await page.screenshot({ path: info.outputPath("edit.png") })
  await tap(button(/^(Remover|Tirar|Excluir).*Guaravita/, dialog))
  await tap(button("Dados", dialog))
  const pick = (group: string, name: string | RegExp) => tap(dialog.getByRole("group", { name: group }).getByRole("button", { name }))
  await pick("Tipo", "Entrega")
  // The same address search and map as Entregas.
  await dialog.getByRole("textbox", { name: "Endereço" }).fill("Rua Teste das"); await tap(button(/Rua Teste das Flores/, dialog).first())
  await dialog.getByRole("textbox", { name: "Número" }).fill("12")
  await expect(dialog.getByRole("button", { name: "Confirmar ponto" })).toBeVisible(); await tap(button("Confirmar ponto", dialog))
  const map = dialog.locator(".maplibregl-canvas"); await expect(map).toBeVisible()
  await tap(button("Corrigir no mapa", dialog)); await map.scrollIntoViewIfNeeded(); await (hasTouch ? map.tap({ position: { x: 70, y: 170 } }) : map.click({ position: { x: 70, y: 170 } }))
  await expect(dialog.getByText("Entrada ajustada manualmente")).toBeVisible(); await page.screenshot({ path: info.outputPath("map.png") })
  await tap(button("Confirmar ponto", dialog))
  await pick("Área de entrega", /^Longe/); await pick("Pagamento", "Dinheiro ao receber")
  await dialog.getByLabel("Troco para (R$)").fill("50")
  await page.screenshot({ path: info.outputPath("details.png"), fullPage: true })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await tap(button("Ver pedido", dialog)); await tap(button("Conferir pedido", dialog))
  await expect(dialog).toContainText("Rua Teste das Flores, 12"); await expect(dialog).toContainText("troco para R$ 50"); await expect(dialog).not.toContainText("Guaravita")
  for (const target of await dialog.locator("button:visible").all()) expect((await target.boundingBox())!.height, await target.innerText()).toBeGreaterThanOrEqual(47.5)
  await page.screenshot({ path: info.outputPath("review.png") })
  // Refused, it stays open with the reason.
  state.refuse = "A conversa mudou. Atualize e tente de novo."
  await tap(button("Registrar pedido", dialog)); await expect(dialog.getByText(state.refuse)).toBeVisible()
  state.refuse = ""
  await tap(button("Registrar pedido", dialog))
  await expect(page.getByText("Pedido #1099 registrado. O cliente recebe o número.")).toBeVisible()
  expect(last()).toMatchObject({ chatId: 2, send: "kitchen", type: "Delivery", area: "b", method: "cash", tender: "50", name: "Rui Fictício", address: { street: "Rua Teste das Flores", number: "12", district: "Centro", city: "Nova Iguaçu" }, lines: [{ productId: "X-tudo", quantity: 1, changes: { "+Bacon": "1" } }] })

  expect((last().point!.lat).toFixed(1)).toBe("-22.8"); expect(last().point!.lng.toFixed(1)).toMatch(/^-43\.[45]$/)

  // Unfinished, only the customer can complete it.
  await tap(button("Corrigir pedido"))
  await expect(dialog).toBeVisible()
  await tap(button("Conferir pedido", dialog))
  await expect(dialog.getByText(/Falta entrega ou retirada, pagamento\. Se enviar ao cliente, o atendente pergunta\./)).toBeVisible()
  await expect(button("Registrar pedido", dialog)).toBeDisabled()
  await tap(button("Enviar para o cliente confirmar", dialog))
  await expect(page.getByText(/O atendente voltou para a conversa/)).toBeVisible()
  expect(last()).toMatchObject({ send: "customer", type: null, method: null, address: null })
})

test("staff choose an address the customer already used", async ({ page, hasTouch }, info) => {
  await page.route("**/api/map/info", route => route.fulfill({ status: 404, body: "" }))
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click(), dialog = page.getByRole("dialog"), button = (name: string | RegExp, scope: Page | Locator = page) => scope.getByRole("button", { name, exact: typeof name === "string" })
  const { calls } = await open(page), used = dialog.getByRole("group", { name: "Endereços anteriores" })
  await tap(button(/Rui Fictício/)); await tap(button("Corrigir pedido")); await tap(button("Dados", dialog))
  await tap(dialog.getByRole("group", { name: "Tipo" }).getByRole("button", { name: "Entrega" }))
  await expect(button(/^Entrega · 02\/12/, used)).toHaveCount(0)
  await tap(button("Mais 1 endereço", dialog))
  await expect(button(/^Entrega · 02\/12/, used)).toBeVisible()
  await tap(button(/^Trabalho/, used)); await tap(button(/^Casa/, used))
  await expect(button(/^Casa/, used)).toHaveAttribute("aria-pressed", "true"); await expect(button(/^Trabalho/, used)).toHaveAttribute("aria-pressed", "false")
  await expect(dialog.getByLabel("Referência (opcional)")).toHaveValue("Portão azul")
  // Another address starts empty, and tapping again keeps what was typed.
  await tap(button("Outro endereço", used)); await expect(dialog.getByRole("textbox", { name: "Número" })).toHaveValue("")
  await tap(button(/^Casa/, used))
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  for (const target of await used.getByRole("button").all()) expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(47.5)
  await used.scrollIntoViewIfNeeded(); await page.screenshot({ path: info.outputPath("places.png") })
  await tap(button("Ver pedido", dialog)); await tap(button("Conferir pedido", dialog)); await tap(button("Salvar rascunho", dialog))
  await expect.poll(() => calls.at(-1)?.body).toMatchObject({ send: "draft", type: "Delivery", address: places[0].place, point: places[0].point })
})

test("staff open and edit the customer by the name, and hide the profile", async ({ page, hasTouch }, info) => {
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click(), button = (name: string | RegExp, scope: Page | Locator = page) => scope.getByRole("button", { name, exact: typeof name === "string" })
  let customer: ProfileInput | null = null
  const { calls, state } = await open(page), dialog = page.getByRole("dialog"), wide = info.project.name === "desktop"
  await page.route("**/api/customers", route => {
    const body = route.request().postDataJSON()
    if (body.action === "phone") return route.fulfill({ json: { customer, others: [] } })
    customer = { ...body.profile, id: 9, version: 1 }; state.chats.find(c => c.id === 2)!.customer = body.profile.name
    return route.fulfill({ json: customer })
  })
  await page.route("**/api/customers/*/orders**", route => route.fulfill({ json: [] }))
  await page.route("**/api/map/info", route => route.fulfill({ status: 404, body: "" }))
  await tap(button(/Rui Fictício/))
  // Not in Clientes yet: the form opens with what the chat knows.
  await tap(button(/^Rui Fictício \(11\)/))
  await expect(dialog.getByLabel("Nome do cliente")).toHaveValue("Rui Fictício"); await expect(dialog.getByLabel("Telefone com DDD")).toHaveValue("11900000202")
  await dialog.getByLabel("Nome do cliente").fill("Rui da Silva")
  await tap(button("Adicionar endereço", dialog)); await dialog.getByLabel("Identificação do endereço").fill("Casa"); await dialog.getByLabel("Endereço completo").fill("Rua Fictícia, 8, Centro · Nova Iguaçu")
  await tap(button("Salvar cliente", dialog)); await expect(dialog).toContainText("Cadastro salvo")
  await expect(button("Voltar à busca", dialog)).toHaveCount(0)
  await page.screenshot({ path: info.outputPath("person.png") })
  await tap(button("Fechar", dialog))
  await expect(button(/^Rui da Silva \(11\)/)).toBeVisible()
  // The address chosen there goes to the draft of this conversation.
  await tap(button(/^Rui da Silva \(11\)/)); await tap(button("Usar no rascunho", dialog))
  await expect(dialog).toContainText("Entrega")
  // What the customer writes meanwhile is seen, and does not lose the order.
  const chat = dialog.getByRole("region", { name: "Conversa" })
  if (wide) await expect(chat).toContainText("Tenho alergia a leite")
  state.more = [{ id: "m9", at: at(1), body: "E sem cebola, por favor", from: "customer" }]; const row = state.chats.find(c => c.id === 2)!; row.version = 8
  await page.evaluate(() => (window as unknown as { reload: () => void }).reload())
  if (!wide) { await expect(button("Conversa (1)", dialog)).toBeVisible(); await tap(button("Conversa (1)", dialog)) }
  await expect(chat).toContainText("E sem cebola"); await expect(chat.getByText("E sem cebola, por favor")).toBeInViewport()
  await expect(chat.getByRole("button")).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: info.outputPath("beside.png") })
  if (!wide) { await tap(button("Ver pedido", dialog)); await expect(button("Conversa", dialog)).toBeVisible() }
  await tap(button("Conferir pedido", dialog)); await tap(button("Salvar rascunho", dialog))
  await expect.poll(() => calls.at(-1)?.body).toMatchObject({ send: "draft", version: 8, type: "Delivery", address: { street: "Rua Fictícia", number: "8", district: "Centro" } })
  // Beside the conversation only where both fit, and it stays as left.
  const profile = page.getByRole("complementary", { name: "Perfil e pedidos" })
  if (!wide) return expect(button("Ocultar perfil")).toBeHidden()
  await expect(profile).toBeVisible(); await tap(button("Ocultar perfil")); await expect(profile).toBeHidden()
  await page.screenshot({ path: info.outputPath("collapsed.png") })
  await page.reload(); await tap(button(/^Todas/)); await tap(button(/Rui da Silva/)); await expect(button("Mostrar perfil")).toBeVisible(); await expect(profile).toBeHidden()
  await tap(button("Mostrar perfil")); await expect(profile).toBeVisible(); await expect(button("Editar cadastro", profile)).toBeVisible()
})

test("works by keyboard alone", async ({ page, hasTouch }) => {
  test.skip(hasTouch, "Keyboard on the cashier screen")
  await open(page)
  await page.getByRole("button", { name: /Rui Fictício/ }).focus()
  await page.keyboard.press("Enter")
  await page.getByLabel("Resposta", { exact: true }).focus()
  await page.keyboard.type("Oi")
  await page.keyboard.press("Tab")
  await expect(page.getByRole("button", { name: "Enviar", exact: true })).toBeFocused()
})

test("one case at a time, inline or back from the inbox, with the period and draft intact", async ({ page, hasTouch }, info) => {
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click(), button = (name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" })
  const { calls, state } = await open(page)
  await tap(button("Desempenho")); await tap(button("30 dias"))
  await expect(page.getByRole("definition").filter({ hasText: "75%" })).toBeVisible()
  await expect(page.getByText("3 de 4", { exact: true })).toBeVisible()
  const card = page.getByRole("region", { name: "Correções da equipe" })
  await expect(card).toContainText("Mensagem que levou a isso“dois x-tudo sem cebola”")
  await expect(card).toContainText("X-tudo: 1× → 2×")
  await expect(card.getByText("Atendente anotou")).toBeHidden()
  expect((await button("Erro do atendente").boundingBox())!.y - (await button("30 dias").boundingBox())!.y).toBeLessThan(720)
  await fits(page)
  await page.screenshot({ path: info.outputPath("desempenho.png"), fullPage: true })
  await tap(card.getByText("Comparar pedidos completos"))
  await expect(card.getByText("2× X-tudo · sem cebola crua")).toBeVisible()
  await tap(button(/^Revisadas/))
  const ranked = page.getByRole("region", { name: "O que melhorar primeiro" })
  await tap(ranked.getByText("1. Entrega ou retirada · Retirada → Entrega"))
  await expect(ranked).toContainText("A conversa já foi apagada.")
  await expect(button("Salvar revisão")).toHaveCount(0)
  await tap(button(/^Para revisar/)); await tap(button("Erro do atendente"))
  await tap(page.getByText("Exemplo para os testes (opcional)", { exact: true }))
  await tap(button("Usar a conversa"))
  const example = page.getByLabel("Mensagens do exemplo")
  await expect(example).toHaveValue("dois x-tudo sem cebola\nAtendente: É para entrega ou retirada?\n[Retirada]")
  await example.fill("dois por favor")
  await tap(button("Ver conversa"))
  await expect(card.getByRole("log", { name: "Mensagens" })).toContainText("Um x-tudo pra retirar")
  await expect(button("Enviar")).toHaveCount(0)
  await tap(button("Fechar conversa")); await expect(example).toHaveValue("dois por favor")
  await tap(button("Ver conversa")); await tap(button("Abrir conversa"))
  await expect(page.getByRole("log", { name: "Mensagens" })).toContainText("Um x-tudo pra retirar")
  if (!wide(page)) await tap(button("Voltar"))
  await tap(button("Desempenho"))
  await expect(button("30 dias")).toHaveAttribute("aria-pressed", "true")
  await expect(example).toHaveValue("dois por favor")
  await tap(button("Fechar conversa"))
  await fits(page)
  state.refuse = "Tire nome, telefone e endereço do exemplo."
  await tap(button("Salvar revisão"))
  await expect(page.getByRole("alert").filter({ hasText: "Tire nome" })).toBeVisible()
  await expect(example).toHaveValue("dois por favor")
  state.refuse = ""
  await tap(button("Salvar revisão"))
  await expect.poll(() => calls.at(-1)).toEqual({ path: "/api/whatsapp/correction", body: { id: 7, verdict: "agent", kind: "quantity", example: "dois por favor" } })
  await expect(button(/^Para revisar/)).toHaveText("Para revisar0")
  await tap(button(/^Revisadas/))
  await expect(ranked).toContainText("Erros do atendente · 2")
  await tap(ranked.getByText(/Quantidade · X-tudo/))
  await expect(example).toHaveValue("dois por favor")
  await tap(page.getByText("Conversa e equipe", { exact: true }))
  await expect(page.getByText("80% em até 10 s")).toBeVisible()
  await expect(page.getByText("10 respostas")).toBeVisible()
  await tap(page.getByText("Por que passou à equipe", { exact: true }))
  await expect(page.getByText("Cliente pediu atendimento humano", { exact: true })).toBeVisible()
  await tap(page.getByText("OpenAI", { exact: true }).first())
  await expect(page.getByText("Custo por pedido")).toBeVisible()
  await expect(page.getByText("Exemplos de todos os períodos · 1 novo de 3")).toBeVisible()
  await fits(page)
})

test("a failed period never shows the previous figures, and an empty period has just one message", async ({ page, hasTouch }) => {
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click(), button = (name: string) => page.getByRole("button", { name, exact: true })
  const { state } = await open(page)
  await tap(button("Desempenho"))
  await expect(button("Ver conversa")).toBeVisible()
  state.broken = true
  await tap(button("90 dias"))
  await expect(page.getByText("Não foi possível consultar o período escolhido.")).toBeVisible()
  await expect(page.getByRole("term")).toHaveCount(0)
  await expect(button("Ver conversa")).toHaveCount(0)
  state.broken = false
  state.report.corrections = []
  state.report.days = [figures.days[1]]
  await tap(button("Tentar de novo"))
  await expect(page.getByText("Sem movimento neste período.")).toBeVisible()
  await expect(page.getByRole("term")).toHaveCount(0)
  await expect(button("Baixar todos")).toBeVisible()
  await expect(page.getByText("Exemplos de todos os períodos · 1 novo de 3")).toBeVisible()
  state.report.days = [{ ...figures.days[1], canceled: 1 }]
  await tap(button("30 dias"))
  await tap(page.getByText("Qualidade e correções", { exact: true }))
  await expect(page.getByText("Cancelados depois", { exact: true }).first()).toBeVisible()
  await tap(page.getByText("Por dia", { exact: true }))
  await expect(page.getByRole("table")).toContainText("29/12")
})

test("every pending case and every occurrence of a ranked mistake can be reached", async ({ page, hasTouch }) => {
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click(), button = (name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" })
  const { state } = await open(page)
  const [pending, reviewed] = state.report.corrections
  state.report.corrections = [pending, { ...pending, id: 8, actor: "ana" }, ...Array.from({ length: 201 }, (_, i) => ({ ...reviewed, id: 10 + i, actor: "equipe" + i }))]
  await tap(button("Desempenho")); await tap(button("Cliente mudou"))
  await tap(button("Próxima")); await expect(page.getByText(/· ana$/)).toBeVisible()
  await expect(button("Cliente mudou")).toHaveAttribute("aria-pressed", "false")
  await tap(button("Anterior")); await expect(button("Cliente mudou")).toHaveAttribute("aria-pressed", "true")
  await tap(button(/^Revisadas/))
  await tap(button(/Entrega ou retirada · Retirada → Entrega/))
  await expect(page.getByText("1 de 201", { exact: true })).toBeVisible()
  await tap(button("Próxima")); await expect(page.getByText(/· equipe1 ·/)).toBeVisible()
})

test("the figures are only for whoever controls the agent", async ({ page }) => {
  await open(page, {}, "messaging.view,messaging.reply,orders.view")
  await expect(page.getByRole("button", { name: /^Precisam da equipe/ })).toBeVisible()
  await expect(page.getByRole("button", { name: "Desempenho", exact: true })).toHaveCount(0)
})

const wide = (page: Page) => page.viewportSize()!.width >= 800
const reload = (page: Page) => page.evaluate(() => (window as unknown as { reload: () => void }).reload())
const fits = async (page: Page) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  for (const target of await page.locator("button:visible, summary:visible").all()) expect((await target.boundingBox())!.height, await target.innerText()).toBeGreaterThanOrEqual(47.5)
}
const crowd = (count: number) => Array.from({ length: count }, (_, i) => row(100 + i, { name: "Cliente " + (i + 1), phone: "+55119100" + String(i).padStart(5, "0") }))

test("who waits longest comes first, with the reason, the time and who has the chat", async ({ page, hasTouch }, info) => {
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click(), { state } = await open(page), list = page.getByRole("list", { name: "Lista de conversas" }), lines = list.getByRole("button")
  await expect(lines).toHaveCount(3)
  for (const [i, words] of [["(11) 90000-0204", "Aguardando há 18 min", "Envio para conferir · O cliente não recebeu a resposta", "Ninguém assumiu"], ["Bia Fictícia", "Aguardando há 7 min", "Resposta para aprovar", "Atendente virtual"], ["Rui Fictício", "Aguardando há 3 min", "Alergia ou restrição alimentar"]].entries())
    for (const word of words) await expect(lines.nth(i)).toContainText(word)
  expect(await list.locator("[data-wait]").evaluateAll(all => all.map(e => (e as HTMLElement).dataset.wait))).toEqual(["late", "long", "new"])
  const filter = (name: string) => page.getByRole("group", { name: "Conversas", exact: true }).getByRole("button", { name })
  for (const [name, count] of [["Precisam da equipe", 3], ["Minhas conversas", 1], ["Aguardando aprovação", 1], ["Envios para conferir", 1], ["Todas", 6]] as const) await expect(filter(name)).toHaveText(name + count)
  await fits(page); await page.screenshot({ path: info.outputPath("needs.png"), fullPage: true })
  await tap(filter("Minhas conversas")); await expect(lines).toHaveCount(1); await expect(lines.first()).toContainText("Com você")
  await tap(filter("Aguardando aprovação")); await expect(lines).toHaveCount(1); await expect(lines.first()).toContainText("Bia")
  await tap(filter("Envios para conferir")); await expect(lines.first()).toContainText("Envio para conferir")
  state.chats.splice(0); await tap(filter("Precisam da equipe")); await expect(page.getByText("Ninguém espera a equipe agora.")).toBeVisible()
})

test("search looks everywhere, ignores answers that come late and stays when coming back", async ({ page, hasTouch }, info) => {
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click(), { state } = await open(page), lines = page.getByRole("list", { name: "Lista de conversas" }).getByRole("button"), field = page.getByRole("searchbox", { name: "Buscar conversa" }), button = (name: string) => page.getByRole("button", { name, exact: true })
  state.chats.push(...crowd(200), row(400, { name: "Conceição Antiga", phone: "+5511933334444" })); state.slow = 900
  await field.fill("co"); await expect.poll(() => state.searches).toContain("co")
  await field.fill("conceicao")
  await expect(lines).toHaveCount(1); await expect(lines).toContainText("Conceição Antiga"); await expect(page.getByText("1 conversa encontrada")).toBeVisible()
  await page.waitForTimeout(1100); await expect(lines).toHaveCount(1)
  await expect(page.getByRole("group", { name: "Conversas", exact: true }).locator("[aria-pressed=true]")).toHaveCount(0)
  // One request for each pause, not for each letter.
  await field.fill(""); await expect(lines).toHaveCount(3); state.searches.splice(0); await field.pressSequentially("conceicao", { delay: 30 }); await expect(lines).toHaveCount(1); await expect.poll(() => state.searches).toEqual(["conceicao"])
  await page.screenshot({ path: info.outputPath("search.png"), fullPage: true })
  await tap(lines.first()); await expect(page.getByRole("log", { name: "Mensagens" })).toBeVisible()
  if (!wide(page)) await tap(button("Voltar"))
  await expect(field).toHaveValue("conceicao"); await expect(lines).toHaveCount(1)
  await field.fill("ninguém assim"); await expect(page.getByText("Nenhuma conversa encontrada.")).toBeVisible(); await fits(page)
  await page.screenshot({ path: info.outputPath("search-empty.png"), fullPage: true })
  await tap(button("Limpar busca")); await expect(field).toHaveValue(""); await expect(page.getByRole("button", { name: /^Precisam da equipe/ })).toHaveAttribute("aria-pressed", "true"); await expect(lines.filter({ hasText: "Bia Fictícia" })).toBeVisible()
  state.broken = true; await field.fill("ana"); await expect(page.getByText("Não foi possível buscar.")).toBeVisible()
  state.broken = false; await tap(button("Tentar de novo")); await expect(lines.filter({ hasText: "Ana Fictícia" })).toBeVisible()
})

test("older conversations are pages away, and each stays open while others arrive", async ({ page, hasTouch }, info) => {
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click(), { state } = await open(page), lines = page.getByRole("list", { name: "Lista de conversas" }).getByRole("button"), button = (name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" })
  state.chats.push(...crowd(200)); await tap(button(/^Todas/)); await expect(lines).toHaveCount(50); await expect(button("Página anterior")).toHaveCount(0)
  await tap(button("Próxima página")); await expect(lines.first()).toContainText("Cliente 45"); await expect(lines).toHaveCount(50)
  await page.screenshot({ path: info.outputPath("page.png") })
  await tap(lines.filter({ hasText: /^Cliente 60/ })); await expect(page.getByRole("log", { name: "Mensagens" })).toBeVisible()
  await page.getByLabel("Resposta", { exact: true }).fill("Já vou ver")
  // It leaves the page, and stays open with what was typed.
  state.chats.unshift(...state.chats.splice(state.chats.findIndex(c => c.name === "Cliente 60"), 1), row(900, { name: "Chegou agora" })); await reload(page)
  await expect(page.getByLabel("Resposta", { exact: true })).toHaveValue("Já vou ver"); await expect(button(/Cliente 60 \(11\)/)).toBeVisible()
  if (!wide(page)) { await tap(button("Voltar")); await expect(page.getByLabel("Resposta", { exact: true })).toHaveCount(0) }
  else await expect(lines.first()).toContainText("Cliente 60")
  await tap(button("Página anterior")); await expect(lines.filter({ hasText: "Chegou agora" })).toBeVisible()
  // Another conversation, and back: the answer is still there.
  await tap(lines.filter({ hasText: "Ana Fictícia" })); await expect(page.getByLabel("Resposta", { exact: true })).toHaveValue("")
  if (!wide(page)) await tap(button("Voltar"))
  await tap(lines.filter({ hasText: /^Cliente 60/ }).first()); await expect(page.getByLabel("Resposta", { exact: true })).toHaveValue("Já vou ver")
})

test("reading further up is not interrupted by a new message", async ({ page, hasTouch }, info) => {
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click(), { state } = await open(page), log = page.getByRole("log", { name: "Mensagens" }), fresh = page.getByRole("button", { name: "Novas mensagens" })
  const said = (i: number): Entry => ({ id: "x" + i, at: at(i), body: "Mensagem número " + i, from: "customer" }), top = () => log.evaluate(e => e.scrollTop), atEnd = (i: number) => expect.poll(async () => await log.getByText("Mensagem número " + i, { exact: true }).count() && await log.evaluate(e => e.scrollHeight - e.scrollTop - e.clientHeight < 2)).toBe(true)
  state.more = Array.from({ length: 30 }, (_, i) => said(i)); await tap(page.getByRole("button", { name: /Rui Fictício/ }))
  await atEnd(29)
  // On a phone the conversation takes the screen, not what is above it.
  if (!wide(page)) await expect.poll(async () => (await page.getByRole("button", { name: "Voltar", exact: true }).boundingBox())!.y).toBeLessThan(80)
  state.more.push(said(30)); await reload(page); await atEnd(30); await expect(fresh).toHaveCount(0)
  await log.evaluate(e => { e.scrollTop = 200 }); await page.waitForTimeout(100); await expect(fresh).toHaveCount(0)
  state.more.push(said(31)); await reload(page); await expect(fresh).toBeVisible(); expect(await top()).toBe(200)
  await page.screenshot({ path: info.outputPath("new-messages.png") })
  await tap(fresh); await atEnd(31); await expect(fresh).toHaveCount(0)
})

test("a review opens a conversation that is in no list, and one that was erased says so", async ({ page, hasTouch }, info) => {
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click(), { state } = await open(page), button = (name: string) => page.getByRole("button", { name, exact: true })
  // Ana, of the correction, is not among those who need the team.
  await tap(button("Desempenho")); await tap(button("Ver conversa")); await tap(button("Abrir conversa")); await expect(page.getByRole("log", { name: "Mensagens" })).toContainText("Um x-tudo pra retirar")
  if (wide(page)) await expect(page.getByRole("list", { name: "Lista de conversas" }).getByRole("button", { name: /Ana Fictícia/ })).toHaveAttribute("aria-pressed", "true")
  // Erased on another screen meanwhile.
  state.chats.splice(0, 1); await reload(page)
  await expect(page.getByText(/Esta conversa não existe mais/)).toBeVisible(); await fits(page); await page.screenshot({ path: info.outputPath("gone.png"), fullPage: true })
  await tap(button("Voltar às conversas")); await expect(page.getByRole("button", { name: /Rui Fictício/ })).toBeVisible()
})

test("the keyboard follows what is opened and comes back to the row", async ({ page, hasTouch }) => {
  test.skip(hasTouch, "Keyboard on the cashier screen and on narrow windows")
  await page.setViewportSize({ width: 700, height: 800 }); await open(page)
  const line = page.getByRole("button", { name: /Bia Fictícia/ })
  await page.getByRole("searchbox", { name: "Buscar conversa" }).focus()
  for (let i = 0; i < 12 && !await line.evaluate(e => e === document.activeElement); i++) await page.keyboard.press("Tab")
  await expect(line).toBeFocused(); expect(await line.evaluate(e => getComputedStyle(e).outlineStyle)).not.toBe("none")
  await page.keyboard.press("Enter"); await expect(page.getByRole("log", { name: "Mensagens" })).toBeVisible()
  await page.keyboard.press("Tab"); await expect(page.getByRole("button", { name: "Voltar", exact: true })).toBeFocused()
  await page.keyboard.press("Enter"); await expect(line).toBeFocused()
})

test("fits a tablet, a cashier screen and a phone on its side", async ({ page, hasTouch }, info) => {
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click()
  for (const [name, width, height] of [["tablet", 768, 1024], ["tablet-side", 1024, 768], ["phone-side", 812, 375], ["small", 320, 568], ["cashier", 1366, 768]] as const) {
    await page.setViewportSize({ width, height }); const { state } = await open(page); state.chats.push(...crowd(60))
    await expect(page.getByRole("button", { name: /Rui Fictício/ })).toBeVisible(); await fits(page); await page.screenshot({ path: info.outputPath(name + "-list.png") })
    await tap(page.getByRole("button", { name: /Rui Fictício/ })); const field = page.getByLabel("Resposta", { exact: true })
    await expect(field).toBeVisible(); await fits(page)
    await page.screenshot({ path: info.outputPath(name + "-chat.png") })
    // With the on-screen keyboard only about half of the height is left.
    if (width < 800) { await page.setViewportSize({ width, height: Math.round(height * .55) }); await field.focus(); await field.scrollIntoViewIfNeeded(); await expect(field).toBeInViewport(); await expect(page.getByRole("button", { name: "Enviar", exact: true })).toBeInViewport() }
  }
})

test("the answer is at hand as soon as a conversation opens, and only the messages scroll", async ({ page, hasTouch }, info) => {
  const said = (i: number): Entry => ({ id: "x" + i, at: at(i - 40), body: "Mensagem número " + i, from: i % 3 ? "customer" : "phone" })
  for (const [width, height, room] of [[1366, 768, 200], [1024, 768, 200], [768, 1024, 300], [375, 720, 200], [812, 375, 90], [740, 360, 80], [320, 568, 60]] as const) {
    await page.setViewportSize({ width, height }); const { state } = await open(page); state.more = Array.from({ length: 30 }, (_, i) => said(i))
    // The alert of other screens is hidden on this one, except in this test page.
    await page.addStyleTag({ content: '[role="alert"]:not(section[aria-label="WhatsApp"] *), section[aria-label="Outra tela"] { display: none !important }' })
    const row = page.getByRole("button", { name: /Rui Fictício/ }), field = page.getByLabel("Resposta", { exact: true }), log = page.getByRole("log", { name: "Mensagens" })
    await (hasTouch ? row.tap() : row.click())
    const size = width + "x" + height
    for (const target of [field, page.getByRole("button", { name: "Enviar", exact: true }), page.getByRole("button", { name: "Corrigir pedido" }), page.getByRole("status", { name: "Avisos do cliente" })]) await expect(target, size).toBeInViewport({ ratio: .95 })
    await expect(log.getByText("Mensagem número 29", { exact: true })).toBeInViewport()
    expect((await log.boundingBox())!.height, size).toBeGreaterThanOrEqual(room)
    await page.screenshot({ path: info.outputPath("open-" + size + ".png") })
    // Typing with the keyboard up: the warning, the last message and the field.
    if (width < 800) {
      await field.focus(); await page.setViewportSize({ width, height: Math.round(height * .55) })
      await expect(field, size).toBeInViewport({ ratio: .95 }); await expect(page.getByRole("button", { name: "Enviar", exact: true }), size).toBeInViewport({ ratio: .95 })
      await page.screenshot({ path: info.outputPath("typing-" + size + ".png") })
    }
  }
})

test("a payment is only interrupted by somebody who was told", async ({ page, hasTouch }, info) => {
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click(), button = (name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" })
  const { calls, state } = await open(page), dialog = page.getByRole("dialog", { name: "Interromper o pagamento?" }), field = page.getByLabel("Resposta", { exact: true })
  await tap(button(/Bia Fictícia/)); await tap(button("Assumir atendimento"))
  await expect(dialog).toContainText(/pagando R\$\s*21,00/); expect(calls).toHaveLength(0)
  await page.screenshot({ path: info.outputPath("interrupt.png") })
  await tap(dialog.getByRole("button", { name: "Voltar" })); await expect(dialog).toHaveCount(0); expect(calls).toHaveLength(0)
  // Answering takes the chat too, and shows what will be sent.
  await field.fill("Oi, sou da equipe"); await field.press("Enter")
  await expect(dialog).toContainText("Oi, sou da equipe"); expect(calls).toHaveLength(0)
  state.refuse = "A conversa mudou. Atualize e tente de novo."
  await tap(dialog.getByRole("button", { name: "Interromper e enviar" })); await expect(dialog).toContainText(state.refuse); await expect(field).toHaveValue("Oi, sou da equipe")
  state.refuse = ""
  await tap(dialog.getByRole("button", { name: "Interromper e enviar" }))
  await expect.poll(() => calls.at(-1)?.body).toMatchObject({ action: "reply", chatId: 3, body: "Oi, sou da equipe", endPayment: true }); await expect(dialog).toHaveCount(0); await expect(field).toHaveValue("")
  await tap(button("Descartar e assumir")); await tap(dialog.getByRole("button", { name: "Interromper e assumir" }))
  await expect.poll(() => calls.at(-1)?.body).toEqual({ action: "discard", chatId: 3, outboundId: 5, endPayment: true })
})

test("an answer is changed before it is approved, and nothing written is lost", async ({ page, hasTouch }, info) => {
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click(), button = (name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" })
  const { calls, state } = await open(page), field = page.getByLabel("Resposta do atendente"), reply = page.getByLabel("Resposta", { exact: true })
  // A summary the customer confirms has no such button.
  await tap(button(/Bia Fictícia/)); await expect(button("Enviar resposta")).toBeVisible(); await expect(button("Mudar resposta")).toHaveCount(0)
  const first = sent(8, { state: "approval", body: "Você quer entrega ou retirada?", buttons: ["Entrega", "Retirada"], mayEdit: true })
  state.more = [first]; if (hasTouch) await tap(button("Voltar"))
  await tap(button(/Rui Fictício/)); await reply.fill("Um momento"); await tap(button("Mudar resposta"))
  await expect(field).toBeFocused(); await expect(field).toHaveValue("Você quer entrega ou retirada?")
  // The one it had cannot leave by mistake.
  await expect(button("Enviar resposta")).toHaveCount(1); await expect(page.getByText("Em edição")).toBeVisible()
  await expect(field).toBeInViewport(); await expect(button("Enviar resposta")).toBeInViewport(); await page.screenshot({ path: info.outputPath("change.png") })
  for (const target of await page.locator("button:visible").all()) expect((await target.boundingBox())!.height, await target.innerText()).toBeGreaterThanOrEqual(47.5)
  await field.fill("Rui, é entrega ou retirada?")
  // Another conversation, and back.
  if (hasTouch) await tap(button("Voltar"))
  await tap(button(/Bia Fictícia/)); if (hasTouch) await tap(button("Voltar"))
  await tap(button(/Rui Fictício/)); await expect(field).toHaveValue("Rui, é entrega ou retirada?")
  state.refuse = "Não mude nem acrescente preços."; await tap(button("Enviar resposta")); await expect(page.getByText(state.refuse)).toBeVisible(); await expect(field).toHaveValue("Rui, é entrega ou retirada?")
  state.refuse = ""; await tap(button("Enviar resposta"))
  await expect.poll(() => calls.at(-1)?.body).toEqual({ action: "approve", chatId: 2, outboundId: 8, body: "Rui, é entrega ou retirada?" })
  await expect(field).toHaveCount(0); await expect(reply).toHaveValue("Um momento")
  // The customer wrote meanwhile, and the agent has another answer.
  await tap(button("Mudar resposta")); await field.fill("Entrega ou retirada, Rui?")
  state.more = [{ ...first, state: "canceled" } as Entry]; await reload(page)
  await expect(page.getByText(/já saiu, venceu ou deu lugar a outra/)).toBeVisible(); await expect(button("Enviar resposta")).toHaveCount(0); await page.screenshot({ path: info.outputPath("replaced.png") })
  await tap(button("Usar como minha resposta")); await expect(reply).toHaveValue("Entrega ou retirada, Rui?")
})

test("a ready answer goes to the reply, and is only sent by whoever read it", async ({ page, hasTouch }, info) => {
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click(), button = (name: string | RegExp, scope: Page | Locator = page) => scope.getByRole("button", { name, exact: typeof name === "string" })
  const { calls, state } = await open(page), field = page.getByLabel("Resposta", { exact: true }), dialog = page.getByRole("dialog", { name: "Respostas prontas" })
  await tap(button(/Rui Fictício/)); await expect(field).toBeVisible(); await expect(button("Respostas prontas")).toHaveCount(0)
  state.ready = [{ id: "a", title: "Reservas", phrases: ["reserva"], text: "Não fazemos reservas. As mesas são por ordem de chegada." }, { id: "b", title: "Estacionamento", phrases: ["estacionamento", "vaga"], text: "Temos vagas na rua ao lado." }, { id: "c", title: "Comprida", phrases: ["wifi"], text: "x".repeat(500) }]
  state.more = [{ id: "m9", at: at(1), body: "Tem estacionamento?", from: "customer" }]
  if (hasTouch) await tap(button("Voltar")); else await tap(button(/Bia Fictícia/))
  await tap(button(/Rui Fictício/)); await field.fill("Oi, Rui!"); await page.screenshot({ path: info.outputPath("ready-field.png") })
  await tap(button("Respostas prontas"))
  // What was asked comes first.
  await expect(dialog.getByRole("listitem").first()).toContainText("Estacionamento"); await expect(dialog.getByText("Combina com a pergunta")).toHaveCount(1); await page.screenshot({ path: info.outputPath("ready.png") })
  await tap(button(/^Estacionamento/, dialog)); await expect(dialog).toHaveCount(0)
  await expect(field).toHaveValue("Oi, Rui!\nTemos vagas na rua ao lado."); await expect(field).toBeFocused(); expect(calls).toHaveLength(0)
  // One that does not fit is never cut.
  await field.fill("y".repeat(600)); await tap(button("Respostas prontas")); await expect(button(/^Comprida/, dialog)).toBeDisabled(); await tap(button("Fechar", dialog))
  await field.fill("Temos vagas."); await tap(button("Enviar")); await expect.poll(() => calls.at(-1)?.body).toMatchObject({ action: "reply", chatId: 2, body: "Temos vagas." })
})

test("after an answer, who waits longest is one tap away", async ({ page, hasTouch }, info) => {
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click(), button = (name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" })
  const { calls, state } = await open(page), next = button(/^Próxima conversa/), field = page.getByLabel("Resposta", { exact: true }), rui = state.chats[1]
  // Still waiting, the open chat comes first.
  await tap(button(/Rui Fictício/)); await expect(field).toBeVisible(); await expect(next).toHaveCount(0)
  await field.fill("Já vejo"); rui.state = "human"; rui.assignee = "gerente"; rui.since = null; await tap(button("Enviar"))
  await expect(next).toContainText("(11) 90000-0204"); await expect(next).toContainText("Aguardando há 18 min"); await expect(next).toBeInViewport(); await expect(field).toBeInViewport()
  expect((await next.boundingBox())!.height).toBeGreaterThanOrEqual(47.5); await page.screenshot({ path: info.outputPath("next.png") })
  const before = calls.length; await tap(next)
  await expect(page.getByRole("log", { name: "Mensagens" })).toContainText("Sem confirmação. Confira no celular"); expect(calls).toHaveLength(before)
  if (hasTouch) await expect.poll(async () => (await button("Voltar").boundingBox())!.y).toBeLessThan(80)
  // With a colleague, or with nobody waiting, there is nobody to go to.
  state.chats[3].assignee = "ana"; state.chats[2].approvals = 0; state.chats[2].since = null
  if (hasTouch) await tap(button("Voltar"))
  await tap(button(/^Minhas conversas/)); await tap(button(/Um nome fictício/)); await expect(field).toBeVisible(); await expect(next).toHaveCount(0)
})

test("who has each chat is seen at a glance", async ({ page, hasTouch }, info) => {
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click(), button = (name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" })
  const { state } = await open(page), lines = page.getByRole("list", { name: "Lista de conversas" }).getByRole("button"), who = (name: string) => lines.filter({ hasText: name }).locator("[data-who]"), bar = page.locator("details[data-who]")
  state.chats.push(row(7, { name: "Leo Fictício", state: "human", assignee: "ana" })); await tap(button(/^Todas/))
  for (const [name, kind, text] of [["Ana Fictícia", "robot", "Atendente virtual"], ["Rui Fictício", "nobody", "Ninguém assumiu"], ["Um nome fictício", "you", "Com você"], ["Leo Fictício", "person", "Com ana"], ["Fornecedor", "off", "Nunca atendido"]]) { await expect(who(name)).toHaveAttribute("data-who", kind); await expect(who(name)).toHaveText(text) }
  await page.screenshot({ path: info.outputPath("who-list.png"), fullPage: true })
  await tap(button(/Ana Fictícia/)); await expect(bar).toHaveAttribute("data-who", "robot"); await expect(bar).toContainText("Atendente virtual atendendo"); await page.screenshot({ path: info.outputPath("who-chat.png") })
  // Stopped, it attends nobody.
  await tap(button("Parar atendente")); await tap(page.getByRole("dialog").getByRole("button", { name: "Parar agora" }))
  await expect(bar).toHaveAttribute("data-who", "off"); await expect(bar).toContainText("Atendente parado")
})

test("a warning stays after taking the chat, in the order and in its review", async ({ page, hasTouch }, info) => {
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click(), button = (name: string | RegExp, scope: Page | Locator = page) => scope.getByRole("button", { name, exact: typeof name === "string" })
  const { calls, state } = await open(page), dialog = page.getByRole("dialog"), told = (scope: Page | Locator) => scope.getByRole("status", { name: "Avisos do cliente" })
  await tap(button(/Rui Fictício/)); await tap(button("Assumir atendimento")); await expect.poll(() => state.chats[1].state).toBe("human")
  await expect(button("Assumir atendimento")).toHaveCount(0)
  await expect(told(page)).toContainText("Alergia ou restrição alimentar"); await expect(told(page)).toContainText("Tenho alergia a leite")
  await page.screenshot({ path: info.outputPath("taken.png") })
  await tap(button("Corrigir pedido")); await expect(told(dialog)).toContainText("Tenho alergia a leite"); await page.screenshot({ path: info.outputPath("alert-edit.png") })
  await tap(button("Conferir pedido", dialog)); await expect(told(dialog)).toContainText("Tenho alergia a leite"); await page.screenshot({ path: info.outputPath("alert-review.png") })
  await tap(button("Voltar", dialog)); await tap(button("Fechar", dialog)); await expect(dialog).toHaveCount(0)
  // Taken, it still waits for an answer, and the list says why.
  if (hasTouch) await tap(button("Voltar"))
  await tap(button(/^Minhas conversas/)); const row = page.getByRole("list", { name: "Lista de conversas" }).getByRole("button", { name: /Rui Fictício/ })
  await expect(row).toContainText("Aguardando há 3 min"); await expect(row).toContainText("Alergia ou restrição alimentar")
  await tap(row); await tap(page.getByText("Mais opções")); await tap(button("Não precisa responder"))
  await expect.poll(() => calls.at(-1)?.body).toEqual({ action: "settle", chatId: 2, version: 4 })
})

test("only what is new is downloaded, and what a version fixed leaves the list of mistakes", async ({ page, hasTouch }, info) => {
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click(), button = (name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" })
  const { calls, state } = await open(page), [first, other] = state.report.corrections
  // The same mistake twice, one of them fixed before, and another only fixed.
  state.report.corrections = [{ ...first, verdict: "agent" }, { ...first, id: 5, at: at(-900), verdict: "agent", fixed: "0.9.49" }, { ...other, fixed: "0.9.49" }]
  await tap(button("Desempenho")); await tap(button(/^Revisadas/))
  const ranked = page.getByRole("region", { name: "O que melhorar primeiro" }), fixed = page.getByRole("region", { name: "Já corrigidos" })
  await expect(ranked).toContainText("Erros do atendente · 1")
  await expect(ranked.getByRole("listitem")).toHaveCount(1); await expect(ranked).toContainText("Corrigido na versão 0.9.49, e voltou")
  await expect(fixed.getByRole("button")).toHaveText(/Corrigido na versão 0\.9\.49.*2/)
  await fits(page)
  await page.screenshot({ path: info.outputPath("corrigidos.png"), fullPage: true })
  const saving = page.waitForEvent("download"), before = calls.length
  await tap(button("Baixar novos"))
  expect((await saving).suggestedFilename()).toMatch(/^whatsapp-learned-\d{4}-\d\d-\d\d\.json$/)
  await expect.poll(() => calls.slice(before)).toEqual([{ path: "/api/whatsapp/examples", body: { taken: [7] } }])
  state.report.fresh = 0
  await tap(button("30 dias"))
  await expect(page.getByText("nenhum novo de 3")).toBeVisible(); await expect(button("Baixar novos")).toHaveCount(0)
  // One that cannot be marked only comes again, and the file is there all the same.
  state.refuse = "Sem permissão."
  const again = page.waitForEvent("download")
  await tap(button("Baixar todos")); await again
  await expect(page.getByText("Não foi possível baixar os exemplos.")).toHaveCount(0)
})
