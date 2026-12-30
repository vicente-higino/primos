import assert from "node:assert/strict"
import test from "node:test"
import { db } from "../server/db.ts"
import { changeOrder, correctOrder, saveOrder } from "../server/orders.ts"
import { kitchenTickets } from "../server/printing/tickets.ts"
import { recordCash } from "../server/cash.ts"
import { audit, isolated, manager, sale, setup } from "./operations.ts"

test("order changes commit their station slips and receipts exactly once", { skip: !isolated }, async () => {
  try {
    await setup()
    assert.equal(await db.printJob.count(), 0)
    const grill = await db.printer.create({ data: { name: "Chapa", stations: ["Grill"],
      triggers: ["kitchen", "addition", "correction", "cancel"] } })
    const input = { ...await sale(), notes: "Separar", customer: "Cliente reservado" }
    const order = await saveOrder(input, audit, false)
    const orderId = order.id
    const list = () => db.printJob.findMany({ where: { orderId }, orderBy: { id: "asc" } })
    const initial = await list()
    assert.deepEqual(initial.map(j => [j.kind, j.station, j.printerId]), [["kitchen", "Grill", grill.id]])
    for (const job of initial) {
      assert.match(job.content, /Separar/)
      assert.doesNotMatch(job.content, /Cliente reservado|R\$/)
    }
    const pay = () => recordCash({ action: "pay", orderId, method: "pix", shiftId: 1 }, manager, audit.deviceId)
    const race = await Promise.allSettled([pay(), pay()])
    assert.equal(race.filter(r => r.status === "fulfilled").length, 1)
    assert.equal((await list()).filter(j => j.kind === "receipt").length, 1)
    const paymentId = (await db.payment.findFirstOrThrow({ where: { orderId } })).id
    const edit = { orderId, revision: 0, status: "new", deliveryVersion: null, action: "edit", reason: "Mais", paymentId }
    await correctOrder(edit, audit, true, await sale(2))
    await assert.rejects(correctOrder(edit, audit, true, await sale(2)))
    const extra = (await list()).filter(j => j.kind === "addition")
    assert.equal(extra.length, 1)
    assert.match(extra[0].content, /1x /)
    assert.doesNotMatch(extra[0].content, /2x /)
    await correctOrder({ ...edit, revision: 1, action: "cancel", shiftId: 1, confirmed: true }, audit, true)
    const final = await list()
    assert.equal(final.filter(j => j.kind === "cancel").length, 1)
    assert.equal(final.filter(j => j.kind === "refund").length, 1)
    assert.ok("error" in await changeOrder(orderId, { station: "Grill", status: "preparing" }, audit, 2))
    assert.equal((await list()).length, final.length)
    assert.ok(final.filter(j => ["kitchen", "addition"].includes(j.kind)).every(j => j.status === "obsolete"))

    // Demo bases say so on paper. The restaurant's own base prints only the non-fiscal notice.
    assert.match(initial[0].content, /DEMONSTRAÇÃO · SEM VALOR FISCAL$/)
    await db.serviceState.update({ where: { id: 1 }, data: { origin: "local" } })
    const real = await saveOrder(await sale(), audit, false)
    const slip = await db.printJob.findFirstOrThrow({ where: { orderId: real.id } })
    assert.match(slip.content, /\nSEM VALOR FISCAL$/)

    // Two combo items with the same change both print it, each under its own name.
    const part = (component: string | undefined, name: string, instruction = name) =>
      ({ station: "Grill" as const, name, amount: 0, unit: "un" as const, instruction, ...(component ? { component } : {}) })
    await db.$transaction(tx => kitchenTickets(tx, { ...real, revision: 9, lines: [{ id: "combo", name: "Combo casal", quantity: 1,
      stations: ["Grill", "Packing"], notes: "Cortar ao meio", parts: [
        part("duplo", "X-duplo", "1× X-duplo"), part("duplo", "Sem maionese"), part("duplo", "Sem milho"),
        part("simples", "Hambúrguer", "1× Hambúrguer"), part("simples", "Sem maionese"), part(undefined, "Molho: Barbecue"),
      ] }] }))
    const combo = await db.printJob.findFirstOrThrow({ where: { orderId: real.id }, orderBy: { id: "desc" } })
    assert.ok(combo.content.includes(["1x Combo casal", "  1× X-duplo", "    Sem maionese", "    Sem milho",
      "  1× Hambúrguer", "    Sem maionese", "  Molho: Barbecue", "\u0002  OBS: Cortar ao meio"].join("\n")), combo.content)

    const revised = await saveOrder(await sale(3), audit, false)
    await correctOrder({ ...edit, orderId: revised.id, paymentId: null }, audit, true, await sale(1))
    const changed = await db.printJob.findMany({ where: { orderId: revised.id } })
    assert.equal(changed.filter(j => j.kind === "correction").length, 1)
    for (const j of changed.filter(j => j.kind === "correction")) {
      assert.match(j.content, /SUBSTITUI/)
      assert.match(j.content, /1x /)
    }
  } finally { await db.$disconnect() }
})
