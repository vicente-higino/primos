import { randomUUID } from "node:crypto"
import { expect, test, type Locator, type Page } from "@playwright/test"
import type { PaymentSettings } from "../../src/payments"
import { openSection, openView } from "../management"
import { livePorts } from "./ports"
import { uncovered } from "./reach"
import { menuVersion, session, signIn } from "./session"

const button = (scope: Page | Locator, name: string | RegExp) => scope.getByRole("button", { name, exact: typeof name === "string" })
const small = async (dialog: Locator) => {
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  expect(await dialog.getByRole("button").evaluateAll(all => all.filter(b => b.getBoundingClientRect().height > 0 && b.getBoundingClientRect().height < 46).map(b => b.textContent))).toEqual([])
}

test("a manager connects a machine and the Caixa charges on it", async ({ page, hasTouch }, info) => {
  test.setTimeout(90_000); page.setDefaultTimeout(10_000)
  // The answer comes from the provider, asked every few seconds.
  const soon = { timeout: 12_000 }
  const headers = await signIn(page), tap = (target: Locator) => hasTouch ? target.tap() : target.click()
  const api = async (path: string, data?: unknown) => {
    const reply = await page.request.fetch("/api/" + path, { headers, data, method: data ? "POST" : "GET" })
    expect(reply.ok(), path + " " + await reply.text()).toBe(true)
    return reply.json()
  }
  /** The customer or the operator, on the machine. Waits for the charge to get there. */
  const press = (key: string) => expect.poll(async () => (await page.request.get(`http://127.0.0.1:${livePorts.bank}/fake/machine/${key}`)).text()).not.toBe("")
  const switchMode = async (mode: "STANDALONE" | "PDV" | "UNDEFINED") => {
    const result = await page.request.patch(`http://127.0.0.1:${livePorts.bank}/terminals/v1/setup`, {
      headers: { authorization: "Bearer APP_USR-ficticio-0000000000000000" },
      data: { terminals: [{ id: "NEWLAND_N950__TESTE0001", operating_mode: mode }] },
    })
    expect(result.ok()).toBe(true)
  }
  const version = await menuVersion(page, headers), place = async (): Promise<{ id: string; number: string; total: number }> => api("orders", { ...session.draft, id: randomUUID(), customer: "Maquininha", menuVersion: version, lines: session.draft.lines.map(l => ({ ...l, id: randomUUID() })) })
  const name = "Balcão " + info.project.name, dialog = page.getByRole("dialog")
  await api("settings", { values: { MERCADO_PAGO_TOKEN: "APP_USR-ficticio-0000000000000000" } })
  await api("payments", { action: "saveTerminal", fields: { name, provider: "Mercado Pago", identifier: "", notes: "", accountId: null, methodIds: ["credit"] } })
  const saved = async () => (await api("payments") as PaymentSettings).terminals.find(t => t.name === name)!
  try {
    await openView(page, "Gestão", tap); await openSection(page, "Formas de pagamento", tap)
    await tap(button(page.getByRole("group", { name: "Configurações de pagamento" }), "Maquininhas"))
    // Long serial numbers must stay inside their own machine's button, even with five choices.
    await page.route("**/api/payments/machines", async route => {
      const response = await route.fetch(), { machines } = await response.json()
      for (const serial of ["8701000000000001", "SMARTPOS1234567890", "8701000000000003"]) {
        const model = serial.startsWith("SMART") ? "PAX A910" : "GERTEC MP35P"
        machines.push({ id: model + "__" + serial, model, serial, mode: "alone", terminalId: null })
      }
      await route.fulfill({ response, json: { machines } })
    }, { times: 1 })
    await tap(button(page, "Cobrança automática em " + name))
    const choices = dialog.getByRole("group", { name: "Qual é esta maquininha?" }).getByRole("button")
    await expect(choices).toHaveCount(5)
    await tap(button(dialog, /SMARTPOS1234567890/))
    expect(await choices.evaluateAll(all => all.every(b => b.scrollWidth <= b.clientWidth))).toBe(true)
    await tap(button(dialog, /TESTE0001/))
    await tap(button(dialog, "Ligar cobrança automática")); await small(dialog); await page.screenshot({ path: info.outputPath("connect.png") })
    await tap(button(dialog, "Confirmar e ligar")); await expect(dialog.getByText("Desligue e ligue a maquininha agora.")).toBeVisible(); await tap(button(dialog, "Entendi"))
    await expect(page.getByText(/Cobrança automática ligada/)).toBeVisible()

    const [paid, refused, doubtful, byHand] = [await place(), await place(), await place(), await place()]
    await page.goto("/"); await openView(page, "Caixa", tap)
    const row = (number: string) => page.getByRole("group", { name: "Pedidos a receber" }).getByRole("button", { name: new RegExp("^#" + number + "\\b") })
    const waiting = dialog.getByRole("region", { name: "Cobrança na maquininha" }), send = button(dialog, new RegExp("^Cobrar em " + name))
    await tap(row(paid.number)); await tap(button(dialog, "Crédito")); await expect(send).toBeEnabled()
    const mode = dialog.getByRole("status").filter({ hasText: name })
    await switchMode("STANDALONE")
    await expect(mode).toContainText("Modo manual", soon); await expect(send).toBeDisabled()
    await small(dialog); await page.screenshot({ path: info.outputPath("manual.png") })
    await switchMode("UNDEFINED")
    await expect(mode).toContainText("Modo não confirmado", soon); await expect(send).toBeDisabled()
    await switchMode("PDV")
    await expect(mode).toContainText("Modo PDV", soon); await expect(send).toBeEnabled()
    await uncovered(send); await small(dialog); await page.screenshot({ path: info.outputPath("charge.png") })
    await tap(send); await expect(waiting.getByText("Aguardando o cliente em " + name)).toBeVisible(); await page.screenshot({ path: info.outputPath("waiting.png") })
    // A reload in the middle finds it again.
    await page.reload(); await tap(button(page.getByRole("region", { name: "Cobranças na maquininha" }), new RegExp("#" + paid.number))); await expect(waiting).toBeVisible(); await small(dialog)
    await press("processed"); await expect(page.getByRole("status").filter({ hasText: "Pagamento registrado · #" + paid.number })).toBeVisible(soon); await expect(dialog).toHaveCount(0)

    await tap(row(refused.number)); await tap(button(dialog, "Crédito")); await tap(send); await expect(waiting).toBeVisible(); await press("failed")
    await expect(dialog.getByRole("alert").filter({ hasText: "Pagamento recusado" })).toBeVisible(soon); await uncovered(send)
    await tap(send); await expect(waiting.getByText(/^Aguardando/)).toBeVisible(); await tap(button(waiting, "Cancelar cobrança")); await expect(dialog.getByRole("alert").filter({ hasText: "Cobrança cancelada" })).toBeVisible(soon)
    await tap(button(dialog, "Fechar"))

    await tap(row(doubtful.number)); await tap(button(dialog, "Crédito")); await tap(send); await expect(waiting).toBeVisible(); await press("action_required")
    await expect(waiting.getByText("Olhe a maquininha " + name)).toBeVisible(soon); await small(dialog); await page.screenshot({ path: info.outputPath("check.png") })
    await tap(button(waiting, "Aprovado na maquininha")); await expect(page.getByRole("status").filter({ hasText: "Pagamento registrado · #" + doubtful.number })).toBeVisible()

    await switchMode("STANDALONE")
    await tap(row(byHand.number)); await tap(button(dialog, "Crédito")); await expect(mode).toContainText("Modo manual", soon)
    await tap(button(dialog, "Já cobrei: só registrar"))
    // A return to PDV must not change an explicit manual receipt into a second charge.
    await switchMode("PDV"); await expect(mode).toContainText("Modo PDV", soon)
    await tap(button(dialog, /^Registrar Crédito/))
    await expect(page.getByRole("status").filter({ hasText: "#" + byHand.number })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  } finally {
    const row = await saved()
    if (row.machineId) await api("payments/machines", { terminalId: row.id, version: row.version, machineId: null })
    const now = await saved(); await api("payments", { action: "terminalState", id: now.id, version: now.version, state: "archived" })
    await api("settings", { values: { MERCADO_PAGO_TOKEN: null } })
  }
})
