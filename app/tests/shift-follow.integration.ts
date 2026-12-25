import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { db } from "../server/db.ts"
import { drawer, history, leftCash, recordCash, type CashRequest } from "../server/cash.ts"
import { createApp } from "../server/http/app.ts"
import { manage, roleByName } from "../server/manager.ts"
import type { Employee } from "../src/staff.ts"
import { audit, enroll, isolated, manager, setup } from "./operations.ts"

// Run against a fresh, migrated verify_ database with PRIMOS_TEST=1.
test("a closed shift takes the cash left and the reason once, and the history filters by them", { skip: !isolated }, async () => {
  try {
    const secret = await setup()
    const cash = (body: CashRequest, staff: Employee = manager) => recordCash(body, staff, audit.deviceId)
    const close = (shiftId: number, counted: string, staff = manager) => cash({ action: "close", shiftId, counted, paymentCount: 0, correctionCount: 0 }, staff)

    assert.equal(await leftCash(), null, "nothing while a shift is open")
    await assert.rejects(cash({ action: "follow", shiftId: 1, kept: "50" }), /Feche o caixa antes/)
    await close(1, "90")
    assert.equal(await leftCash(), null, "nothing until the cashier says")
    await assert.rejects(cash({ action: "follow", shiftId: 1 }), /Informe o dinheiro/)
    await assert.rejects(cash({ action: "follow", shiftId: 1, kept: "90,01" }), /passa do dinheiro contado/)
    await assert.rejects(cash({ action: "follow", shiftId: 1, reason: "x".repeat(241) }), /até 240/)

    // Two operators, each with only their own drawer.
    await manage({ action: "createRole", name: "Operador fictício", permissions: ["cash.operate", "orders.view"] }, "terminal")
    const roleId = await roleByName("Operador fictício")
    const operators: Employee[] = []
    for (const login of ["ana", "bruno"]) {
      await manage({ action: "add", login, roleId }, "terminal")
      operators.push({ login, role: { id: roleId, name: "Operador fictício" }, permissions: ["cash.operate", "orders.view"] })
    }
    const [ana, bruno] = operators
    await assert.rejects(cash({ action: "follow", shiftId: 1, reason: "Troco errado" }, ana), /outro operador/)

    // Repeated with the same id it is acknowledged; asked again it is refused, so the first answer stays.
    const first = { action: "follow", shiftId: 1, kept: "60", reason: " Troco errado ", requestId: randomUUID() } as const
    await cash(first)
    await cash(first)
    await assert.rejects(cash({ action: "follow", shiftId: 1, kept: "10" }), /já foi registrado/)
    await assert.rejects(cash({ action: "follow", shiftId: 1, reason: "Outro" }), /já foi registrado/)
    const saved = (await drawer(manager))!
    assert.deepEqual([saved.kept, saved.differenceReason, saved.differenceBy, saved.difference], [60, "Troco errado", manager.login, -10])
    const left = await leftCash()
    assert.deepEqual([left?.shiftId, left?.amount, left?.by], [1, 60, manager.login])

    // It never moves money: the next opening is what was counted, whatever was left.
    await cash({ action: "open", opening: "55" }, ana)
    assert.equal(await leftCash(), null)
    assert.equal((await drawer(manager))!.opening, 55)
    assert.equal(await db.cashMovement.count(), 0)
    await close(2, "55", ana)
    await assert.rejects(cash({ action: "follow", shiftId: 2, reason: "Sem motivo" }, ana), /sem diferença/)
    await cash({ action: "open", opening: "55" }, bruno)
    await assert.rejects(cash({ action: "follow", shiftId: 2, kept: "55" }, ana), /Outro turno já foi aberto/)
    await close(3, "60", bruno)
    await cash({ action: "follow", shiftId: 3, kept: "0" }, bruno)
    assert.equal((await leftCash())?.amount, 0, "an empty drawer is an answer")

    // Days are São Paulo's: shift 1 opened at 23:30 on the 10th there, already the 11th in UTC.
    for (const [id, at] of [[1, "2026-12-11T02:30:00Z"], [2, "2026-12-11T15:00:00Z"], [3, "2026-12-12T15:00:00Z"]] as const)
      await db.cashShift.update({ where: { id }, data: { openedAt: new Date(at) } })
    const ids = async (filter: Parameters<typeof history>[1], staff = manager) => (await history(staff, filter)).shifts.map(s => s.id)
    assert.deepEqual(await ids({}), [3, 2, 1])
    assert.deepEqual(await ids({ difference: true }), [3, 1])
    assert.deepEqual(await ids({ from: "2026-12-10", to: "2026-12-10" }), [1])
    assert.deepEqual(await ids({ from: "2026-12-11", to: "2026-12-11" }), [2])
    assert.deepEqual(await ids({ who: "bruno" }), [3])
    assert.deepEqual(await ids({ who: "bruno", before: 3 }), [])
    assert.deepEqual((await history(manager)).people, ["ana", "bruno", manager.login])
    // A filter never opens someone else's shifts.
    assert.deepEqual(await ids({ who: "bruno" }, ana), [2])
    assert.deepEqual((await history(ana)).people, [])

    const app = createApp({ demo: true, tls: true, checkDatabase: async () => undefined })
    const device = await enroll()
    const session = await app.request("/api/session", { method: "POST", headers: device, body: JSON.stringify({ login: manager.login, secret }) })
    const headers = { ...device, "x-staff-session": (await session.json()).token as string }
    const get = (path: string) => app.request("/api/" + path, { headers })
    const filtered = await get("cash/history?difference=1&from=2026-12-12&to=2026-12-12")
    assert.deepEqual((await filtered.json()).shifts.map((s: { id: number }) => s.id), [3])
    assert.equal((await get("cash/history?from=ontem")).status, 400)
    assert.equal((await (await get("queue")).json()).left.shiftId, 3)
    const post = (body: object) => app.request("/api/cash", { method: "POST", headers, body: JSON.stringify(body) })
    assert.equal((await post({ action: "follow", shiftId: 3, reason: "Não sei" })).status, 200)
    assert.equal((await post({ action: "follow", shiftId: 3, kept: "abc" })).status, 409)
  } finally { await db.$disconnect() }
})
