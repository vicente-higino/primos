import { randomUUID } from "node:crypto"
import { expect, test } from "@playwright/test"
import type { RestaurantOrder } from "../../src/domain"
import type { PrintPanel, QueueEntry } from "../../src/printing"
import type { MenuItem } from "../../src/catalog"
import type { Drawer, Method } from "../../src/cash"
import { session, signIn } from "./session"

// One shift across two independent devices. The API drives the rush while both browsers watch the live queue.
test("24 orders from opening float through courier settlement and counted close", async ({ browser, page, baseURL }) => {
  test.setTimeout(150_000)
  const phone = await browser.newPage({ baseURL, hasTouch: true, isMobile: true, viewport: { width: 375, height: 720 } })
  const headers = await signIn(page)
  const other = await signIn(phone)
  await phone.getByRole("button", { name: "Cozinha", exact: true }).tap()
  const request = (path: string, data?: unknown, device = headers) =>
    page.request.fetch("/api/" + path, { headers: device, data, method: !data ? "GET" : path.startsWith("orders/") ? "PATCH" : "POST" })
  async function api(path: string, data?: unknown, device = headers) {
    const result = await request(path, data, device)
    expect(result.ok(), path + " " + await result.text()).toBeTruthy()
    return result.json()
  }
  const queue = (): Promise<{ cash: Drawer; couriers: { id: number; name: string }[]; orders: RestaurantOrder[] }> => api("queue")
  expect((await queue()).cash.expected).toBe(100)
  await api("delivery", { action: "add", name: "Ana Simulada" })
  const courierId = (await queue()).couriers.find(c => c.name === "Ana Simulada")!.id
  await api("delivery", { action: "pay", courierId, amount: "6.50" })
  const drafts = Array.from({ length: 24 }, (_, i) => ({
    ...session.draft, id: randomUUID(), customer: "Teste " + i, notes: "Turno simulado " + i,
    lines: session.draft.lines.map(line => ({ ...line, id: randomUUID(), quantity: 1 + i % 3 })),
    total: session.draft.total * (1 + i % 3),
    ...(i < 18 ? {} : { source: "Phone", orderType: "Delivery", delivery: { phone: "(21) 97777-0002",
      address: "Rua Fictícia, 20", reference: "", fee: "5.00", minutes: 30, collection: i % 2 ? "cash" : "pix", tendered: "" } }),
  }))
  const initialPrinters: PrintPanel = await api("printers")
  expect(initialPrinters.printers).toHaveLength(1)
  const { id: shared, version, ...defaults } = initialPrinters.printers[0]
  expect(defaults.target).toBe("virtual")
  const { id: grill } = await api("printers", { action: "save", id: null, version,
    settings: { ...defaults, name: "Chapa", stations: ["Grill"], triggers: ["kitchen", "addition", "correction", "cancel"] } })
  const { items }: { items: MenuItem[] } = await api("menu")
  const sides = ["Fryer", "Drinks"].map(station => items.find(item => item.station === station && !item.groups.length)!)
  for (const [i, draft] of drafts.entries()) {
    if (i >= 12 && i < 18) draft.orderType = "Dine in"
    if (i < 2) continue // keep the addition and cancellation easy to reconcile
    for (const side of sides.slice(0, i % 3)) {
      draft.lines.push({ id: randomUUID(), quantity: 1, name: side.name, productId: side.id, stations: [side.station] })
      draft.total += side.base
    }
  }
  const orders: RestaurantOrder[] = []
  await phone.context().setOffline(true)
  await expect(phone.getByText("Sem servidor", { exact: true })).toBeVisible({ timeout: 15000 })
  for (let start = 0; start < drafts.length; start += 4) {
    orders.push(...await Promise.all(drafts.slice(start, start + 4).map(d => api("orders", d))))
    if (!start) {
      await expect(page.getByRole("heading", { name: new RegExp("^#" + orders[0].number + " ") })).toBeVisible()
      await phone.context().setOffline(false)
      await expect(phone.getByText("Conectado", { exact: true })).toBeVisible({ timeout: 20000 })
      await expect(phone.getByText("Turno simulado 0").first()).toBeVisible()
    }
  }
  expect(new Set(orders.map(o => o.number)).size).toBe(24)
  await expect(phone.getByText("Turno simulado 23").first()).toBeVisible()
  const totals = { cash: 0, pix: 0, credit: 0 }
  const deliveries = []
  for (const [i, order] of orders.entries()) {
    const { id: orderId, total } = order
    expect(total).toBe(drafts[i].total + (i >= 18 ? 5 : 0))
    const stationPath = (station: string) => "orders/" + orderId + "/stations/" + station
    async function prep(revision: number) {
      const advance = async (station: string) => {
        for (const status of ["preparing", "ready"]) await api(stationPath(station), { status, revision }, other)
      }
      const stations = order.stationTasks.map(task => task.station).filter(station => station !== "Packing")
      if (i === 2) {
        expect(stations.sort()).toEqual(["Drinks", "Fryer", "Grill"])
        const ticket = (name: string) => phone.getByRole("article").filter({
          has: phone.getByRole("heading", { name: name + " #" + order.number, exact: true }),
        })
        const fryer = ticket("Fritura")
        await fryer.getByRole("button", { name: "Imprimir comanda" }).tap()
        const preview = phone.frameLocator("iframe").locator("main")
        await expect(preview).toContainText(sides[0].name)
        await expect(preview).not.toContainText(sides[1].name)
        await phone.getByRole("dialog").getByRole("button", { name: "Fechar" }).tap()
        await fryer.getByRole("button", { name: "Iniciar preparo" }).tap()
        await fryer.getByRole("button", { name: "Marcar como pronto" }).tap()
        await expect(fryer).toHaveCount(0)
        await advance("Grill")
        await expect(ticket("Embalagem").getByRole("button", { name: /Aguarda Bebidas/ })).toBeDisabled()
        await advance("Drinks")
        await expect(ticket("Embalagem").getByRole("button", { name: "Iniciar preparo" })).toBeEnabled()
      } else await Promise.all(stations.map(advance))
      if (order.stationTasks.some(task => task.station === "Packing")) await advance("Packing")
    }
    const pay = { action: "pay", shiftId: 1, orderId, method: (["pix", "cash", "credit"] as const)[i % 3],
      ...(i % 3 === 1 && { tendered: "500" }) }
    if (i === 0) {
      expect((await request(stationPath("Packing"), { status: "preparing", revision: 0 })).status()).toBeGreaterThanOrEqual(400)
      const race = await Promise.all([request("cash", pay), request("cash", pay, other)])
      expect(race.filter(r => r.ok())).toHaveLength(1)
      expect(race.every(r => r.status() < 500)).toBe(true)
    } else if (i < 18) await api("cash", pay)
    const correction = async () => {
      const row = (await queue()).orders.find(o => o.id === orderId)!
      return { orderId, status: row.status, revision: 0, paymentId: row.receipt!.id,
        deliveryVersion: null, reason: "Teste de turno", confirmed: true, shiftId: 1 }
    }
    if (i === 1) {
      await api("corrections", { ...await correction(), action: "cancel" })
      continue
    }
    await prep(0)
    if (i >= 18) {
      const delivery = order.delivery!
      const method = delivery.collection as Method
      totals[method] += Math.round(total * 100)
      for (const [step, action] of ["assign", "depart", "deliver"].entries())
        await api("delivery", { orderId, version: delivery.version + step, action, courierId,
          ...(action === "deliver" && method === "cash" && { tendered: "500" }) })
      deliveries.push({ orderId, revision: 0 })
      continue
    }
    totals[pay.method] += Math.round(total * 100)
    if (i === 0) {
      await api("corrections", { ...await correction(), action: "edit", order: { ...drafts[i], total: total * 2,
        lines: drafts[i].lines.map(line => ({ ...line, quantity: 2 })) } })
      await prep(1)
      expect((await request("orders/" + orderId + "/status", { status: "completed", revision: 1 })).ok()).toBe(false)
      await api("cash", { ...pay, revision: 1, expectedDueCents: Math.round(total * 100), method: "credit" })
      totals.credit += Math.round(total * 100)
    }
    await api("orders/" + orderId + "/status", { status: "completed", revision: i === 0 ? 1 : 0 })
    if (i === 2) {
      await api("corrections", { ...await correction(), action: "refund", amount: "1.50" })
      totals.credit -= 150
    }
  }
  await api("cash", { action: "settle", courierId, shiftId: 1, orders: deliveries })
  const snapshot = await queue()
  const finished = snapshot.orders.filter(row => orders.some(o => o.id === row.id))
  expect(finished.filter(o => o.status === "completed")).toHaveLength(23)
  expect(finished.filter(o => o.canceled)).toHaveLength(1)
  expect(snapshot.cash.totals).toEqual({ pix: totals.pix / 100, cash: totals.cash / 100, credit: totals.credit / 100, debit: 0 })
  const counted = (100 + totals.cash / 100).toFixed(2)
  const close = { action: "close", shiftId: 1, counted, paymentCount: 25, correctionCount: 2 }
  expect((await request("cash", { ...close, paymentCount: 24 })).ok()).toBe(false)
  await api("cash", close)
  expect((await queue()).cash).toMatchObject({ counted: Number(counted), difference: 0, closedBy: session.login })
  const { report } = await api("manager")
  const financial = await api("manager/finance?from=" + report.day + "&to=" + report.day)
  const { cash, pix, credit } = totals
  expect(financial.days).toHaveLength(1)
  expect(financial.days[0]).toMatchObject({ receipts: 25, methods: { cash, pix, credit }, credit: 0, repaid: 0, couriers: 3900, unrated: 0,
    refunds: Math.round(orders[1].total * 100) + 150 })
  expect(financial.days[0].gross - financial.days[0].refunds).toBe(cash + pix + credit)
  expect(report.total).toBe((cash + pix + credit) / 100)
  await expect.poll(async () => (await api("printers")).pending, { timeout: 30000 }).toBe(0)
  const jobs: QueueEntry[] = []
  let batch: PrintPanel = await api("printers")
  for (;;) {
    jobs.push(...batch.jobs)
    if (!batch.more) break
    batch = await api("printers?before=" + jobs.at(-1)!.id)
  }
  expect(jobs.every(job => ["captured", "obsolete"].includes(job.status))).toBe(true)
  const count = (label: string) => jobs.filter(job => job.label.startsWith(label))
  expect(count("Comanda")).toHaveLength(orders.reduce((sum, row) => sum + row.stationTasks.length, 0))
  expect(count("Acréscimo")).toHaveLength(1)
  expect(count("Cancelamento")).toHaveLength(1)
  expect(count("Comprovante")).toHaveLength(25)
  expect(count("Conferência")).toHaveLength(24)
  expect(count("Saída")).toHaveLength(6)
  expect(count("Fechamento")).toHaveLength(1)
  expect(count("Devolução")).toHaveLength(2)
  for (const job of jobs) {
    expect(job.printerId).toBe(job.label.includes("Chapa") ? grill : shared)
    if (job.status !== "captured") continue
    const slip = await api("printers/jobs/" + job.id)
    expect(slip.captured).toBe(true)
    expect(slip.text).toContain("SEM VALOR FISCAL")
    if (job.label.startsWith("Saída")) expect(slip.text).toContain("Rua Fictícia")
    else expect(slip.text).not.toContain("Rua Fictícia")
    if (job.label.includes("Chapa")) expect(slip.text).not.toContain("R$")
    if (job.label.startsWith("Fechamento")) expect(slip.text).toMatch(/Diferença +R\$\s0,00/)
  }
  console.log("Virtual jobs", jobs.length, "Captured", jobs.filter(j => j.status === "captured").length)
  console.log("Simulated shift", snapshot.cash.totals, "Counted", counted)
  await phone.close()
})
