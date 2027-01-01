import { expect, test, type Locator, type Page } from "@playwright/test"
import type { RestaurantOrder } from "../../src/domain"

const open = async (page: Page, query: string) => {
  await page.route("**/api/**", route => route.fulfill({ json: [] }))
  await page.goto("/tests/browser/busy.html?" + query)
}
/** Replaces the live list, moves the shared clock or cuts the connection, as the server would. */
const live = (page: Page, detail: { minutes?: number; online?: boolean }) => page.evaluate(detail => { dispatchEvent(new CustomEvent("busy", { detail })) }, detail)
const change = (page: Page, change: (orders: RestaurantOrder[]) => RestaurantOrder[]) =>
  page.evaluate(code => { dispatchEvent(new CustomEvent("busy", { detail: { change: (0, eval)("(" + code + ")") } })) }, change.toString())
const headings = (page: Page) => page.getByRole("article").getByRole("heading", { level: 2 }).allTextContents()
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)

test("a hundred orders stay readable, sized for touch and quick to update", async ({ page, hasTouch }, info) => {
  const act = (target: Locator) => hasTouch ? target.tap() : target.click()
  await open(page, "screen=board&count=100")
  const tickets = page.getByRole("article")
  await expect(tickets.first()).toBeVisible()
  const shown = await tickets.count()
  expect(shown).toBeGreaterThan(100)
  await expect(page.getByText("80 pedidos", { exact: true })).toBeVisible()
  const small = await page.getByRole("button").evaluateAll(all => all.map(b => b.getBoundingClientRect()).filter(r => r.width && (r.height < 47.9 || r.width < 47.9)).length)
  expect(small).toBe(0)
  expect(await fits(page)).toBe(true)
  // From new data to the next painted frame, five times over.
  const times = await page.evaluate(async () => {
    const painted = () => new Promise(done => requestAnimationFrame(() => setTimeout(done)))
    const measure = async (detail: object) => { const began = performance.now(); dispatchEvent(new CustomEvent("busy", { detail })); await painted(); return performance.now() - began }
    const result = { data: [] as number[], clock: [] as number[] }
    for (let i = 0; i < 5; i++) {
      result.data.push(await measure({ change: (list: object[]) => structuredClone(list) }))
      result.clock.push(await measure({ minutes: 0.5 }))
    }
    return result
  })
  const middle = (list: number[]) => Math.round(list.toSorted((a, b) => a - b)[2])
  console.log(`[${info.project.name}] ${shown} tickets · new data ${middle(times.data)} ms · clock ${middle(times.clock)} ms`)
  expect(middle(times.data)).toBeLessThan(1500)
  await act(page.getByRole("group", { name: "Filtrar por estação" }).getByRole("button", { name: /^Embalagem/ }))
  await expect(page.getByText(/aguardando outras estações/).first()).toBeVisible()
  expect(await tickets.count()).toBeLessThan(shown)
})

for (const screen of ["board", "kds"]) {
  test(`${screen} keeps a short ticket's action next to its items and identifies the order after scrolling`, async ({ page, hasTouch }) => {
    await page.setViewportSize({ width: 1024, height: 768 })
    await open(page, "screen=" + screen + "&count=7")
    const sent: string[] = []
    await page.route("**/api/orders/**", route => {
      sent.push(new URL(route.request().url()).pathname + " " + route.request().postDataJSON().status)
      return route.fulfill({ json: {} })
    })
    const rows = page.getByRole("article")
    await expect(rows.first()).toBeVisible()
    await change(page, list => [list[1], list[6]].map((o, i) => ({
      ...o, stationTasks: [{ station: "Grill", status: "preparing" }],
      lines: Array.from({ length: i ? 1 : 12 }, (_, n) => ({ ...o.lines[0], id: o.id + "-" + n, notes: "Item " + n })),
    })))
    const prefix = screen === "board" ? "Chapa " : ""
    const done = (number: string) => page.getByRole("button", { name: "Marcar como pronto " + prefix + "#" + number, exact: true })
    await expect(rows).toHaveCount(2)
    await expect(done("1206")).toBeInViewport({ ratio: 1 })
    const short = (await rows.last().boundingBox())!, long = (await rows.first().boundingBox())!
    expect(short.y).toBe(long.y)
    expect(short.height).toBeLessThan(long.height)
    await done("1201").scrollIntoViewIfNeeded()
    await expect(rows.first().getByRole("heading")).not.toBeInViewport()
    await (hasTouch ? done("1201").tap() : done("1201").click())
    await expect.poll(() => sent).toEqual(["/api/orders/busy-1/stations/Grill ready"])
  })
}

test("a ticket that moves under a finger ignores the tap, and a touched queue keeps its places", async ({ page, hasTouch }) => {
  await open(page, "screen=kds&stations=Grill")
  let sent: string[] = []
  await page.route("**/api/orders/**", route => { sent.push(route.request().url()); return route.fulfill({ json: {} }) })
  const before = await headings(page)
  expect(before.length).toBeGreaterThan(4)

  // The first one is finished elsewhere: the second takes its place, and a tap already coming down does nothing.
  await page.evaluate(() => {
    dispatchEvent(new CustomEvent("busy", { detail: { change: (list: RestaurantOrder[]) => list.slice(1) } }))
  })
  await expect.poll(() => headings(page)).toEqual(before.slice(1))
  const moved = page.getByRole("article").first()
  expect(await moved.getAttribute("data-moved")).toBe("")
  const box = (await moved.getByRole("button").last().boundingBox())!
  if (hasTouch) await page.touchscreen.tap(box.x + 20, box.y + 20)
  else await page.mouse.click(box.x + 20, box.y + 20)
  expect(sent).toEqual([])
  await expect(moved).not.toHaveAttribute("data-moved")

  // Somebody touches the list, then an order with an earlier deadline arrives: it waits at the end, then takes its place.
  const heading = moved.getByRole("heading")
  await page.waitForTimeout(2600)
  await (hasTouch ? heading.tap() : heading.click())
  await change(page, list => [{ ...list[0], id: "urgent", number: "9999", promisedAt: new Date(Date.parse(list[0].promisedAt) - 3_600_000).toISOString(), stationTasks: [{ station: "Grill", status: "pending" }] }, ...list])
  await expect.poll(async () => (await headings(page)).at(-1)).toBe("#9999")
  expect((await headings(page)).slice(0, -1)).toEqual(before.slice(1))
  await expect.poll(async () => (await headings(page))[0], { timeout: 6000 }).toBe("#9999")

  const start = page.getByRole("article").first().getByRole("button", { name: "Iniciar preparo" })
  await (hasTouch ? start.tap() : start.click())
  await expect.poll(() => sent.length).toBe(1)
  expect(sent[0]).toContain("urgent")
})

test("Pronto counts only food still here and follows departures without hiding settlement in Todos", async ({ page, hasTouch }) => {
  const act = (target: Locator) => hasTouch ? target.tap() : target.click()
  await open(page, "screen=orders&count=15")
  const rows = page.getByRole("article")
  await expect(rows.first()).toBeVisible()
  await change(page, list => [list[4], list[14], list[9], list[0]])
  const ready = page.getByRole("button", { name: /^Pronto/ })
  await expect(ready).toContainText("3")
  await act(ready)
  await expect(rows).toHaveCount(3)
  await change(page, list => list.map((o, i) => !o.delivery ? o : {
    ...o, delivery: { ...o.delivery, state: i === 0 ? "delivered" : "dispatched", courierId: 1 },
  }))
  await expect(ready).toContainText("1")
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toContainText("#1209")
  await act(page.getByRole("button", { name: /^Todos/ }))
  await expect(rows).toHaveCount(4)
  expect((await headings(page)).map(h => h.split(" ")[0])).toEqual(["#1209", "#1200", "#1204", "#1214"])
  await live(page, { minutes: 30 })
  for (const [row, label] of [[rows.nth(2), "Acerto pendente"], [rows.nth(3), "Em rota"]] as const) {
    await expect(row.getByText(label, { exact: true })).toBeVisible()
    await expect(row).not.toContainText("Pronto")
    await expect(row).not.toHaveAttribute("data-cold")
    await expect(row).not.toHaveAttribute("data-ready")
    await expect(row.getByRole("button", { name: "Ver em Entregas" })).toBeVisible()
  }
  await act(rows.nth(2).getByRole("button", { name: "Receber" }))
  await expect(page).toHaveTitle(/"receive","busy-4"/)
})

test("a second tap on Finalizar pedido cannot hand off the next order", async ({ page, hasTouch }) => {
  await open(page, "screen=orders&count=20")
  const rows = page.getByRole("article")
  await expect(rows.first()).toBeVisible()
  await change(page, list => [list[9], list[19]].map((o, i) => ({
    ...o, paid: true, orderType: "Pickup", delivery: undefined, readyAt: new Date(Date.now() - (8 - i) * 60_000).toISOString(),
  })))
  const finish = rows.first().getByRole("button", { name: "Finalizar pedido" })
  await expect(finish).toBeVisible()
  await expect(rows.first()).not.toHaveAttribute("data-moved")
  const box = (await finish.boundingBox())!
  const point = [box.x + box.width / 2, box.y + box.height / 2] as const
  const press = () => hasTouch ? page.touchscreen.tap(...point) : page.mouse.click(...point)
  const confirmation = page.getByRole("status").filter({ hasText: "finalizado" })
  await press()
  await expect(rows).toHaveCount(1)
  await press()
  await expect(page).toHaveTitle(/"finish","busy-9"/)
  await expect(confirmation).toHaveText("Pedido #1209 finalizado")
  await expect(rows.first().getByRole("heading")).toContainText("#1219")
  await expect(rows.first()).not.toHaveAttribute("data-moved")
  await press()
  await expect(rows).toHaveCount(0)
  await expect(confirmation).toHaveText("Pedido #1219 finalizado")
})

test("Pedidos never confirms a refused handoff", async ({ page, hasTouch }) => {
  await open(page, "screen=orders&count=10&refuse=1")
  const row = page.getByRole("article").filter({ hasText: "#1209" })
  await expect(row).toBeVisible()
  await change(page, list => list.map(o => ({ ...o, paid: true })))
  const finish = row.getByRole("button", { name: "Finalizar pedido" })
  await (hasTouch ? finish.tap() : finish.click())
  await expect(page).toHaveTitle(/"finish","busy-9"/)
  await expect(finish).toBeEnabled()
  await expect(page.getByText(/Pedido .* finalizado/)).toHaveCount(0)
})

test("warnings follow the clock and end with their cause", async ({ page }) => {
  await open(page, "screen=board&count=0")
  await change(page, () => [{ id: "a", number: "1248", source: "Counter", customer: "", orderType: "Pickup", status: "preparing", total: 1,
    createdAt: new Date().toISOString(), promisedAt: new Date(Date.now() + 5.5 * 60_000).toISOString(), lines: [
      { id: "1", name: "X-tudo", quantity: 1, stations: ["Grill", "Packing"], notes: "Sem sal" }, { id: "2", name: "Pizza", quantity: 1, stations: ["Pizza", "Packing"] }],
    stationTasks: [{ station: "Grill", status: "ready", readyAt: new Date(Date.now() - 8.5 * 60_000).toISOString() }, { station: "Pizza", status: "preparing" }, { station: "Packing", status: "pending" }] }])
  const pizza = page.getByRole("article").filter({ hasText: "Pizza #1248" }), packing = page.getByRole("article").filter({ hasText: "Embalagem #1248" })
  await expect(pizza).toContainText("Última estação · Libera o pedido")
  await expect(pizza).toContainText(/Prazo \d\d:\d\d/)
  await expect(packing).toContainText("Chapa pronta há 8 min")
  await expect(packing.getByRole("button", { name: "Aguarda Pizza" })).toBeDisabled()
  for (const [minutes, text, level] of [[1, "Prazo em 5 min", "warning"], [5, "Prazo agora", "due"], [1, "1 min de atraso", "late"], [9, "10 min de atraso", "critical"]] as const) {
    await live(page, { minutes })
    await expect(pizza).toContainText(text)
    await expect(pizza).toHaveAttribute("data-urgency", level)
  }
  await expect(page.getByText("Precisa de ajuda · Pizza")).toBeVisible()
  // Once Pizza is done, only Embalagem is left, and it is the one to act.
  await change(page, list => list.map(o => ({ ...o, stationTasks: o.stationTasks.map(t => t.station === "Pizza" ? { ...t, status: "ready", readyAt: new Date().toISOString() } : t) })))
  await expect(pizza).toHaveCount(0)
  await expect(packing).toContainText("Disponível para embalar")
  await expect(packing.getByRole("button", { name: "Iniciar preparo" })).toBeEnabled()
  await expect(packing).toContainText("Sem sal")
  await expect(page.getByText("Precisa de ajuda · Embalagem")).toBeVisible()
  await change(page, list => list.map(o => ({ ...o, status: "ready" })))
  await expect(page.getByText("Nenhuma tarefa pendente.")).toBeVisible()
  await expect(page.getByText(/atraso|atrasado|Precisa de ajuda/)).toHaveCount(0)
})

test("a lost connection pauses the kitchen screen and says how old it is", async ({ page }) => {
  await open(page, "screen=kds&stations=Grill,Packing")
  const first = page.getByRole("article").first().getByRole("button").last()
  await expect(first).toBeEnabled()
  await live(page, { online: false })
  await expect(page.getByText(/Fila pausada · Dados das \d\d:\d\d\. Reconectando…/)).toBeVisible()
  await expect(first).toBeDisabled()
  await live(page, { online: true })
  await expect(page.getByText(/Fila pausada/)).toHaveCount(0)
  await expect(first).toBeEnabled()
})

test("Operação agora answers what needs help and opens it", async ({ page, hasTouch }, info) => {
  const act = (target: Locator) => hasTouch ? target.tap() : target.click()
  await open(page, "screen=now")
  const stations = page.getByRole("list", { name: "Estações agora" }), urgent = page.getByRole("region", { name: "Precisam de atenção" })
  await expect(stations.getByText("Precisa de ajuda")).toHaveCount(1)
  await expect(urgent.getByRole("listitem")).toHaveCount(6)
  await expect(urgent.getByRole("listitem").first()).toContainText("14 min de atraso")
  for (const row of await page.getByRole("listitem").getByRole("button").all()) expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(48)
  expect(await fits(page)).toBe(true)
  await page.screenshot({ path: info.outputPath("now.png"), fullPage: true })
  await act(stations.getByRole("button", { name: /^Pizza/ }))
  await expect(page).toHaveTitle(/"kitchen".*"Pizza"/)
  await act(urgent.getByRole("button", { name: /Sem entregador/ }).first())
  await expect(page).toHaveTitle(/"delivery".*"#1204"/)
  await act(urgent.getByRole("button", { name: /^#1200 14 min de atraso/ }))
  await expect(page).toHaveTitle(/"orders".*"#1200"/)
  await live(page, { online: false })
  await expect(page.getByText(/Números das \d\d:\d\d, podem estar desatualizados/)).toBeVisible()
})

test("on paper only the orders are followed", async ({ page }) => {
  await open(page, "screen=now&paper=1")
  await expect(page.getByRole("region", { name: "Precisam de atenção" })).toContainText("14 min de atraso")
  await expect(page.getByText("2 sem entregador")).toBeVisible()
  await expect(page.getByRole("list", { name: "Estações agora" })).toHaveCount(0)
  await expect(page.getByText(/Chapa|em preparo|só uma estação/)).toHaveCount(0)
  await open(page, "screen=board&paper=1")
  await expect(page.getByRole("article").first()).toContainText("14 min de atraso")
  await expect(page.getByText(/Última estação|Precisa de ajuda|na fila|em preparo|Disponível para embalar|Aguarda/i)).toHaveCount(0)
  await expect(page.getByRole("button", { name: /Iniciar preparo|Marcar como pronto/ })).toHaveCount(0)
  // A kitchen screen left on keeps the server's rule: Embalagem cannot start before the others.
  await open(page, "screen=kds&stations=Packing&paper=1")
  await expect(page.getByRole("button", { name: /^Aguarda Chapa/ }).first()).toBeDisabled()
  await expect(page.locator("[data-blocked]")).toHaveCount(0)
})
