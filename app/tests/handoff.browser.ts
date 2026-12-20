// Pedidos: late orders first, Receber e finalizar for ready counter orders. Mouse at desktop size, touch at phone size.
import { browserTest } from "./browser.ts"
import { audit, sale } from "./operations.ts"
import { changeOrder, saveOrder } from "../server/orders.ts"
import { db } from "../server/db.ts"
import assert from "node:assert/strict"

async function ready() {
  const order = await saveOrder(await sale(), audit, false)
  for (const { station } of order.stationTasks)
    for (const status of ["preparing", "ready"] as const) assert.ok("order" in await changeOrder(order.id, { station, status }, audit))
  return order
}

await browserTest(async ({ screen, button, fit }) => {
  const late = await saveOrder(await sale(), audit, false)
  await db.order.update({ where: { id: late.id }, data: { promisedAt: new Date(Date.now() - 12 * 60_000) } })
  const later = await saveOrder(await sale(), audit, false)
  await db.order.update({ where: { id: later.id }, data: { promisedAt: new Date(Date.now() + 90 * 60_000) } })
  const desk = await ready()
  const phone = await ready()

  const flow = async (page: import("playwright").Page, order: { id: string; number: string }, touch: boolean) => {
    const row = page.locator("article").filter({ hasText: "#" + order.number + " " })
    const handoff = row.getByRole("button", { name: "Receber e finalizar" })
    await (touch ? handoff.tap() : handoff.click())
    await page.getByRole("heading", { name: new RegExp("Receber #" + order.number) }).waitFor()
    await (touch ? button(page, "Pix").tap() : button(page, "Pix").click())
    const pay = page.getByRole("button", { name: /^Registrar Pix e finalizar · R\$/ })
    await (touch ? pay.tap() : pay.click())
    await page.getByText("Pagamento registrado e pedido finalizado · #" + order.number).waitFor()
    await page.getByRole("heading", { name: "Pedidos", exact: true }).waitFor()
    await row.waitFor({ state: "detached" })
    assert.equal((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status, "completed")
  }

  const page = await screen(1280, 800, undefined, "desktop")
  const numbers = await page.locator("section[aria-label='Pedidos da fila'] article h2").allInnerTexts()
  const at = (n: string) => numbers.findIndex(text => text.startsWith("#" + n + " "))
  assert.ok(at(late.number) === 0, "late order first: " + numbers.join(", "))
  assert.ok(at(desk.number) < at(later.number) && at(phone.number) < at(later.number), "ready before later: " + numbers.join(", "))
  const lateRow = page.locator("article[data-late]")
  assert.equal(await lateRow.count(), 1)
  assert.match(await lateRow.innerText(), /min de atraso/)
  await fit(page, "handoff-desktop")
  await flow(page, desk, false)

  const mobile = await screen(375, 740, undefined, "mobile")
  await fit(mobile, "handoff-phone")
  const box = await mobile.locator("article").filter({ hasText: "#" + phone.number + " " })
    .getByRole("button", { name: "Receber e finalizar" }).boundingBox()
  assert.ok(box && box.height >= 48, "tap target " + box?.height)
  await flow(mobile, phone, true)
  console.log("Chrome: urgency order, late marker and Receber e finalizar passed with mouse and touch")
})
