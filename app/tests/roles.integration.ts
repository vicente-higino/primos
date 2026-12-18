import assert from "node:assert/strict"
import { createHash, randomUUID } from "node:crypto"
import test from "node:test"
import { db } from "../server/db.ts"
import { createApp } from "../server/http/app.ts"
import { manage, roleByName } from "../server/manager.ts"
import { permissionList } from "../src/permissions.ts"
import { isolated, manager, setup } from "./operations.ts"

// Milestone 39: manager-defined roles. Run against a fresh, migrated verify_ database with PRIMOS_TEST=1.
test("custom roles grant exactly their permissions, apply immediately and keep a team manager", { skip: !isolated }, async () => {
  const pairingCode = randomUUID()
  const app = createApp({ demo: true, tls: true, pairingCodeHash: createHash("sha256").update(pairingCode).digest(), checkDatabase: async () => {} })
  type Headers = Record<string, string>
  const post = (path: string, headers: Headers, body: unknown) =>
    app.request("/api/" + path, { method: "POST", headers, body: JSON.stringify(body) })
  const get = (path: string, headers: Headers) => app.request("/api/" + path, { headers })
  async function pair(terminal?: string) {
    const res = await post("pair", {}, { pairingCode, terminal })
    assert.equal(res.status, 201)
    return { authorization: "Bearer " + (await res.json()).token }
  }
  async function login(device: Headers, login: string, secret: string) {
    const response = await post("session", device, { login, secret })
    assert.equal(response.status, 200, "login " + login)
    return { ...device, "x-staff-session": (await response.json()).token }
  }
  async function roles(headers: Headers) {
    const data = await (await get("manager", headers)).json()
    return data.roles as { id: number; name: string; version: number; permissions: string[]; system: boolean; accounts: number }[]
  }
  async function rejected(response: Response, status: number, message?: RegExp) {
    assert.equal(response.status, status)
    if (message) assert.match((await response.json()).error, message)
  }

  try {
    const secret = await setup()
    const gerente = await login(await pair(), manager.login, secret)

    // Migration seeds the four former roles; Gerente is locked with the whole catalog.
    const seeded = await roles(gerente)
    assert.deepEqual(seeded.map(r => r.name).sort(), ["Atendente", "Caixa", "Cozinha", "Gerente"])
    const system = seeded.find(r => r.system)!
    assert.equal(system.name, "Gerente")
    assert.deepEqual(system.permissions, permissionList)

    // Create a night cashier role without cash corrections. Unknown or duplicate definitions are refused.
    const night = ["orders.view", "orders.create", "orders.editOpen", "delivery.dispatch", "cash.operate", "reports.view"]
    assert.equal((await post("manager", gerente, { action: "createRole", name: "Caixa noturno", permissions: night })).status, 200)
    await rejected(await post("manager", gerente, { action: "createRole", name: "Hacker", permissions: ["root.everything"] }), 400)
    await rejected(await post("manager", gerente, { action: "createRole", name: "CAIXA NOTURNO", permissions: [] }), 409, /Já existe/)
    const role = (await roles(gerente)).find(r => r.name === "Caixa noturno")!
    assert.deepEqual(role.permissions, night)

    const account = await post("manager", gerente, { action: "add", login: "noite", roleId: role.id })
    assert.equal(account.status, 200)
    const noiteSecret = (await account.json()).secret as string
    const noite = await login(await pair(), "noite", noiteSecret)

    // The session carries exactly the role's permissions and the server enforces them.
    const queue = await (await get("queue", noite)).json()
    assert.deepEqual(queue.staff.permissions, night)
    assert.equal(queue.staff.role.name, "Caixa noturno")
    await rejected(await post("cash", noite, { action: "move", kind: "deposit", amount: "1", reason: "teste", shiftId: 1, correctionCount: 0 }), 403)
    await rejected(await get("inventory", noite), 403)
    const report = await (await get("manager", noite)).json()
    assert.ok(report.report, "reports.view opens Hoje")
    assert.equal(report.accounts, null)
    assert.equal(report.roles, null)
    await rejected(await post("manager", noite, { action: "createRole", name: "Escalada", permissions: permissionList }), 409, /permissão/)

    // A permission change applies to the next request of an existing session, without signing out.
    await post("manager", gerente, { action: "updateRole", id: role.id, version: role.version, name: role.name, permissions: [...night, "stock.manage"] })
    assert.equal((await get("inventory", noite)).status, 200)
    await rejected(await post("manager", gerente, { action: "updateRole", id: role.id, version: role.version, name: role.name, permissions: night }), 409, /Outra tela/)
    await rejected(await post("manager", gerente, { action: "updateRole", id: system.id, version: system.version, name: "Gerente", permissions: [] }), 409, /fixa/)

    // Nobody edits the role they use, even with staff.manage.
    await post("manager", gerente, { action: "createRole", name: "Supervisão", permissions: ["orders.view", "staff.manage", "audit.view"] })
    const supervision = (await roles(gerente)).find(r => r.name === "Supervisão")!
    const chefeAccount = await (await post("manager", gerente, { action: "add", login: "chefe", roleId: supervision.id })).json()
    const chefe = await login(await pair(), "chefe", chefeAccount.secret)
    await rejected(await post("manager", chefe, { action: "updateRole", id: supervision.id, version: supervision.version, name: "Supervisão", permissions: permissionList }), 409, /Outra pessoa/)
    const current = (await roles(chefe)).find(r => r.name === "Caixa noturno")!
    assert.equal((await post("manager", chefe, { action: "updateRole", id: current.id, version: current.version, name: "Caixa da noite", permissions: night })).status, 200)

    // Dedicated terminals admit only matching permissions.
    const register = await pair("Cashier")
    await login(register, "noite", noiteSecret)
    const cozinha = await (await post("manager", gerente, { action: "add", login: "cozinheiro", roleId: await roleByName("Cozinha") })).json()
    await rejected(await post("session", register, { login: "cozinheiro", secret: cozinha.secret }), 403)
    const kitchen = await login(await pair(), "cozinheiro", cozinha.secret)
    const kitchenQueue = await (await get("queue", kitchen)).json()
    assert.ok(kitchenQueue.orders.length > 0)
    assert.ok(kitchenQueue.orders.every((o: { customer: string; total: number; delivery?: unknown }) => o.customer === "" && o.total === 0 && !o.delivery),
      "roles without orders.view get the customer-free kitchen view")

    // Archive keeps current holders working but blocks new assignments. Only unused roles can be deleted.
    const renamed = (await roles(gerente)).find(r => r.name === "Caixa da noite")!
    assert.equal((await post("manager", gerente, { action: "archiveRole", id: renamed.id, version: renamed.version, archived: true })).status, 200)
    assert.equal((await get("queue", noite)).status, 200)
    await rejected(await post("manager", gerente, { action: "add", login: "outro", roleId: renamed.id }), 409, /indisponível/)
    const archived = (await roles(gerente)).find(r => r.id === renamed.id)!
    await rejected(await post("manager", gerente, { action: "deleteRole", id: archived.id, version: archived.version }), 409, /Mova as contas/)
    await post("manager", gerente, { action: "createRole", name: "Temporária", permissions: [] })
    const temporary = (await roles(gerente)).find(r => r.name === "Temporária")!
    assert.equal((await post("manager", gerente, { action: "deleteRole", id: temporary.id, version: temporary.version })).status, 200)

    // At least one enabled account must keep staff.manage, including through role edits and the CLI.
    const gerenteRole = await roleByName("Gerente")
    const atendente = await roleByName("Atendente")
    await manage({ action: "role", login: manager.login, roleId: atendente }, "terminal")
    const latest = (await db.role.findUniqueOrThrow({ where: { id: supervision.id } }))
    await assert.rejects(manage({ action: "updateRole", id: supervision.id, version: latest.version, name: "Supervisão",
      permissions: ["orders.view", "audit.view"] }, "terminal"), /pelo menos uma conta/)
    await assert.rejects(manage({ action: "disable", login: "chefe" }, "terminal"), /pelo menos uma conta/)
    await manage({ action: "role", login: manager.login, roleId: gerenteRole }, "terminal")

    // Two concurrent removals of the last two holders: the serialized transaction lets only one through.
    const results = await Promise.allSettled([
      manage({ action: "disable", login: manager.login }, "terminal"),
      manage({ action: "disable", login: "chefe" }, "terminal"),
    ])
    assert.equal(results.filter(r => r.status === "fulfilled").length, 1)
    assert.equal(await db.staff.count({ where: { enabled: true, role: { OR: [{ system: true }, { permissions: { has: "staff.manage" } }] } } }), 1)

    // Every change is audited with added and removed permissions.
    const events = await db.managementEvent.findMany({ orderBy: { id: "asc" } })
    const actions = events.map(e => e.action)
    for (const action of ["Função criada", "Função alterada", "Função arquivada", "Função excluída", "Função da conta alterada"])
      assert.ok(actions.includes(action), action)
    assert.ok(events.some(e => e.action === "Função alterada" && /Adicionadas: Gerenciar o estoque/.test(e.detail)))
    assert.ok(events.some(e => e.action === "Função alterada" && /Caixa noturno → Caixa da noite/.test(e.detail) && e.actor === "chefe"))
  } finally {
    await db.$disconnect()
  }
})
