import assert from "node:assert/strict"
import test from "node:test"
import { db } from "../server/db.ts"
import { createApp } from "../server/http/app.ts"
import { roleByName } from "../server/manager.ts"
import { saveOrder } from "../server/orders.ts"
import type { Permission } from "../src/permissions.ts"
import { audit, checkout, enroll, isolated, manager, sale, setup } from "./operations.ts"

// Roles, PINs, sessions and devices together. Run against a fresh, migrated verify_ database with PRIMOS_TEST=1.
test("a night cashier's access, approvals, sessions and screens", { skip: !isolated }, async t => {
  const app = createApp({ demo: true, tls: true, checkDatabase: async () => {} })
  type Headers = Record<string, string>
  const post = (path: string, headers: Headers, body: unknown) =>
    app.request("/api/" + path, { method: "POST", headers, body: JSON.stringify(body) })
  const get = (path: string, headers: Headers) => app.request("/api/" + path, { headers })
  async function login(device: Headers, login: string, secret: string) {
    const response = await post("session", device, { login, secret })
    assert.equal(response.status, 200, "login " + login)
    return { ...device, "x-staff-session": (await response.json()).token as string }
  }
  async function answers(response: Response, status: number, message?: RegExp) {
    const body = await response.json()
    assert.equal(response.status, status, JSON.stringify(body))
    if (message) assert.match(body.error, message)
  }
  async function role(name: string) {
    const { roles } = await (await get("manager", gerente)).json()
    return roles.find((r: { name: string }) => r.name === name) as { id: number; version: number; permissions: Permission[]; archived: boolean; accounts: number }
  }
  async function update(name: string, permissions: Permission[]) {
    const { id, version } = await role(name)
    await answers(await post("manager", gerente, { action: "updateRole", id, version, name, permissions }), 200)
  }
  const password = "senha fictícia da noite"
  const night: Permission[] = ["orders.view", "orders.create", "orders.editOpen", "cash.operate"]
  const secret = await setup()
  const gerente = await login(await enroll(), manager.login, secret)
  // The drawer opened by setup() belongs to the manager; the night cashier opens their own.
  await answers(await post("cash", gerente, { action: "close", shiftId: 1, counted: "100", paymentCount: 0, correctionCount: 0 }), 200)

  try {
    await t.test("assigning Caixa noturno grants its permissions and nothing more", async () => {
      await answers(await post("manager", gerente, { action: "createRole", name: "Caixa noturno", permissions: night }), 200)
      await answers(await post("manager", gerente, { action: "add", login: "nina", roleId: await roleByName("Atendente"), password }), 200)
      const before = await login(await enroll(), "nina", password)
      await answers(await post("manager", gerente, { action: "role", login: "nina", roleId: (await role("Caixa noturno")).id }), 200)
      await answers(await get("queue", before), 428)

      const nina = await login(await enroll(), "nina", password)
      assert.deepEqual((await (await get("queue", nina)).json()).staff, { login: "nina",
        role: { id: (await role("Caixa noturno")).id, name: "Caixa noturno" }, permissions: night, expiresAt: (await (await get("queue", nina)).json()).staff.expiresAt })

      await answers(await post("cash", nina, { action: "open", opening: "50" }), 200)
      const order = await saveOrder(await sale(), audit, false)
      const shift = await db.cashShift.findFirstOrThrow({ where: { closedAt: null } })
      await answers(await post("cash", nina, { action: "pay", shiftId: shift.id, orderId: order.id, method: "pix" }), 200)
      const payment = await db.payment.findFirstOrThrow({ where: { orderId: order.id } })
      // Her own drawer, so only the missing permission can refuse these.
      await answers(await post("cash", nina, { action: "move", kind: "withdrawal", amount: "10", reason: "teste", shiftId: shift.id, correctionCount: 0 }), 403)
      await answers(await post("cash", nina, { action: "reverse", paymentId: payment.id, completed: false, reason: "teste", shiftId: shift.id, correctionCount: 0 }), 403)
      assert.equal(await db.cashMovement.count(), 0)
      assert.equal((await db.payment.findUniqueOrThrow({ where: { id: payment.id } })).reversedAt, null)

      for (const path of ["manager", "manager/finance?from=2026-12-01&to=2026-12-01", "inventory", "printers", "data", "health/system", "delivery/logins"]) {
        const { status } = await get(path, nina)
        assert.ok(status === 403 || status === 404, path + " " + status)
      }
      await answers(await get("manager", nina), 403)
      await answers(await post("manager", nina, { action: "clearPin", login: manager.login }), 403)
      await answers(await post("manager", nina, { action: "createRole", name: "Escalada", permissions: ["staff.manage"] }), 403)
      await answers(await post("device/dedicate", nina, { deviceName: "Tela", assignment: "Cashier" }), 403)
      await answers(await post("pin", nina, { secret: password, pin: "2580" }), 403)
      assert.equal(await db.role.count({ where: { name: "Escalada" } }), 0)
    })

    await t.test("permission changes reach an open session on its next request, both ways", async () => {
      const nina = await login(await enroll(), "nina", password)
      const shift = await db.cashShift.findFirstOrThrow({ where: { closedAt: null } })
      const withdraw = (correctionCount: number) => post("cash", nina, { action: "move", kind: "withdrawal", amount: "1", reason: "Troco fictício", shiftId: shift.id, correctionCount })
      await answers(await withdraw(0), 403)
      await update("Caixa noturno", [...night, "cash.correct"])
      await answers(await withdraw(0), 200)
      await update("Caixa noturno", night)
      await answers(await withdraw(1), 403)
      assert.equal(await db.cashMovement.count(), 1)
    })

    await t.test("an archived role keeps its accounts working, takes no new ones and can return", async () => {
      const nina = await login(await enroll(), "nina", password)
      const archive = async (archived: boolean) => {
        const { id, version } = await role("Caixa noturno")
        return post("manager", gerente, { action: "archiveRole", id, version, archived })
      }
      await answers(await post("manager", gerente, { action: "archiveRole", id: (await role("Gerente")).id, version: (await role("Gerente")).version, archived: true }), 409, /fixa/)
      const stale = await role("Caixa noturno")
      await answers(await archive(true), 200)
      assert.deepEqual(await role("Caixa noturno").then(r => [r.archived, r.accounts]), [true, 1])
      await answers(await post("manager", gerente, { action: "archiveRole", id: stale.id, version: stale.version, archived: true }), 409, /Outra tela/)
      assert.equal((await get("queue", nina)).status, 200)
      await login(await enroll(), "nina", password)
      await answers(await post("manager", gerente, { action: "add", login: "outra", roleId: stale.id, password }), 409, /indisponível/)
      await answers(await post("manager", gerente, { action: "add", login: "lia", roleId: await roleByName("Atendente"), password }), 200)
      await answers(await post("manager", gerente, { action: "role", login: "lia", roleId: stale.id }), 409, /indisponível/)
      const { id, version } = await role("Caixa noturno")
      await answers(await post("manager", gerente, { action: "deleteRole", id, version }), 409, /Mova as contas/)
      await answers(await archive(false), 200)
      await answers(await post("manager", gerente, { action: "role", login: "lia", roleId: id }), 200)
    })

    await t.test("PIN approvals follow the approver's account as it is now", async () => {
      await answers(await post("manager", gerente, { action: "createRole", name: "Supervisão", permissions: ["orders.view", "orders.cancel"] }), 200)
      await answers(await post("manager", gerente, { action: "add", login: "sara", roleId: (await role("Supervisão")).id, password }), 200)
      const sara = await login(await enroll(), "sara", password)
      await answers(await post("pin", sara, { secret: password, pin: "4826" }), 200)
      const nina = await login(await enroll(), "nina", password)
      const order = await saveOrder(await sale(), audit, false)
      const cancel = (pin = "4826") => post("corrections", nina, { action: "cancel", orderId: order.id, revision: 0, status: "new",
        paymentId: null, deliveryVersion: null, reason: "Cliente desistiu", approval: { login: "sara", pin } })
      const untouched = async () => assert.equal((await db.order.findUniqueOrThrow({ where: { id: order.id } })).canceledAt, null)

      // Cancelling does not extend to refunds.
      const done = await checkoutOwn()
      const payment = await db.payment.findFirstOrThrow({ where: { orderId: done } })
      await answers(await post("corrections", nina, { action: "refund", orderId: done, revision: 0, status: "completed", paymentId: payment.id, deliveryVersion: null,
        amount: "1,00", shiftId: payment.shiftId, confirmed: true, reason: "Item faltando", approval: { login: "sara", pin: "4826" } }), 403, /Aprovação recusada/)

      await update("Supervisão", ["orders.view"])
      await answers(await cancel(), 403, /Aprovação recusada/)
      await update("Supervisão", ["orders.view", "orders.cancel"])
      await answers(await post("manager", gerente, { action: "disable", login: "sara" }), 200)
      await answers(await cancel(), 403, /Aprovação recusada/)
      await untouched()
      await answers(await post("manager", gerente, { action: "reset", login: "sara", password }), 200)

      // A lock ends by itself after its 15 minutes, and a right PIN then starts the count again.
      await db.staff.update({ where: { login: "sara" }, data: { pinFailures: 0, pinLockedUntil: null } })
      const other = await login(await enroll(), "nina", password)
      for (let i = 0; i < 5; i++) await answers(await post("corrections", other, { action: "cancel", orderId: order.id, revision: 0, status: "new",
        paymentId: null, deliveryVersion: null, reason: "x", approval: { login: "sara", pin: "0000" } }), 403, /Aprovação recusada/)
      await answers(await cancel(), 429, /bloqueado/)
      const listed = (await (await get("manager", gerente)).json()).accounts.find((a: { login: string }) => a.login === "sara")
      assert.equal(listed.pinLocked, true)
      await untouched()
      await db.staff.update({ where: { login: "sara" }, data: { pinLockedUntil: new Date(Date.now() - 1000) } })
      await answers(await cancel(), 200)
      assert.deepEqual(await db.staff.findUnique({ where: { login: "sara" }, select: { pinFailures: true, pinLockedUntil: true } }), { pinFailures: 0, pinLockedUntil: null })
    })

    await t.test("attempts sent at once count like attempts in a row", async () => {
      const order = await saveOrder(await sale(), audit, false)
      const nina = await login(await enroll(), "nina", password)
      const codes = await Promise.all(Array.from({ length: 16 }, (_, i) => post("corrections", nina, { action: "cancel", orderId: order.id, revision: 0, status: "new",
        paymentId: null, deliveryVersion: null, reason: "x", approval: { login: "sara", pin: String(5000 + i) } }).then(r => r.status)))
      assert.equal(codes.filter(code => code === 403).length, 5, "PINs tried: " + codes)
      assert.ok((await db.staff.findUniqueOrThrow({ where: { login: "sara" } })).pinLockedUntil! > new Date())

      // Passwords typed to set a PIN count per screen.
      const sara = await login(await enroll(), "sara", password)
      const guesses = await Promise.all(Array.from({ length: 16 }, () => post("pin", sara, { secret: "errada", pin: "2580" }).then(r => r.status)))
      assert.equal(guesses.filter(code => code === 403).length, 10, "passwords tried: " + guesses)

      // Sign-in: the body arrives after the headers, as from a client holding many requests open.
      const screen = await enroll()
      const late = () => new Response(new ReadableStream({ async start(controller) {
        await new Promise(done => setTimeout(done, 200))
        controller.enqueue(new TextEncoder().encode(JSON.stringify({ login: "nina", secret: "errada" })))
        controller.close()
      } })).body
      const signIns = await Promise.all(Array.from({ length: 12 }, () => app.request("/api/session",
        { method: "POST", headers: screen, body: late(), duplex: "half" } as RequestInit).then(r => r.status)))
      assert.equal(signIns.filter(code => code === 403).length, 5, "sign-ins tried: " + signIns)
    })

    await t.test("clearing a locked PIN unblocks its owner, who sets a new one", async () => {
      await answers(await post("manager", gerente, { action: "clearPin", login: "sara" }), 200)
      const sara = await login(await enroll(), "sara", password)
      await answers(await post("pin", sara, { secret: password, pin: "9157" }), 200)
      const order = await saveOrder(await sale(), audit, false)
      const nina = await login(await enroll(), "nina", password)
      const cancel = (pin: string) => post("corrections", nina, { action: "cancel", orderId: order.id, revision: 0, status: "new",
        paymentId: null, deliveryVersion: null, reason: "Cliente desistiu", approval: { login: "sara", pin } })
      await answers(await cancel("4826"), 403, /Aprovação recusada/)
      await answers(await cancel("9157"), 200)
      const { corrections: [row] } = await db.order.findUniqueOrThrow({ where: { id: order.id }, include: { corrections: true } })
      assert.deepEqual([row.actor, row.approvedBy], ["nina", "sara"])
      const events = await db.managementEvent.findMany()
      // Without the random ids, which now and then hold the same four digits.
      const logged = events.map(e => e.detail + " " + e.target).join("\n").replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, "")
      assert.doesNotMatch(logged, /4826|9157|0000/, "PINs never logged")
    })

    await t.test("an expired or ended session is refused everywhere and never comes back", async () => {
      const screen = await enroll()
      const nina = await login(screen, "nina", password)
      await db.staffSession.updateMany({ where: { login: "nina" }, data: { expiresAt: new Date(Date.now() - 1000) } })
      await answers(await get("queue", nina), 428)
      await answers(await post("session/renew", nina, {}), 428)
      await answers(await post("cash", nina, { action: "open", opening: "1" }), 428)
      await answers(await get("events", nina), 428)
      // The registration survives: the same screen signs in again.
      const again = await login(screen, "nina", password)
      await answers(await get("queue", nina), 428)
      assert.equal((await post("session/renew", again, {})).status, 200)
      // A session belongs to its screen.
      await answers(await get("queue", { ...await enroll(), "x-staff-session": again["x-staff-session"] }), 428)

      const row = await db.staffSession.findFirstOrThrow({ where: { login: "nina", expiresAt: { gt: new Date() } } })
      await answers(await post("manager", gerente, { action: "revokeSession", id: row.id }), 200)
      await answers(await get("queue", again), 428)
      await answers(await post("session/renew", again, {}), 428)
    })

    await t.test("a revoked screen loses its registration and every session on it", async () => {
      const screen = await enroll()
      const nina = await login(screen, "nina", password)
      const { id } = await db.device.findFirstOrThrow({ where: { logins: { some: { login: "nina" } } } })
      await answers(await post("manager", nina, { action: "revokeDevice", id }), 403)
      await answers(await post("manager", gerente, { action: "revokeDevice", id }), 200)
      assert.equal(await db.staffSession.count({ where: { deviceId: id } }), 0)
      await answers(await get("queue", nina), 401)
      await answers(await post("session", screen, { login: "nina", secret: password }), 401)
      const own = (await (await get("manager", gerente)).json()).devices.find((d: { current: boolean }) => d.current)
      await answers(await post("manager", gerente, { action: "revokeDevice", id: own.id }), 409, /outra tela/)
    })
  } finally {
    await db.$disconnect()
  }

  /** A completed order paid into the open drawer. */
  async function checkoutOwn() {
    const shift = await db.cashShift.findFirstOrThrow({ where: { closedAt: null } })
    return (await checkout(shift.id)).id
  }
})
