import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { db } from "../server/db.ts"
import { createApp } from "../server/http/app.ts"
import { isolated, manager, sale, setup } from "./operations.ts"
import { roleByName } from "../server/manager.ts"

test("Hono auth boundaries, session expiry, streaming limit and redacted errors", { skip: !isolated }, async () => {
  const pairingCode = randomUUID()
  const app = createApp({
    demo: true, tls: true, pairingCode,
    checkDatabase: async () => { throw new Error("private database information") },
  })
  type Headers = Record<string, string>
  function post(path: string, headers: Headers, body: unknown) {
    return app.request("/api/" + path, { method: "POST", headers, body: JSON.stringify(body) })
  }
  async function pair() {
    const res = await post("pair", {}, { pairingCode })
    assert.equal(res.status, 201)
    return { authorization: "Bearer " + (await res.json()).token }
  }
  async function login(device: Headers, login: string, secret: string) {
    const response = await post("session", device, { login, secret })
    assert.equal(response.status, 200)
    return { ...device, "x-staff-session": (await response.json()).token }
  }

  try {
    const secret = await setup()
    const failure = await app.request("/api/health")
    assert.equal(failure.status, 503)
    assert.deepEqual(await failure.json(), { error: "Serviço temporariamente indisponível" })
    assert.equal(failure.headers.get("strict-transport-security"), "max-age=31536000")
    const device = await pair()
    const staff = await login(device, manager.login, secret)
    const finance = (query: string) => app.request("/api/manager/finance?" + query, { headers: staff })
    assert.equal((await finance("from=2025-02-01&to=2025-02-28")).status, 200)
    for (const query of ["", "from=2025-02-29&to=2025-03-02", "from=2025-02-01&to=2025-01-31",
      "from=2024-01-01&to=2025-01-01", "from=2099-01-01&to=2099-01-02"])
      assert.equal((await finance(query)).status, 400)
    const other = await pair()
    const stolen = { ...staff, ...other }
    assert.equal((await app.request("/api/queue", { headers: stolen })).status, 428)
    assert.equal((await app.request("/api/events", { method: "HEAD", headers: staff })).status, 404)
    assert.equal((await post("menu", { ...staff, "x-forwarded-for": "127.0.0.1" }, {})).status, 403)
    const account = await post("manager", staff, { action: "add", login: "cook", roleId: await roleByName("Cozinha") })
    assert.equal(account.status, 200)
    const cook = await login(other, "cook", (await account.json()).secret)
    for (const path of ["manager", "manager/finance", "printers", "printers/jobs/1", "printers/alerts", "printers/windows", "inventory", "menu", "cash/history"]) {
      assert.equal((await app.request("/api/" + path, { headers: cook })).status, 403, path)
    }
    const testPrint = { action: "test", requestId: randomUUID(), id: 1, version: 0 }
    assert.equal((await post("printers", cook, testPrint)).status, 403)
    const { id, version, ...settings } = await db.printer.findUniqueOrThrow({ where: { id: 1 } })
    const save = { action: "save", id, version, settings }
    assert.equal((await post("printers/check", cook, { ip: "192.168.1.50" })).status, 403)
    assert.equal((await post("printers", staff, { ...save, settings: { ...settings, target: "tcp:192.168.1.50" } })).status, 403)
    for (const invalid of [{ target: "tcp:8.8.8.8" }, { target: "windows:Microsoft Print to PDF" }, { target: "tcp:127.0.0.1" }, { copies: 0 }, { width: 100 }, { stations: ["Other"] }])
      assert.equal((await post("printers", staff, { ...save, settings: { ...settings, ...invalid } })).status, 400)
    assert.equal((await post("printers", staff, testPrint)).status, 200)
    assert.equal((await post("printers", staff, testPrint)).status, 409)
    assert.equal(await db.printJob.count(), 1)
    assert.equal((await post("printers", staff, save)).status, 200)
    assert.equal((await post("printers", staff, save)).status, 409)
    const printer = await db.printer.create({ data: { name: "Desvio", triggers: [], stations: [] } })
    const failed = await db.printJob.update({ where: { id: 1 }, data: { status: "failed", attempts: 3 } })
    const retry = { action: "retry", id: failed.id, reason: "Papel trocado", requestId: randomUUID(), updatedAt: failed.updatedAt.toISOString() }
    assert.equal((await post("printers", staff, retry)).status, 200)
    assert.equal((await post("printers", staff, retry)).status, 409)
    const pending = await db.printJob.findUniqueOrThrow({ where: { id: failed.id } })
    const redirect = { ...retry, action: "redirect", requestId: randomUUID(), printerId: printer.id, updatedAt: pending.updatedAt.toISOString() }
    assert.equal((await post("printers", staff, redirect)).status, 200)
    assert.equal((await post("printers", staff, redirect)).status, 409)
    assert.equal(await db.printJob.count({ where: { status: "pending", printerId: printer.id } }), 1)
    assert.equal(await db.managementEvent.count({ where: { action: "Impressão redirecionada", actor: manager.login } }), 1)
    assert.equal((await app.request("/api/printers/jobs/x", { headers: staff })).status, 400)
    assert.equal((await app.request("/api/printers?filter=bad", { headers: staff })).status, 400)
    assert.equal((await post("orders", cook, await sale())).status, 403)
    assert.equal((await post("cash", staff, { action: "move", kind: "deposit", amount: "1.005", reason: "teste", shiftId: 1 })).status, 409)
    const invalid = await app.request("/api/orders", { method: "POST", headers: staff, body: "private token" })
    assert.equal(invalid.status, 400)
    assert.deepEqual(await invalid.json(), { error: "Dados inválidos." })
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(999999))
        controller.enqueue(new Uint8Array(2))
        controller.close()
      },
    })
    const request = new Request("http://localhost/api/orders", { method: "POST", headers: staff, body, duplex: "half" })
    const large = await app.request(request)
    assert.equal(large.status, 400)
    assert.deepEqual(await large.json(), { error: "Request body is too large" })
    const blocked = await pair()
    for (let i = 0; i < 6; i++)
      assert.equal((await post("session", blocked, { login: manager.login, secret: "wrong" })).status, i === 5 ? 429 : 403)
    await db.staffSession.updateMany({ data: { expiresAt: new Date(0) } })
    assert.equal((await app.request("/api/queue", { headers: staff })).status, 428)
  } finally {
    await db.$disconnect()
  }
})
