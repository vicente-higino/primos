import { expect, test, type Locator, type Page } from "@playwright/test"
import type { ProfileInput } from "../../src/customers"
import type { ChatPlace, Performance, ChatRow, ChatView, Entry, OrderDraft, OrderMethod, WhatsappCommand, WhatsappHealth, WhatsappOrder } from "../../src/whatsapp/model"

const now = Date.now(), at = (minutes: number) => new Date(now + minutes * 60_000).toISOString()
const row = (id: number, extra: Partial<ChatRow>): ChatRow => ({ id, phone: "+551190000020" + id, name: "", customer: "", state: "agent", reason: "", assignee: null, version: 3, withdrawn: false, muted: false, last: { text: "Oi", mine: false, at: at(-id) }, problems: 0, approvals: 0, ...extra })
const rows = [row(1, { name: "Ana Fictícia" }), row(2, { name: "Rui Fictício", state: "waiting", reason: "Alergia ou restrição alimentar" }), row(3, { name: "Bia Fictícia", approvals: 1 }), row(4, { problems: 1, state: "waiting", reason: "O cliente não recebeu a resposta" }), row(5, { name: "Um nome fictício bem comprido para caber na tela pequena", state: "human", assignee: "gerente" }), row(6, { name: "Fornecedor Fictício", state: "human", muted: true })]
const sent = (id: number, extra: Partial<Extract<Entry, { from: "agent" | "staff" }>>): Entry => ({ id: "s" + id, at: at(-1), body: "Confira o seu pedido:\n• 1× X-tudo · R$ 21,00\n\n*Total: R$ 21,00*", from: "agent", outboundId: id, state: "accepted", problem: "", actor: "", canResolve: false, ...extra })
const entries: Record<number, Entry[]> = {
  1: [{ id: "m1", at: at(-3), body: "Um x-tudo pra retirar", from: "customer" }, sent(1, { state: "accepted" }), sent(2, { state: "read" })],
  2: [{ id: "m2", at: at(-2), body: "Tenho alergia a leite", from: "customer" }, { id: "m3", at: at(-1), body: "Localização", from: "customer", location: { lat: -22.8, lng: -43.3 } }],
  3: [{ id: "m4", at: at(-2), body: "Um x-tudo", from: "customer" }, sent(5, { state: "approval", buttons: ["Confirmar pedido", "Mudar pedido", "Falar com atendente"] })], 4: [sent(6, { state: "uncertain", problem: "Sem confirmação. Confira no celular se chegou.", canResolve: true })], 5: [], 6: [],
}

const draft: OrderDraft = { lines: [{ id: "l1", productId: "X-tudo", name: "X-tudo", quantity: 1, changes: { "+Bacon": "1" } }, { id: "l2", productId: "Guaravita", name: "Guaravita", quantity: 1, changes: {} }], type: null, address: null, point: null, area: null, method: null, tender: "", name: "" }
const figures: Performance = { examples: 1, days: [{ day: "2026-12-28", chats: 9, orders: 4, alone: 3, canceled: 1, handoffs: { "Alergia ou restrição alimentar": 1, "Cliente pediu atendimento humano": 2 }, corrected: 1, replies: [6, 2, 1, 1, 0, 0], calls: 5, microUsd: 1900 }, { day: "2026-12-29", chats: 0, orders: 0, alone: 0, canceled: 0, handoffs: {}, corrected: 0, replies: [0, 0, 0, 0, 0, 0], calls: 0, microUsd: 0 }],
  corrections: [{ id: 7, chatId: 1, at: at(-90), actor: "gerente", sent: "customer", before: { lines: [{ name: "X-tudo", quantity: 1, changes: {} }], type: "Pickup", method: "Pix" }, after: { lines: [{ name: "X-tudo", quantity: 2, changes: { "-Cebola crua": "remove" } }], type: "Pickup", method: "Pix" }, changed: ["items"], verdict: null, example: "" }] }
const places: ChatPlace[] = ["Casa", "Trabalho", "Mãe", "Entrega · 02/12/2026"].map((label, i) => ({ label, address: `Rua Fictícia, ${i + 1}, Centro · Nova Iguaçu`, point: { lat: -22.75, lng: -43.45 }, area: null,
  place: { street: "Rua Fictícia", number: String(i + 1), complement: "", district: "Centro", city: "Nova Iguaçu", reference: i ? "" : "Portão azul" } }))
const both: OrderMethod["types"] = ["Delivery", "Pickup"]
const methods: OrderMethod[] = [{ id: "now:pix", name: "Pix agora", cash: false, ahead: true, types: both }, { id: "cash", name: "Dinheiro ao receber", cash: true, ahead: false, types: both }, { id: "pix", name: "Pix ao receber", cash: false, ahead: false, types: both }]
async function open(page: Page, health: Partial<WhatsappHealth> = {}, only = "", more = "") {
  const chats = structuredClone(rows)
  const calls: { path: string; body: WhatsappCommand | WhatsappOrder | { stopped: boolean } }[] = [], state = { stopped: null as WhatsappHealth["stopped"], refuse: "", more: [] as Entry[], chats }
  await page.route("**/api/whatsapp**", async route => {
    const url = new URL(route.request().url())
    if (route.request().method() === "POST") {
      if (state.refuse) return route.fulfill({ status: 409, json: { error: state.refuse } })
      const body = route.request().postDataJSON()
      calls.push({ path: url.pathname, body })
      if (body.action === "take") {
        const chat = chats.find(c => c.id === body.chatId)!
        chat.assignee = "gerente"; chat.state = "human"; chat.version++
      }
      if (url.pathname.endsWith("/order")) return route.fulfill({ json: { number: body.send === "kitchen" ? "1099" : null, told: true } })
      if ("stopped" in body) state.stopped = body.stopped ? { by: "gerente", at: at(0) } : null
      return route.fulfill({ json: { ok: true } })
    }
    if (url.pathname.endsWith("/performance")) return route.fulfill({ json: figures })
    if (url.pathname.endsWith("/profile")) return route.fulfill({ json: { name: "", since: null, lastDelivery: null, completed: 0, total: null, orders: [], places, more: false, shared: false } })
    if (url.pathname.endsWith("/chat")) {
      const chat = chats.find(r => r.id === Number(url.searchParams.get("id")))!
      const view: ChatView = { ...chat, draft: chat.id === 2 ? draft : { ...draft, lines: [] }, methods, openUntil: chat.id === 4 ? null : at(600), cart: chat.id === 2 ? ["1× X-tudo · sem cebola crua"] : [], quote: null, paying: chat.id === 3 ? { cents: 2100, until: at(12) } : null, order: chat.id === 1 ? { id: "o1", number: "1057" } : null, entries: [...entries[chat.id], ...chat.id === 2 ? state.more : []], more: false, audit: [{ id: 1, actor: "Cliente", action: "Autorizou o uso de IA", at: at(-9) }] }
      return route.fulfill({ json: view })
    }
    return route.fulfill({ json: { chats, agents: ["ana", "gerente"], health: { mode: "on", everyone: false, demo: false, problem: null, link: { phase: "ready", problem: "" }, heardAt: at(0), sendProblem: "", aiProblem: "", account: "active", quality: "GREEN", spentMicroUsd: 0, budgetMicroUsd: 10_000_000, sends: 3, sendLimit: 500, stopped: state.stopped, ...health } satisfies WhatsappHealth } })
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
  await tap(page.getByText("Com você", { exact: true }))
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
  await expect(page.getByText("Atendente parado", { exact: true })).toBeVisible()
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
  await tap(page.getByText("Fornecedor, família ou outro contato"))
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

test("whoever controls the agent sees its figures and says what a correction was", async ({ page, hasTouch }, info) => {
  const tap = (target: Locator) => hasTouch ? target.tap() : target.click(), button = (name: string) => page.getByRole("button", { name, exact: true })
  const { calls, state } = await open(page)
  await tap(button("Desempenho"))
  await expect(page.getByRole("definition").filter({ hasText: "75%" })).toContainText("3 de 4")
  await expect(page.getByRole("definition").filter({ hasText: "80%" })).toContainText("10 respostas")
  await expect(page.getByRole("region", { name: "Por que passou à equipe" })).toContainText("Cliente pediu atendimento humano")
  const card = page.getByRole("region", { name: "Correções da equipe" })
  await expect(card).toContainText("2× X-tudo · sem cebola crua")
  await expect(button("Salvar revisão")).toHaveCount(0)
  await tap(button("Erro do atendente"))
  await page.getByLabel("Exemplo para os testes (opcional)").fill("dois x-tudo sem cebola")
  for (const name of ["Erro do atendente", "Salvar revisão", "Abrir conversa"]) expect((await button(name).boundingBox())!.height).toBeGreaterThanOrEqual(48)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: info.outputPath("desempenho.png"), fullPage: true })
  // A refusal keeps what was written.
  state.refuse = "Tire nome, telefone e endereço do exemplo."
  await tap(button("Salvar revisão"))
  await expect(page.getByRole("alert").filter({ hasText: "Tire nome" })).toBeVisible()
  await expect(page.getByLabel("Exemplo para os testes (opcional)")).toHaveValue("dois x-tudo sem cebola")
  state.refuse = ""
  await tap(button("Salvar revisão"))
  await expect.poll(() => calls.at(-1)).toEqual({ path: "/api/whatsapp/correction", body: { id: 7, verdict: "agent", example: "dois x-tudo sem cebola" } })
  await tap(button("Abrir conversa"))
  await expect(page.getByRole("log", { name: "Mensagens" })).toContainText("Um x-tudo pra retirar")
})

test("the figures are only for whoever controls the agent", async ({ page }) => {
  await open(page, {}, "messaging.view,messaging.reply,orders.view")
  await expect(page.getByRole("button", { name: /^Precisam da equipe/ })).toBeVisible()
  await expect(page.getByRole("button", { name: "Desempenho", exact: true })).toHaveCount(0)
})
