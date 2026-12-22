import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { audit, checkout, enroll, isolated, manager, sale, setup } from "./operations.ts"
import { db } from "../server/db.ts"
import { createApp } from "../server/http/app.ts"
import { financeReport } from "../server/finance.ts"
import { setPin } from "../server/approval.ts"
import { drawer } from "../server/cash.ts"
import { manage, roleByName } from "../server/manager.ts"
import { saveOrder } from "../server/orders.ts"
import type { Permission } from "../src/permissions.ts"

// Run against a fresh, migrated verify_ database with PRIMOS_TEST=1.
test("payments are recorded once across taps, retries, screens, reversals and closed shifts", { skip: !isolated }, async () => {
  try {
    const secret = await setup()
    const app = createApp({ demo: true, tls: true, checkDatabase: async () => undefined })
    type Headers = Record<string, string>
    const post = (path: string, headers: Headers, body: unknown) =>
      app.request("/api/" + path, { method: "POST", headers, body: JSON.stringify(body) })
    async function signIn(login: string, password: string) {
      const device = await enroll()
      const session = await post("session", device, { login, secret: password })
      assert.equal(session.status, 200)
      return { ...device, "x-staff-session": (await session.json()).token as string }
    }
    const boss = await signIn(manager.login, secret)
    const other = await signIn(manager.login, secret)
    const cash = async (body: Record<string, unknown>, headers: Headers = boss) => {
      const response = await post("cash", headers, body)
      return { status: response.status, error: (await response.json()).error as string | undefined }
    }
    const recorded = async (id: string, headers: Headers = boss) => {
      const response = await app.request("/api/cash/requests/" + id, { headers })
      assert.equal(response.status, 200)
      return (await response.json()).recorded as boolean
    }
    const place = async (quantity = 1) => saveOrder(await sale(quantity), audit, false)
    const due = (order: { total: number }) => Math.round(order.total * 100)
    const receipts = (orderId: string) => db.payment.findMany({ where: { orderId }, orderBy: { id: "asc" } })
    const shift = async () => (await drawer(manager))!

    // Rapid taps: the same request many times at once is acknowledged every time and recorded once.
    const first = await place()
    const pay = { action: "pay", shiftId: 1, orderId: first.id, method: "cash", tendered: "100", expectedDueCents: due(first), requestId: randomUUID() }
    assert.equal(await recorded(pay.requestId), false)
    const taps = await Promise.all(Array.from({ length: 6 }, () => cash(pay)))
    assert.deepEqual(taps.map(t => t.status), Array(6).fill(200))
    assert.equal((await receipts(first.id)).length, 1)
    assert.equal(await recorded(pay.requestId), true)

    // An id belongs to one operation, employee and screen.
    assert.equal((await cash({ ...pay, tendered: "50" })).status, 409)
    assert.equal((await cash(pay, other)).status, 409)

    // Two screens charging the same order: one wins, the other is told not to charge again.
    const raced = await place()
    const race = await Promise.all([boss, other].map((headers, i) => cash({ action: "pay", shiftId: 1, orderId: raced.id,
      method: i ? "pix" : "credit", expectedDueCents: due(raced), requestId: randomUUID() }, headers)))
    assert.deepEqual(race.map(r => r.status).sort(), [200, 409])
    assert.match(race.find(r => r.status === 409)!.error!, /já pago · (Pix|Crédito) por gerente\. Não cobre de novo/)
    assert.equal((await receipts(raced.id)).length, 1)

    // A refused request leaves no trace, so the corrected one may use the same id.
    const short = await place()
    const retry = { action: "pay", shiftId: 1, orderId: short.id, method: "cash", expectedDueCents: due(short), requestId: randomUUID() }
    assert.equal((await cash({ ...retry, tendered: "0.01" })).status, 409)
    assert.equal(await recorded(retry.requestId), false)
    assert.equal((await cash({ ...retry, tendered: "100" })).status, 200)

    // A late copy of a payment that was reversed meanwhile must not charge again.
    const [original] = await receipts(first.id)
    const reverse = { action: "reverse", shiftId: 1, paymentId: original.id, completed: false, reason: "Teste",
      correctionCount: (await shift()).correctionCount, requestId: randomUUID() }
    assert.deepEqual((await Promise.all([cash(reverse), cash(reverse)])).map(r => r.status), [200, 200])
    assert.equal((await cash(pay)).status, 200)
    assert.equal((await receipts(first.id)).filter(p => !p.reversedAt).length, 0)
    // A new payment of the reopened order is a new request.
    assert.equal((await cash({ ...pay, method: "pix", tendered: undefined, requestId: randomUUID() })).status, 200)

    // Withdrawals too.
    const move = { action: "move", shiftId: 1, kind: "withdrawal", amount: "10", reason: "Teste", correctionCount: (await shift()).correctionCount, requestId: randomUUID() }
    assert.deepEqual((await Promise.all([cash(move), cash(move)])).map(r => r.status), [200, 200])
    assert.equal(await db.cashMovement.count(), 1)

    // Mixed methods: an addition to a paid order is a second receipt for the balance only.
    const input = await sale()
    const mixed = await saveOrder(input, audit, false)
    assert.equal((await cash({ action: "pay", shiftId: 1, orderId: mixed.id, method: "pix", expectedDueCents: due(mixed), requestId: randomUUID() })).status, 200)
    const correction = async (fields: Record<string, unknown>) => {
      const row = await db.order.findUniqueOrThrow({ where: { id: fields.orderId as string } })
      const active = (await receipts(row.id)).filter(p => !p.reversedAt).map(p => p.id).reverse()
      return { revision: row.revision, status: row.status, deliveryVersion: null, paymentId: active[0] ?? null,
        ...(active.length > 1 ? { paymentIds: active } : {}), reason: "Teste", shiftId: 1, confirmed: true, requestId: randomUUID(), ...fields }
    }
    const grown = { ...input, total: mixed.total * 2, lines: input.lines.map(line => ({ ...line, quantity: 2 })) }
    const edit = await correction({ orderId: mixed.id, action: "edit", order: grown, total: grown.total })
    assert.deepEqual((await Promise.all([post("corrections", boss, edit), post("corrections", boss, edit)])).map(r => r.status), [200, 200])
    const balance = { action: "pay", shiftId: 1, orderId: mixed.id, method: "cash", tendered: "100", revision: 1, requestId: randomUUID() }
    assert.match((await cash({ ...balance, expectedDueCents: due(mixed) * 2 })).error!, /saldo mudou/)
    assert.equal((await cash({ ...balance, expectedDueCents: due(mixed) })).status, 200)
    assert.deepEqual((await receipts(mixed.id)).map(p => [p.method, p.amount.toNumber()]), [["pix", mixed.total], ["cash", mixed.total]])

    // A completed sale recorded in the wrong method keeps its revenue: reversed and replaced together, once.
    const done = await checkout()
    const [wrong] = await receipts(done.id)
    const before = await shift()
    const day = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" })
    const report = async () => (await financeReport(day, day)).days[0]
    const reported = await report()
    const replace = { action: "replace", shiftId: 1, paymentId: wrong.id, method: "cash", tendered: "50", reason: "Era dinheiro",
      correctionCount: before.correctionCount, requestId: randomUUID() }
    // Only cash.correct may do it, whoever opened the drawer.
    const { id: roleId } = await db.role.create({ data: { name: "Caixa simples", nameKey: "caixa simples",
      permissions: ["orders.view", "cash.operate", "cash.allShifts"] satisfies Permission[] } })
    const { secret: plain } = await manage({ action: "add", login: "simples", roleId }, "terminal")
    const cashier = await signIn("simples", plain!)
    assert.equal((await cash(replace, cashier)).status, 403)
    assert.equal(await recorded(replace.requestId, cashier), false)
    assert.equal((await cash({ ...replace, reason: " " })).status, 409)
    assert.equal((await cash({ ...replace, method: "pix" })).status, 409)
    assert.equal((await cash({ ...replace, tendered: "0.01" })).status, 409)
    assert.deepEqual((await Promise.all([cash(replace), cash(replace)])).map(r => r.status), [200, 200])
    const [old, right] = await receipts(done.id)
    assert.equal((await receipts(done.id)).length, 2)
    assert.deepEqual([old.reversedBy, old.reversalReason, !!old.reversalDevice, right.replacesId], [manager.login, "Era dinheiro", true, old.id])
    assert.deepEqual([right.method, right.amount.toNumber(), right.tendered.toNumber(), right.paidAt.getTime()], ["cash", done.total, 50, old.paidAt.getTime()])
    const after = await shift()
    assert.equal(Math.round((after.totals.cash - before.totals.cash) * 100), due(done))
    assert.equal(Math.round((before.totals.pix - after.totals.pix) * 100), due(done))
    assert.equal(after.receipts.find(r => r.id === old.id)?.correctedTo, "Dinheiro")
    assert.equal(after.receipts.find(r => r.id === right.id)?.correctedFrom, "Pix")
    const corrected = await report()
    assert.deepEqual([corrected.gross, corrected.receipts], [reported.gross, reported.receipts])
    assert.equal((await cash({ ...replace, requestId: randomUUID(), correctionCount: after.correctionCount })).status, 409)

    // A refund approved with a PIN: repeated it is returned once, with one approval record.
    const { secret: clerkSecret } = await manage({ action: "add", login: "atende", roleId: await roleByName("Atendente") }, "terminal")
    const clerk = await signIn("atende", clerkSecret!)
    await setPin(manager.login, secret, "4827", "test")
    const refund = await correction({ orderId: done.id, action: "refund", amount: "1.00" })
    assert.equal((await post("corrections", clerk, refund)).status, 403)
    assert.equal((await post("corrections", clerk, { ...refund, approval: { login: manager.login, pin: "9999" } })).status, 403)
    const approved = { ...refund, approval: { login: manager.login, pin: "4827" } }
    for (let i = 0; i < 2; i++) assert.equal((await post("corrections", clerk, approved)).status, 200)
    assert.equal((await post("corrections", clerk, { ...refund, approval: { login: manager.login, pin: "9999" } })).status, 403)
    assert.equal(await db.orderCorrection.count({ where: { orderId: done.id, action: "refund" } }), 1)
    assert.equal(await db.managementEvent.count({ where: { action: "Aprovação no balcão" } }), 1)
    assert.match((await cash({ ...replace, paymentId: right.id, method: "credit", requestId: randomUUID(),
      correctionCount: (await shift()).correctionCount })).error!, /reembolso/)

    // An order placed as paid and sent again after a lost answer: one order, one receipt.
    const paid = { ...await sale(), orderType: "Delivery", source: "Phone", customer: "Cliente Fictício",
      delivery: { phone: "(21) 97777-0001", address: "Rua Fictícia, 10", reference: "", fee: "5.00", minutes: 30, collection: "prepaid", tendered: "" },
      payment: { method: "cash", tendered: "100.00" } }
    const sent = await Promise.all([1, 2, 3].map(() => post("orders", boss, paid)))
    assert.deepEqual(sent.map(r => r.status), [201, 201, 201])
    const saved = await Promise.all(sent.map(r => r.json()))
    assert.equal(new Set(saved.map(o => o.number)).size, 1)
    assert.ok(saved.every(o => o.paid))
    assert.equal((await receipts(paid.id)).length, 1)
    // Changed meanwhile: refused with the number to look for, never silently dropped.
    const changed = await post("orders", boss, { ...paid, notes: "Sem cebola" })
    assert.equal(changed.status, 400)
    assert.match((await changed.json()).error, new RegExp("já foi salvo como #" + saved[0].number))

    // A payment racing the close is either counted in it or refused by it.
    const late = await place(), snapshot = await shift()
    const close = { action: "close", shiftId: 1, counted: String(snapshot.expected), paymentCount: snapshot.receipts.length,
      correctionCount: snapshot.correctionCount, requestId: randomUUID() }
    const last = { action: "pay", shiftId: 1, orderId: late.id, method: "pix", expectedDueCents: due(late), requestId: randomUUID() }
    const [closed, paidLate] = await Promise.all([cash(close), cash(last, other)])
    assert.deepEqual([closed.status, paidLate.status].sort(), [200, 409])
    if (closed.status !== 200) {
      const now = await shift()
      Object.assign(close, { paymentCount: now.receipts.length, counted: String(now.expected) })
      assert.equal((await cash(close)).status, 200)
    }
    // Repeats of what this shift already recorded are acknowledged; anything new is refused.
    const count = await db.payment.count()
    assert.equal((await cash(close)).status, 200)
    assert.equal((await cash(pay)).status, 200)
    assert.match((await cash({ ...last, requestId: randomUUID() })).error!, /Caixa fechado/)
    assert.match((await cash({ ...replace, requestId: randomUUID() })).error!, /Caixa fechado/)
    assert.equal(await db.payment.count(), count)
    const open = { action: "open", opening: "50", requestId: randomUUID() }
    assert.deepEqual((await Promise.all([cash(open), cash(open)])).map(r => r.status), [200, 200])
    assert.equal((await cash({ ...open, requestId: randomUUID() })).status, 409)
    assert.equal(await db.cashShift.count({ where: { closedAt: null } }), 1)
    // No PIN or amount is kept with the request.
    assert.ok((await db.cashRequest.findMany()).every(row => /^[0-9a-f]{64}$/.test(row.request)))
  } finally { await db.$disconnect() }
})
