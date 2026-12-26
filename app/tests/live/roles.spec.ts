import { randomUUID } from "node:crypto"
import { expect, test, type Browser, type BrowserContext, type Locator, type Page, type TestInfo } from "@playwright/test"
import { Client } from "pg"
import { problems, uncovered, walk } from "./reach"
import { menuVersion, session, signIn } from "./session"
import { openSection, openView } from "../management"

type Headers = Record<string, string>
const password = "senha fictícia da noite"
const button = (scope: Page | Locator, name: string | RegExp) => scope.getByRole("button", { name, exact: true })
// Phone, tablet and cashier screens in both orientations, then what a phone and a cashier screen keep above their keyboards.
const sizes = { "phone-portrait": [375, 812], "phone-landscape": [812, 375], "tablet-portrait": [768, 1024], "tablet-landscape": [1024, 768],
  "cashier-landscape": [1366, 768], "cashier-portrait": [768, 1366], "phone-keyboard": [375, 360], "cashier-keyboard": [1366, 400] } as const

/** Runs a check at every size and puts the project's own size back. */
async function everySize(page: Page, info: TestInfo, name: string, check: () => Promise<void>) {
  const original = page.viewportSize()!
  for (const [size, [width, height]] of Object.entries(sizes)) {
    await page.setViewportSize({ width, height })
    await test.step(name + " at " + size, async () => {
      await check()
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "no sideways scroll").toBe(true)
      const dialog = page.getByRole("dialog")
      if (await dialog.count()) expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth), "dialog fits its width").toBe(true)
      await page.screenshot({ path: info.outputPath(name + "-" + size + ".png") })
    })
  }
  await page.setViewportSize(original)
}
async function touchSized(scope: Locator) {
  for (const control of await scope.getByRole("button").all()) {
    const { width, height } = (await control.boundingBox())!
    expect(Math.min(width, height), (await control.textContent()) ?? "").toBeGreaterThanOrEqual(48)
  }
}
async function reachable(target: Locator) {
  await target.scrollIntoViewIfNeeded()
  await uncovered(target)
}

test.describe("roles, approvals and sessions", () => {
  let contexts: BrowserContext[] = []
  test.afterEach(async () => { for (const context of contexts) await context.close(); contexts = [] })

  /** Another screen: its own browser profile, so its own registration. */
  async function screen(browser: Browser, info: TestInfo) {
    const { baseURL, viewport, isMobile, hasTouch } = info.project.use
    const context = await browser.newContext({ baseURL, viewport, isMobile, hasTouch })
    contexts.push(context)
    return context.newPage()
  }
  async function enter(page: Page, login: string, secret = password) {
    await page.getByLabel("Usuário").fill(login)
    await page.getByLabel("Senha", { exact: true }).fill(secret)
    await button(page, "Entrar").click()
  }
  /** Credentials this browser holds, to call the API as its employee would. */
  const held = (page: Page) => page.evaluate(() => ({ authorization: "Bearer " + localStorage.getItem("primos-device-token-v1"),
    "x-staff-session": localStorage.getItem("primos-staff")! }))
  const signedOut = (page: Page, timeout = 5000) => expect(page.getByRole("heading", { name: "Entrar no turno" })).toBeVisible({ timeout })
  async function manage(page: Page, headers: Headers, data: object) {
    const response = await page.request.post("/api/manager", { headers, data })
    expect(response.ok(), await response.text()).toBe(true)
  }
  async function management(page: Page, headers: Headers) {
    return (await page.request.get("/api/manager", { headers })).json() as Promise<{ roles: { id: number; name: string; version: number; permissions: string[]; archived: boolean; accounts: number }[]
      devices: { id: string; logins: { id: number; login: string }[] }[] }>
  }
  async function addRole(page: Page, headers: Headers, name: string, permissions: string[]) {
    await manage(page, headers, { action: "createRole", name, permissions })
    return (await management(page, headers)).roles.find(role => role.name === name)!
  }
  async function newOrder(page: Page, headers: Headers, customer: string): Promise<{ id: string; number: string }> {
    const response = await page.request.post("/api/orders", { headers, data: { ...session.draft, id: randomUUID(), lines: session.draft.lines.map(line => ({ ...line, id: randomUUID() })), customer, menuVersion: await menuVersion(page, headers) } })
    expect(response.status(), await response.text()).toBe(201)
    return response.json()
  }
  async function section(page: Page, name: string) {
    await openView(page, "Gestão")
    await openSection(page, name)
  }

  test("Caixa noturno: created, assigned, limited on another screen, changed live and archived", async ({ page, browser, hasTouch }, info) => {
    test.setTimeout(90_000)
    const name = "Caixa noturno " + info.project.name, login = "noite." + info.project.name
    const tap = (target: Locator) => hasTouch ? target.tap() : target.click()
    const headers = await signIn(page)
    await section(page, "Funções")
    await tap(button(page, "Nova função"))
    const editor = page.getByRole("dialog", { name: "Nova função" })
    await editor.getByLabel("Nome da função").fill(name)
    const save = button(editor, "Salvar função")
    for (const label of ["Registrar pedidos", "Editar pedidos novos", "Operar o próprio caixa", "Corrigir o caixa"])
      await tap(editor.getByRole("checkbox", { name: new RegExp("^" + label) }))
    // The search ignores accents, reads descriptions and section names, and keeps what is already marked.
    const search = editor.getByLabel("Buscar permissão"), permissions = editor.locator("fieldset").getByRole("checkbox")
    const all = await permissions.count()
    await search.fill("sangrias")
    await expect(permissions).toHaveCount(1)
    await expect(editor.getByRole("checkbox", { name: /^Corrigir o caixa/ })).toBeChecked()
    await expect(editor.getByRole("checkbox", { name: /^Corrigir o caixa/ })).toHaveAccessibleDescription("Estornar recebimentos e registrar sangrias e suprimentos.")
    await search.fill("gestao impressoras")
    await expect(editor.getByRole("checkbox", { name: /^Gerenciar impressoras/ })).toBeVisible()
    await expect(editor.getByRole("group")).toHaveCount(1)
    await page.screenshot({ path: info.outputPath("role-search.png") })
    await search.fill("nada disso")
    await expect(editor.getByText("Nenhuma permissão encontrada.")).toBeVisible()
    await expect(editor.getByRole("group")).toHaveCount(0)
    await search.press("Escape")
    await expect(editor, "Escape clears the search before it closes the editor").toBeVisible()
    await expect(permissions).toHaveCount(all)
    await search.fill("pedidos")
    await tap(button(editor, "Limpar"))
    await expect(permissions).toHaveCount(all)
    // A whole group at once, or only what the search found. Everything goes back to how it was.
    const group = editor.getByRole("group", { name: "Financeiro", exact: true }), boxes = group.getByRole("checkbox")
    await tap(group.getByRole("button", { name: "Marcar tudo em Financeiro" }))
    await expect(group.getByRole("checkbox", { checked: false })).toHaveCount(0)
    await expect(editor.getByRole("checkbox", { name: /^Confirmo que esta função pode/ })).not.toBeChecked()
    await expect(save).toBeDisabled()
    await expect(save).toBeInViewport({ ratio: 1 })
    await expect(editor.getByText(/^Confirmo que esta função pode/), "the confirmation starts at its first words").toBeInViewport()
    expect(await editor.getByText(/^Confirmo que esta função pode/).evaluate(element => element.closest("label")!.parentElement!.scrollTop)).toBe(0)
    await page.screenshot({ path: info.outputPath("role-select-all.png") })
    await search.fill("conciliar")
    await tap(group.getByRole("button", { name: "Desmarcar encontradas em Financeiro" }))
    await search.fill("")
    await expect(group.getByRole("checkbox", { checked: false })).toHaveCount(1)
    await tap(group.getByRole("button", { name: "Marcar tudo em Financeiro" }))
    await tap(group.getByRole("button", { name: "Desmarcar tudo em Financeiro" }))
    await expect(group.getByRole("checkbox", { checked: true })).toHaveCount(0)
    expect(await boxes.count()).toBeGreaterThan(1)
    // The sensitive permission asks for a confirmation. Taking it back lifts that.
    await expect(save).toBeDisabled()
    const confirm = editor.getByRole("checkbox", { name: /^Confirmo que esta função pode/ })
    await expect(confirm).toBeVisible()
    await everySize(page, info, "role-editor", async () => {
      await reachable(button(editor, "Fechar"))
      await reachable(editor.getByRole("checkbox", { name: /^Ver o registro de alterações/ }).locator(".."))
      await reachable(editor.getByLabel("Nome da função"))
      await reachable(confirm.locator(".."))
      // Enough of the list shows to choose from: about two rows on a phone lying down.
      expect(await editor.evaluate(element => {
        const rows = [...element.querySelectorAll("fieldset label")]
        rows[4].scrollIntoView({ block: "center" })
        return rows.filter(row => { const { left, top, bottom, height } = row.getBoundingClientRect()
          return [top + 4, bottom - 4].every(y => row.contains(document.elementFromPoint(left + 20, y))) && height >= 48 }).length
      })).toBeGreaterThanOrEqual(2)
      await expect(save).toBeInViewport({ ratio: 1 })
    })
    await tap(editor.getByRole("checkbox", { name: /^Corrigir o caixa/ }))
    await expect(confirm).toHaveCount(0)
    await touchSized(editor)
    await tap(save)
    await expect(editor).toHaveCount(0)
    const row = page.locator("div").filter({ has: page.getByText(name, { exact: false }) }).filter({ has: button(page, "Arquivar") }).last()
    await expect(row).toContainText("0 contas")

    await openSection(page, "Equipe", tap)
    await tap(button(page, "Adicionar funcionário"))
    const add = page.getByRole("dialog", { name: "Adicionar funcionário" })
    await add.getByLabel("Usuário").fill(login)
    await add.getByLabel("Função").selectOption({ label: name })
    await add.getByLabel("Nova senha").fill(password)
    await everySize(page, info, "add-employee", async () => { await reachable(add.getByLabel("Nova senha")); await reachable(button(add, "Confirmar")) })
    await touchSized(add)
    await tap(button(add, "Confirmar"))
    await expect(add).toHaveCount(0)
    await expect(page.getByText(new RegExp("^" + name + " · Ativa"))).toBeVisible()

    // Another screen, registered by this sign-in.
    const night = await screen(browser, info)
    await night.goto("/")
    await everySize(night, info, "sign-in", async () => { await reachable(night.getByLabel("Usuário")); await reachable(button(night, "Entrar")) })
    await enter(night, login)
    const chooser = night.getByRole("navigation", { name: "Telas disponíveis" })
    await expect(chooser).toBeVisible()
    for (const hidden of ["Gestão", "Cardápio", "Estoque", "Cozinha", "Configurar tela dedicada"]) await expect(button(night, hidden)).toHaveCount(0)
    await tap(button(chooser, "Caixa"))
    await expect(night.getByRole("heading", { level: 1, name: "Caixa" })).toBeVisible()
    const drawerMove = button(night, "Sangria ou suprimento")
    await expect(drawerMove).toHaveCount(0)
    await tap(night.getByRole("button", { name: new RegExp("^" + login) }))
    await expect(button(night, "Senha")).toBeVisible()
    await expect(button(night, "PIN")).toHaveCount(0)
    await night.keyboard.press("Escape")

    // The hidden actions are refused when asked for directly.
    const own = await held(night)
    const status = async (method: "get" | "post", path: string, data?: object) => (await night.request[method]("/api/" + path, { headers: own, data })).status()
    const move = { action: "move", kind: "deposit", amount: "1", reason: "Teste fictício", shiftId: 1, correctionCount: 0 }
    expect(await status("post", "cash", move)).toBe(403)
    expect(await status("post", "cash", { action: "reverse", paymentId: 1, completed: false, reason: "x", shiftId: 1, correctionCount: 0 })).toBe(403)
    expect(await status("get", "manager")).toBe(403)
    expect(await status("get", "inventory")).toBe(403)
    expect(await status("post", "manager", { action: "createRole", name: "Escalada " + info.project.name, permissions: ["staff.manage"] })).toBe(403)
    expect(await status("post", "pin", { secret: password, pin: "2580" })).toBe(403)

    // Permission changes arrive while the screen stays open, both ways, without signing in again.
    const change = async (permission: string, on: boolean) => {
      const role = (await management(page, headers)).roles.find(role => role.name === name)!
      await manage(page, headers, { action: "updateRole", id: role.id, version: role.version, name,
        permissions: on ? [...role.permissions, permission] : role.permissions.filter(p => p !== permission) })
    }
    await change("cash.allShifts", true)
    await expect(button(night, "Fechar caixa")).toBeVisible()
    await expect(drawerMove, "receiving in another drawer does not allow correcting it").toHaveCount(0)
    await change("cash.correct", true)
    await expect(drawerMove).toBeVisible()
    await tap(drawerMove)
    await expect(night.getByLabel("Retirada de dinheiro (R$)")).toBeVisible()
    await change("cash.correct", false)
    await expect(night.getByLabel("Retirada de dinheiro (R$)")).toHaveCount(0)
    await expect(drawerMove).toHaveCount(0)
    await change("cash.allShifts", false)
    await change("cash.correct", true)
    await expect(button(night, "Fechar caixa")).toHaveCount(0)
    await expect(drawerMove, "someone else's drawer cannot be corrected").toHaveCount(0)
    await change("cash.correct", false)
    await change("devices.manage", true)
    await change("audit.view", true)
    await section(night, "Dispositivos")
    await expect(night.getByRole("heading", { name: "Dispositivos registrados" })).toBeVisible()
    // Losing the open section moves to one that is still allowed. Losing them all leaves Gestão.
    await change("devices.manage", false)
    await expect(night.getByRole("heading", { name: "Últimas alterações de acesso" })).toBeVisible()
    await expect(night.getByRole("heading", { level: 1 })).toHaveText("Registro")
    await expect(night.getByRole("heading", { name: "Dispositivos registrados" })).toHaveCount(0)
    await change("audit.view", false)
    await expect(button(night, "Gestão")).toHaveCount(0)
    await expect(night.getByRole("heading", { level: 1, name: "Pedidos" })).toBeVisible()

    // Archived: the employee keeps working, nobody else can receive the role.
    await openSection(page, "Funções", tap)
    await expect(row).toContainText("1 conta")
    await expect(button(row, "Excluir")).toHaveCount(0)
    await everySize(page, info, "roles", async () => { await reachable(button(row, "Editar")); await reachable(button(row, "Arquivar")) })
    await touchSized(row)
    await tap(button(row, "Arquivar"))
    await expect(row.or(page.locator("div").filter({ has: button(page, "Reativar") })).filter({ hasText: name + " · Arquivada" }).last()).toBeVisible()
    await night.reload()
    await expect(night.getByRole("heading", { level: 1, name: "Pedidos" })).toBeVisible()
    await openSection(page, "Equipe", tap)
    await tap(button(page, "Adicionar funcionário"))
    await expect(add.getByLabel("Função").getByRole("option", { name })).toHaveCount(0)
    await tap(button(add, "Cancelar"))
    const role = (await management(page, headers)).roles.find(role => role.name === name)!
    expect((await page.request.post("/api/manager", { headers, data: { action: "add", login: "outro." + info.project.name, roleId: role.id, password } })).status()).toBe(409)
    expect((await page.request.post("/api/manager", { headers, data: { action: "deleteRole", id: role.id, version: role.version } })).status()).toBe(409)
  })

  test("Approval PIN: set, wrong attempts, lock, recovery and one approved cancellation", async ({ page, browser, hasTouch }, info) => {
    test.setTimeout(90_000)
    const tag = info.project.name, approver = "chefe." + tag, clerk = "balcao." + tag
    const tap = (target: Locator) => hasTouch ? target.tap() : target.click()
    const headers = await signIn(page)
    const lead = await addRole(page, headers, "Chefia " + tag, ["orders.view", "orders.cancel"])
    const counter = await addRole(page, headers, "Balcão " + tag, ["orders.view", "orders.create", "orders.editOpen"])
    await manage(page, headers, { action: "add", login: approver, roleId: lead.id, password })
    await manage(page, headers, { action: "add", login: clerk, roleId: counter.id, password })
    const order = await newOrder(page, headers, "Cliente Fictício " + tag)
    await section(page, "Equipe")
    const account = page.locator("div").filter({ has: page.getByText(approver, { exact: true }) }).filter({ has: button(page, "Alterar função") }).last()
    await expect(account).not.toContainText("PIN")

    const chief = await screen(browser, info)
    await chief.goto("/")
    await enter(chief, approver)
    await expect(chief.getByRole("heading", { level: 1, name: /Pedidos|Escolha uma tela/ })).toBeVisible()
    if (await button(chief, "Pedidos").count()) await button(chief, "Pedidos").first().click()
    const pinDialog = chief.getByRole("dialog")
    async function openPin() {
      await tap(chief.getByRole("button", { name: new RegExp("^" + approver) }))
      await tap(button(chief, "PIN"))
      await expect(pinDialog.getByRole("heading", { name: "PIN de aprovação" })).toBeVisible()
    }
    const fillPin = async (secret: string, pin: string, repeat = pin) => {
      await pinDialog.getByLabel("Sua senha").fill(secret)
      await pinDialog.getByLabel("Novo PIN").fill(pin)
      await pinDialog.getByLabel("Repita o PIN").fill(repeat)
    }
    const savePin = button(pinDialog, "Salvar PIN")
    await openPin()
    await expect(pinDialog.getByLabel("Novo PIN")).toHaveAttribute("inputmode", "numeric")
    await fillPin(password, "48a26", "4827")
    await expect(pinDialog.getByLabel("Novo PIN")).toHaveValue("4826")
    await expect(pinDialog.getByText("Os PINs não conferem.")).toBeVisible()
    await expect(savePin).toBeDisabled()
    await fillPin(password, "1234")
    await tap(savePin)
    await expect(pinDialog.getByRole("alert")).toContainText("sequência")
    await fillPin("senha errada", "4826")
    await everySize(chief, info, "pin", async () => { await reachable(pinDialog.getByLabel("Sua senha")); await reachable(savePin) })
    await touchSized(pinDialog)
    await savePin.press("Enter")
    await expect(pinDialog.getByRole("alert")).toHaveText("Senha incorreta.")
    // Only the password is asked again, and typing goes straight to it.
    await expect(pinDialog.getByLabel("Sua senha")).toBeFocused()
    await chief.keyboard.type(password)
    await chief.keyboard.press("Enter")
    await expect(pinDialog.getByRole("heading", { name: "PIN salvo" })).toBeVisible()
    await expect(button(pinDialog, "Concluir")).toBeFocused()
    await chief.keyboard.press("Enter")
    await expect(pinDialog).toHaveCount(0)
    // Equipe follows without being reloaded.
    await expect(account).toContainText("Com PIN de aprovação")

    const till = await screen(browser, info)
    await till.goto("/")
    await enter(till, clerk)
    await tap(button(till, "Pedidos"))
    await till.getByRole("button", { name: "Detalhes do pedido " + order.number }).click()
    await tap(button(till.getByRole("dialog"), "Cancelar pedido"))
    const review = till.getByRole("dialog")
    const approve = button(review, "Confirmar com aprovação")
    await tap(button(review, "Cliente desistiu"))
    await expect(approve).toBeDisabled()
    async function attempt(login: string, pin: string) {
      await tap(button(review, login))
      await review.getByLabel("PIN", { exact: true }).fill(pin)
      await tap(approve)
    }
    // Who asks is never offered, nor who has no PIN.
    await expect(button(review, clerk)).toHaveCount(0)
    await tap(button(review, approver))
    await expect(button(review, approver)).toHaveAttribute("aria-pressed", "true")
    await review.getByLabel("PIN", { exact: true }).fill("0000")
    await everySize(till, info, "approval", async () => {
      await reachable(review.getByLabel("Motivo", { exact: true }))
      await reachable(review.getByLabel("PIN", { exact: true }))
      await reachable(approve)
    })
    await touchSized(review)
    for (let i = 0; i < 5; i++) {
      const answer = till.waitForResponse("**/api/corrections")
      await attempt(approver, "0000")
      expect((await answer).status()).toBe(403)
      await expect(review.getByRole("alert")).toHaveText("Aprovação recusada. Confira o usuário e o PIN.")
      await expect(review.getByLabel("PIN", { exact: true })).toHaveValue("")
      await expect(review.getByLabel("PIN", { exact: true })).toBeFocused()
    }
    await attempt(approver, "4826")
    await expect(review.getByRole("alert")).toContainText("PIN bloqueado por tentativas")
    await expect(review.getByLabel("Motivo", { exact: true })).toHaveValue("Cliente desistiu")

    // Recovery: the manager sees the lock and clears it, and the approver sets a new PIN.
    await expect(account).toContainText("PIN bloqueado")
    await tap(button(account, "Limpar PIN"))
    const clear = page.getByRole("dialog")
    await everySize(page, info, "clear-pin", async () => reachable(button(clear, "Confirmar")))
    await tap(button(clear, "Confirmar"))
    await expect(clear).toHaveCount(0)
    await expect(account).not.toContainText("PIN bloqueado")
    await expect(button(account, "Limpar PIN")).toHaveCount(0)
    await chief.reload()
    await openPin()
    await fillPin(password, "9157")
    await tap(savePin)
    await expect(pinDialog.getByRole("heading", { name: "PIN salvo" })).toBeVisible()
    await attempt(approver, "4826")
    await expect(review.getByRole("alert")).toHaveText("Aprovação recusada. Confira o usuário e o PIN.")
    await attempt(approver, "9157")
    await expect(till.getByText("Alteração registrada · #" + order.number)).toBeVisible()
    const saved = (await (await page.request.get("/api/orders", { headers })).json()).find((o: { id: string }) => o.id === order.id)
    expect(saved.corrections.at(-1)).toMatchObject({ action: "cancel", actor: clerk, approvedBy: approver })
  })

  test("Ended sessions and revoked screens return to the sign-in", async ({ page, browser, hasTouch }, info) => {
    test.setTimeout(90_000)
    const tag = info.project.name, login = "turno." + tag
    const tap = (target: Locator) => hasTouch ? target.tap() : target.click()
    const headers = await signIn(page)
    const role = await addRole(page, headers, "Turno " + tag, ["orders.view", "orders.create"])
    await manage(page, headers, { action: "add", login, roleId: role.id, password })
    const shift = await screen(browser, info)
    const pedidos = shift.getByRole("heading", { level: 1, name: "Pedidos" })
    const start = async () => { await enter(shift, login); await tap(button(shift, "Pedidos")); await expect(pedidos).toBeVisible() }
    await shift.goto("/")
    await start()

    const db = new Client({ connectionString: process.env.DATABASE_URL })
    await db.connect()
    try {
      const expire = () => db.query(`UPDATE "StaffSession" SET "expiresAt" = now() - interval '1 second' WHERE login = $1`, [login])
      // With nobody touching it, the screen locks at the server's next heartbeat.
      const old = await held(shift)
      await expire()
      await signedOut(shift, 25_000)
      expect((await shift.request.get("/api/queue", { headers: old })).status()).toBe(428)
      expect((await shift.request.post("/api/session/renew", { headers: old })).status()).toBe(428)
      await start()
      expect((await held(shift)).authorization, "the screen keeps its registration").toBe(old.authorization)

      // The first touch after expiry must lock too, not renew.
      await shift.reload()
      await expect(pedidos).toBeVisible()
      await expire()
      await tap(pedidos)
      await signedOut(shift)
      await start()
    } finally { await db.end() }

    await section(page, "Dispositivos")
    await page.getByLabel("Buscar tela ou usuário").fill(login)
    const end = button(page, "Encerrar sessão").first()
    await everySize(page, info, "devices", async () => { await reachable(end); await reachable(button(page, "Revogar tela")) })
    await tap(end)
    await tap(button(page.getByRole("dialog"), "Confirmar"))
    await signedOut(shift)
    await start()

    const before = await held(shift)
    await tap(button(page, "Revogar tela"))
    const revoke = page.getByRole("dialog")
    await everySize(page, info, "revoke", async () => reachable(button(revoke, "Confirmar")))
    await tap(button(revoke, "Confirmar"))
    await signedOut(shift)
    expect((await shift.request.get("/api/queue", { headers: before })).status()).toBe(401)
    expect(await shift.evaluate(() => localStorage.getItem("primos-device-token-v1"))).toBeNull()
    // Signing in again registers it as a new screen.
    await start()
    expect((await held(shift)).authorization).not.toBe(before.authorization)

    // A new role ends the sessions of the account that receives it.
    await manage(page, headers, { action: "role", login, roleId: (await management(page, headers)).roles.find(r => r.name === "Cozinha")!.id })
    await signedOut(shift)
    await enter(shift, login)
    await expect(shift.getByRole("heading", { level: 1, name: "Cozinha" })).toBeVisible()
    await expect(button(shift, "Pedidos")).toHaveCount(0)
    await manage(page, headers, { action: "disable", login })
    await signedOut(shift)
    await enter(shift, login)
    await expect(shift.getByText("Usuário ou senha inválidos.")).toBeVisible()
  })

  test("Funções, Equipe, Dispositivos and the PIN work with the keyboard alone", async ({ page }, info) => {
    test.skip(info.project.name === "phone", "keyboards belong to the cashier screen")
    test.setTimeout(90_000)
    await signIn(page)
    const press = async (target: Locator) => { await target.focus(); await page.keyboard.press("Enter") }
    const dialog = page.getByRole("dialog")
    await openView(page, "Gestão", press)
    const go = (name: string) => openSection(page, name, press)
    for (const [name, opener] of [["Funções", "Nova função"], ["Equipe", "Adicionar funcionário"], ["Dispositivos", "Renomear"]]) {
      await go(name)
      const open = button(page, opener).first()
      await expect(open).toBeVisible()
      expect(problems(await walk(page, 40)), name).toEqual([])
      await press(open)
      await expect(dialog).toBeVisible()
      expect(problems(await walk(page, 60)), name + " dialog").toEqual([])
      await page.keyboard.press("Escape")
      await expect(dialog).toHaveCount(0)
      await expect(open, "the keyboard returns to where it was").toBeFocused()
    }
    // The same with about half the height, as on a small cashier screen.
    const size = page.viewportSize()!
    await page.setViewportSize({ width: 1366, height: 400 })
    await go("Funções")
    await press(button(page, "Nova função"))
    expect(problems(await walk(page, 60)), "short role editor").toEqual([])
    await page.keyboard.press("Escape")
    await go("Equipe")
    await press(button(page, "Adicionar funcionário"))
    expect(problems(await walk(page, 20)), "short employee dialog").toEqual([])
    await page.keyboard.press("Escape")
    await page.setViewportSize(size)
    // Space toggles a permission; a stray Enter must not save the role.
    await go("Funções")
    await press(button(page, "Nova função"))
    await dialog.getByLabel("Nome da função").fill("Não salvar")
    await page.keyboard.press("Enter")
    const permission = dialog.getByRole("checkbox", { name: /^Registrar pedidos/ })
    await permission.focus()
    await page.keyboard.press("Space")
    await expect(permission).toBeChecked()
    await expect(dialog).toBeVisible()
    await page.keyboard.press("Escape")
    await press(page.getByRole("button", { name: /^gerente/ }))
    await press(button(page, "PIN"))
    await expect(dialog.getByRole("heading", { name: "PIN de aprovação" })).toBeVisible()
    expect(problems(await walk(page, 12))).toEqual([])
    await page.keyboard.press("Escape")
    await expect(button(page, "PIN")).toBeFocused()
  })
})
