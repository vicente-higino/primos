import { randomUUID } from "node:crypto"
import { expect, test, type Locator, type Page } from "@playwright/test"
import { menuVersion, session, signIn } from "./session"

// Taps from the Caixa's list to the recorded payment. Typing is not counted. A limit that grows means a slower checkout.
const button = (scope: Page | Locator, name: string | RegExp) => scope.getByRole("button", { name, exact: typeof name === "string" })

test("everyday payments stay a few taps away", async ({ page, hasTouch }, info) => {
  test.setTimeout(90_000)
  const headers = await signIn(page)
  const api = async (path: string, data?: unknown) => {
    const reply = await page.request.fetch("/api/" + path, { headers, data, method: data ? "POST" : "GET" })
    expect(reply.ok(), path + " " + await reply.text()).toBe(true)
    return reply.json()
  }
  const version = await menuVersion(page, headers)
  const place = async (more = {}): Promise<{ id: string; number: string; total: number }> => api("orders", { ...session.draft, id: randomUUID(), customer: "Toques", menuVersion: version,
    lines: session.draft.lines.map(line => ({ ...line, id: randomUUID() })), ...more })
  let taps = 0
  const tap = async (target: Locator) => { taps++; await (hasTouch ? target.tap() : target.click()) }
  const measure = async (name: string, limit: number, work: () => Promise<void>) => {
    taps = 0
    await work()
    console.log(`TAPS ${info.project.name} | ${name} | ${taps}`)
    expect(taps, name).toBeLessThanOrEqual(limit)
  }
  const caixa = async () => { await page.goto("/"); await button(page, "Caixa").first().click(); await expect(page.getByRole("heading", { name: "Receber pedido" })).toBeVisible() }
  const dialog = page.getByRole("dialog")
  const row = (number: string) => page.getByRole("group", { name: "Pedidos a receber" }).getByRole("button", { name: new RegExp("^#" + number + "\\b") })
  const recorded = (text: string | RegExp) => expect(page.getByRole("status").filter({ hasText: text }).first()).toBeVisible()

  const orders = []
  for (let i = 0; i < 6; i++) orders.push(await place())
  await caixa()
  const [exact, change, pix, credit, debit, split] = orders
  await measure("Dinheiro exato", 3, async () => { await tap(row(exact.number)); await tap(button(dialog, "Valor exato")); await tap(button(dialog, /^Registrar Dinheiro/)); await recorded("Pagamento registrado") })
  await measure("Dinheiro com troco", 3, async () => { await tap(row(change.number)); await tap(button(dialog, /^R\$ \d+$/).last()); await tap(button(dialog, /^Registrar Dinheiro/)); await recorded("Troco") })
  await measure("Pix", 3, async () => { await tap(row(pix.number)); await tap(button(dialog, "Pix")); await tap(button(dialog, /^Registrar Pix/)); await recorded("#" + pix.number) })
  for (const [name, order] of [["Crédito", credit], ["Débito", debit]] as const) await measure(name, 3, async () => {
    await tap(row(order.number))
    await expect(button(dialog, "Pix")).toBeVisible()
    // Until a manager separates them, both are Cartão.
    const method = await button(dialog, name).count() ? name : "Cartão"
    await tap(button(dialog, method))
    await tap(button(dialog, new RegExp("^Registrar " + method)))
    await recorded("#" + order.number)
  })
  await tap(row(split.number))
  await expect(button(dialog, "Pix")).toBeVisible()
  if (await button(dialog, "Dividir pagamento").count()) {
    await button(dialog, "Fechar").click()
    await measure("Dividido em dois", 7, async () => {
      await tap(row(split.number)); await tap(button(dialog, "Dividir pagamento")); await tap(button(dialog, "Metade")); await tap(button(dialog, "Pix")); await tap(button(dialog, /^Registrar Pix/))
      await expect(dialog.getByText("Saldo a receber")).toBeVisible()
      await tap(button(dialog, "Valor exato")); await tap(button(dialog, /^Registrar Dinheiro/)); await recorded("Pagamento registrado")
    })
  } else { console.log(`TAPS ${info.project.name} | Dividido em dois | indisponível`); await button(dialog, "Fechar").click() }
  await measure("Corrigir forma", 4, async () => {
    await tap(page.getByRole("button", { name: new RegExp(`^#${pix.number} · Pix`) }).last())
    await tap(button(dialog, "Corrigir forma de pagamento"))
    await tap(dialog.getByRole("button", { name: /^(Cartão|Crédito)$/ }).first())
    await dialog.getByLabel("Motivo").fill("Era cartão")
    await tap(button(dialog, "Confirmar correção"))
    await recorded("Pagamento corrigido")
  })

  // A delivery agreed for the door, then the courier's settlement.
  const name = "Moto " + info.project.name
  await api("delivery", { action: "add", name })
  const courierId = (await api("queue")).couriers.find((c: { name: string }) => c.name === name).id
  const job = await place({ orderType: "Delivery", source: "Phone", total: session.draft.total, delivery: { phone: "(21) 97777-0009", address: "Rua Fictícia, 9", reference: "", fee: "5.00", minutes: 30, collection: "pix", tendered: "" } })
  for (const { station } of (await api("orders")).find((o: { id: string }) => o.id === job.id).stationTasks) for (const status of ["preparing", "ready"])
    expect((await page.request.patch(`/api/orders/${job.id}/stations/${station}`, { headers, data: { status, revision: 0 } })).ok()).toBe(true)
  for (const [version, action] of ["assign", "depart", "deliver"].entries()) await api("delivery", { action, orderId: job.id, version, courierId })
  await caixa()
  await measure("Acerto do motoboy", 2, async () => { await tap(page.getByRole("group", { name: "Acertos pendentes" }).getByRole("button", { name: new RegExp(name) })); await tap(button(dialog, /^Confirmar acerto/)); await recorded("#" + job.number) })
  await measure("Fechar caixa (sem confirmar)", 2, async () => {
    await tap(button(page, "Fechar caixa"))
    await page.getByLabel("Dinheiro contado (R$)").fill("100")
    await tap(button(page, "Conferir valor"))
    // One more tap closes for good. Other tests need the shift.
    await expect(button(page, "Confirmar fechamento")).toBeVisible()
  })
  await button(page, "Cancelar").click()
})
