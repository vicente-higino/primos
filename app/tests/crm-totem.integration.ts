import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { enroll, isolated } from "./operations.ts"
import { crm, promotion, when } from "./crm-tools.ts"
import { db } from "../server/db.ts"
import { everyItem } from "../src/crm/offers.ts"
import type { TotemQuote } from "../src/crm/model.ts"

test("the Totem gives automatic promotions and nothing else", { skip: !isolated }, async t => {
  const x = await crm(), { call } = x, totem = await enroll({ terminal: "Kiosk" }), empty = { codes: [], rewards: [], choices: [], cashback: 0 }
  try {
    const lines = x.lines([[0, 2]]), full = x.subtotal([[0, 2]])
    const quote = () => call<TotemQuote>("POST", "crm/totem", totem, { lines: lines.map(({ stations: _, ...l }) => l), orderType: "Pickup" })
    const send = (total: number, benefits?: object) => { const now = new Date().toISOString(); return call<{ number: string; total: number }>("POST", "orders", totem, { id: randomUUID(), source: "Kiosk", customer: "x", status: "new", orderType: "Pickup", createdAt: now, promisedAt: now, total: total / 100, menuVersion: x.menu.version, lines: lines.map(l => ({ ...l, id: randomUUID() })), ...(benefits ? { benefits } : {}) }) }
    const ten = (part = {}) => promotion({ kind: "percent", percent: 1_000, of: everyItem }, part)

    await t.test("without promotions the price is the menu's", async () => {
      assert.equal((await call<{ offers: boolean }>("GET", "queue", totem)).data.offers, false)
      assert.deepEqual((await quote()).data, { totalCents: full, items: [] }); assert.equal((await send(full)).data.total, full / 100)
    })
    const off = await x.offer("promotion", "Dez no Totem", ten({ rules: when({ kind: "source", in: ["Kiosk"] }) }))
    const { totalCents, items } = (await quote()).data
    await t.test("the order costs what the screen showed, and the discount is recorded", async () => {
      assert.equal((await call<{ offers: boolean }>("GET", "queue", totem)).data.offers, true)
      assert.equal(totalCents, full - Math.round(full / 10)); assert.deepEqual(items, [{ name: "Dez no Totem", cents: Math.round(full / 10) }])
      const reply = await send(totalCents, { ...empty, expectedCents: totalCents }); assert.equal(reply.status, 201, reply.error); assert.equal(reply.data.total, totalCents / 100)
      const order = await db.order.findFirstOrThrow({ where: { number: reply.data.number }, include: { benefits: true } }); assert.equal(order.discount.toNumber(), items[0].cents / 100); assert.deepEqual(order.benefits.map(b => b.offerId), [off])
      const paid = await x.pay({ id: order.id, total: order.total.toNumber() }, "pix", { revision: order.revision }); assert.equal(paid.status, 200, paid.error)
    })
    await t.test("another total is refused, and a page that showed no discount gives none", async () => {
      assert.ok((await send(1, { ...empty, expectedCents: 1 })).status >= 400); assert.equal((await send(full)).data.total, full / 100)
    })
    await t.test("codes, choices, rewards, cashback and staff discounts stay out", async () => {
      await x.offer("promotion", "Com código", ten({ trigger: "code" })); await x.offer("promotion", "De escolha", ten({ trigger: "choice" }))
      assert.deepEqual((await quote()).data.items.map(i => i.name), ["Dez no Totem"])
      for (const more of [{ codes: ["X"] }, { choices: [1] }, { rewards: [{ offerId: 1 }] }, { cashback: 1 }, { manual: { percent: 100, reason: "x" } }]) assert.equal((await send(totalCents, { ...empty, expectedCents: totalCents, ...more })).status, 403)
      assert.equal((await call("POST", "crm/quote", totem, {})).status, 403); assert.equal((await call("POST", "crm/totem", x.boss, { lines, orderType: "Pickup" })).status, 403)
      assert.ok((await call("POST", "crm/totem", totem, { lines: lines.map(({ stations: _, ...l }) => l), orderType: "Pickup", customerId: 1 })).status >= 400)
    })
    await t.test("names stay out when slips do not name offers", async () => {
      const { version, cashbackPolicy: _, ...values } = await (await import("../server/crm/common.ts")).config(); await x.run("settings", { version, ...values, printOffers: false })
      assert.deepEqual((await quote()).data.items.map(i => i.name), ["Desconto"])
    })
    await t.test("a promotion that ended leaves the full price", async () => { await x.status(off, "paused"); assert.equal((await quote()).data.totalCents, full); assert.ok((await send(totalCents, { ...empty, expectedCents: totalCents })).status >= 400) })
    await x.reconcile()
  } finally { await x.close() }
})
