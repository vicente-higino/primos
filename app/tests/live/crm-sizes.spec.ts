import { randomUUID } from "node:crypto"
import { expect, test, type Page } from "@playwright/test"
import { always, everyItem } from "../../src/crm/offers"
import { menuVersion, session, signIn } from "./session"
import { openView } from "../management"

// Every section of Clientes and Promoções, with programs in force and sales behind the figures, at five sizes.
test.use({ actionTimeout: 6_000 })
const boards = {
  Clientes: { "Visão geral": [], Cadastro: ["Clientes", "Repetidos", "Planilhas"], Segmentos: ["Segmentos", "Etiquetas"], Indicadores: ["Indicadores", "Oportunidades"], Fidelidade: ["Programas", "Recompensas", "Indicações", "Resultados"], Contato: [], Conferência: ["Casos", "Alterações"] },
  Promoções: { Promoções: ["Promoções", "Calendário"], Cupons: [], Campanhas: [], Simulador: [], Resultados: [], Limites: [] },
} as Record<string, Record<string, string[]>>
const earning = { rules: always, of: everyItem, minCents: 0, includeFee: false, includeDiscounted: true, includeCashback: false, whenRedeeming: true, methods: [], rounding: "down", holdDays: 0, enrolled: false }

async function seed(page: Page, headers: Record<string, string>, tag: string) {
  const send = async (path: string, data?: object) => { const r = await page.request.fetch("/api/" + path, { headers, data, method: data ? "POST" : "GET" }); expect(r.ok(), path + " " + await r.text().catch(() => "")).toBe(true); return r }
  const run = async (action: string, body: object) => (await (await send("crm", { action, requestId: randomUUID(), ...body })).json()).id as number
  const day = new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10)
  const publish = async (kind: string, name: string, definition: object, more: object = {}, campaignId: number | null = null) => {
    const id = await run("saveOffer", { kind, name, campaignId, definition }), row = (await (await send("crm/offers?kinds=" + kind)).json()).find((o: { id: number }) => o.id === id)
    await run("publishOffer", { id, revision: row.revision, ...more })
    return id
  }
  const offer = { text: "", rules: always, combine: "together", limits: {} }
  const segment = await run("saveSegment", { name: "Compradores " + tag, rules: { all: true, groups: [{ all: true, items: [{ field: "purchases", min: 1 }] }] } })
  const campaign = await run("saveCampaign", { fields: { name: "Campanha fictícia com um nome bem comprido " + tag, description: "", objective: "recover", segmentId: null, startsOn: day, endsOn: day, budget: 50_000, maxUses: null, perCustomer: null, owner: session.login, notes: "" } })
  await publish("promotion", "Desconto fictício de demonstração " + tag, { ...offer, internal: "", trigger: "auto", priority: 0, group: "", benefits: [{ kind: "amount", cents: 100, of: everyItem }] }, {}, campaign)
  const row = (await (await send("crm/campaigns")).json()).find((c: { id: number }) => c.id === campaign)
  await run("setCampaign", { id: campaign, revision: row.revision, status: "active" })
  const code = await publish("promotion", "Cupom fictício " + tag, { ...offer, internal: "", trigger: "code", priority: 0, group: "", benefits: [{ kind: "percent", percent: 500, of: everyItem }] })
  await run("createCoupons", { offerId: code, count: 20, prefix: "LOTE", batch: "Lote " + tag })
  const gift = await publish("reward", "Sobremesa fictícia " + tag, { ...offer, instructions: "", points: 10, benefits: [{ kind: "amount", cents: 300, of: everyItem }] })
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64")
  expect((await page.request.put(`/api/crm/offers/${gift}/image`, { headers: { ...headers, "content-type": "image/png" }, data: png })).ok()).toBe(true)
  expect((await page.request.get(`/api/crm/offers/${gift}/image`, { headers })).headers()["content-type"]).toBe("image/png")
  expect((await page.request.put(`/api/crm/offers/${gift}/image`, { headers: { ...headers, "content-type": "image/png" }, data: Buffer.from("<svg onload=alert(1)>") })).status()).toBe(400)
  if (tag === "desktop") {
    await publish("points", "Pontos", { ...earning, term: "pontos", earn: { mode: "amount", cents: 100, points: 1 }, welcome: 5 })
    await publish("cashback", "Cashback", { ...earning, percent: 500, cents: 0, first: 0, use: { minCents: 0, percent: 5_000, withOffers: true, methods: [] } }, { accept: true })
    await publish("tiers", "Níveis", { period: "always", days: 365, graceDays: 30, levels: [{ id: "bronze", name: "Bronze", tone: "neutral", spentCents: 0, orders: 1, points: 100, cashback: 0, benefits: "" }, { id: "ouro", name: "Ouro", tone: "warning", spentCents: 50_000, orders: 5, points: 150, cashback: 200, benefits: "Sobremesa no aniversário" }] })
    await publish("referral", "Indicações", { minCents: 0, referrer: { kind: "points", amount: 50 }, referred: { kind: "cashback", amount: 500 }, holdDays: 0 })
  }
  await publish("card", "Cartão fictício " + tag, { text: "", of: everyItem, rules: always, needed: 5, perUnit: true, minCents: 0, rewardId: gift, repeat: true, carry: true, enrolled: false })
  const name = "Maria Aparecida Fictícia de Albuquerque e Vasconcelos " + tag, phone = "219800" + (tag === "phone" ? "1" : "2")
  const customer = await (await send("customers", { action: "save", profile: { name, phone: phone + "0001", addresses: [{ label: "Casa", address: "Rua Fictícia, 100, apartamento 1203 bloco B", reference: "Portão azul" }] } })).json()
  await send("customers", { action: "save", profile: { name, phone: phone + "0002", addresses: [] } })
  const version = await menuVersion(page, headers), cents = Math.round(session.draft.total * 100) - 100
  for (let i = 0; i < 3; i++) {
    const order = await (await send("orders", { ...session.draft, id: randomUUID(), customer: customer.name, customerId: customer.id, customerVersion: customer.version, menuVersion: version, total: cents / 100, lines: session.draft.lines.map(l => ({ ...l, id: randomUUID() })), benefits: { codes: [], rewards: [], choices: [], cashback: 0, expectedCents: cents } })).json()
    await send("cash", { action: "pay", shiftId: 1, requestId: randomUUID(), orderId: order.id, method: "pix", expectedDueCents: cents })
  }
  for (const path of ["customers", "coupons", `results?from=${day}&to=${day}`]) {
    const reply = await send(`crm/export/${path}${path.includes("?") ? "&" : "?"}format=xlsx`)
    expect((await reply.body()).subarray(0, 2).toString("latin1"), path).toBe("PK")
  }
  return { segment, customer }
}

test("every section fits and keeps touch targets", async ({ page, hasTouch }, info) => {
  test.setTimeout(110_000)
  const errors: string[] = []
  page.on("pageerror", error => errors.push(error.message))
  const headers = await signIn(page)
  await seed(page, headers, info.project.name)
  await page.reload()
  const sizes = info.project.name === "desktop" ? [[1366, 768], [1024, 640]] : [[390, 844], [844, 390], [768, 1024]]
  const tap = (name: string, scope: ReturnType<Page["getByRole"]>) => { const b = scope.getByRole("button", { name, exact: true }); return hasTouch ? b.tap() : b.click() }
  const problems: string[] = []
  for (const [board, areas] of Object.entries(boards)) {
    await openView(page, board, target => hasTouch ? target.tap() : target.click())
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height })
      for (const [area, sections] of Object.entries(areas)) {
        await tap(area, page.getByRole("group", { name: "Áreas de " + board }))
        for (const item of sections.length ? sections : [""]) {
          const where = `${board} ${area} ${item} ${width}`
          if (item) await tap(item, page.getByRole("navigation", { name: area }))
          await expect(page.getByText(/^(Consultando|Carregando|Calculando|Buscando) .*…$/)).toHaveCount(0)
          if (await page.getByText(/Falha ao consultar|temporariamente indisponível/).count()) problems.push(where + ": falha")
          const found = await page.evaluate(() => ({ over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            small: [...document.querySelectorAll("main button")].filter(b => { const r = b.getBoundingClientRect(); return r.width > 0 && r.height < 44 && !b.closest("table") }).map(b => b.textContent) }))
          if (found.over > 1) problems.push(`${where}: passa ${found.over}px`)
          if (found.small.length) problems.push(`${where}: pequenos ${found.small.join(", ")}`)
          if (width === sizes[0][0]) await page.screenshot({ path: info.outputPath(`${board}-${area}-${item || "geral"}.png`.replaceAll(" ", "-")), fullPage: true })
        }
      }
    }
  }
  // Only one program of each kind runs at a time, and other specs turn on their own.
  const offers = await (await page.request.get("/api/crm/offers?kinds=promotion,points,cashback,tiers,referral,card", { headers })).json() as { id: number; revision: number; status: string }[]
  for (const { id, revision, status } of offers) if (status === "active") await page.request.post("/api/crm", { headers, data: { action: "setOffer", requestId: randomUUID(), id, revision, status: "archived" } })
  expect(problems).toEqual([])
  expect(errors).toEqual([])
})
