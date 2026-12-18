import assert from "node:assert/strict"
import { createHash, randomUUID } from "node:crypto"
import test from "node:test"
import { audit, isolated, manager, sale, setup } from "./operations.ts"
import { db } from "../server/db.ts"
import { createApp } from "../server/http/app.ts"
import { saveOrder } from "../server/orders.ts"
import type { Address } from "../src/customers.ts"
import type { DeliveryInput } from "../src/delivery.ts"

const pin = { lat: -22.87, lng: -43.33 }
const delivery: DeliveryInput = { phone: "(21) 97777-0001", address: "Rua Fictícia, 10", reference: "Portão azul",
  point: pin, fee: "5.00", minutes: 30, collection: "prepaid", tendered: "" }

async function order(fields: Record<string, unknown> = {}) {
  return { ...await sale(), orderType: "Delivery" as const, source: "Phone" as const, customer: "Ana Fictícia", delivery, ...fields }
}
async function profile(phone = "21977770001") {
  const row = await db.customer.findUniqueOrThrow({ where: { phone } })
  return { ...row, addresses: row.addresses as Address[] }
}

test("saving delivery customers with the order: new, added, refreshed, races, rollback and access", { skip: !isolated }, async () => {
  try {
    const secret = await setup()

    // A new customer is saved with the order and linked to it, pin included.
    const first = await saveOrder(await order({ remember: { label: "Casa" } }), audit, false)
    let ana = await profile()
    assert.equal(first.customerId, ana.id)
    assert.equal(ana.name, "Ana Fictícia")
    assert.deepEqual(ana.addresses, [{ label: "Casa", address: "Rua Fictícia, 10", reference: "Portão azul", point: pin }])
    assert.equal(ana.actor, audit.actor)

    // The same phone cannot create a second profile, and the refused order is not saved.
    const orders = await db.order.count()
    await assert.rejects(saveOrder(await order({ customer: "Outra", remember: { label: "Casa" } }), audit, false), /já tem cadastro/)
    assert.equal(await db.order.count(), orders)

    // Saving needs a name and a phone with DDD.
    await assert.rejects(saveOrder(await order({ customer: " ", delivery: { ...delivery, phone: "21977770002" }, remember: { label: "Casa" } }), audit, false), /nome/)
    await assert.rejects(saveOrder(await order({ delivery: { ...delivery, phone: "97777-0003" }, remember: { label: "Casa" } }), audit, false), /DDD/)

    // A failed order rolls back the new profile with it.
    const broken = await order({ delivery: { ...delivery, phone: "21977770004" }, remember: { label: "Casa" } })
    await assert.rejects(saveOrder({ ...broken, lines: [{ ...broken.lines[0], productId: "missing" }] }, audit, false))
    assert.equal(await db.customer.count({ where: { phone: "21977770004" } }), 0)

    // A linked customer gains a new address; the old one is kept.
    const linked = { customerId: ana.id, customerVersion: ana.version }
    const work = { ...delivery, address: "Avenida Teste, 200", reference: "", point: undefined }
    await saveOrder(await order({ ...linked, delivery: work, remember: { label: "Trabalho" } }), audit, false)
    ana = await profile()
    assert.equal(ana.version, 2)
    assert.deepEqual(ana.addresses.map(a => a.label), ["Casa", "Trabalho"])
    assert.equal(ana.addresses[1].point, undefined)

    // A duplicate address name is refused without saving the order.
    await assert.rejects(saveOrder(await order({ customerId: ana.id, customerVersion: ana.version,
      delivery: { ...delivery, address: "Travessa Três, 3" }, remember: { label: "casa" } }), audit, false), /nome/)

    // Using a saved address with a new reference and pin refreshes it and keeps its name.
    const moved = { lat: -22.871, lng: -43.331 }
    await saveOrder(await order({ customerId: ana.id, customerVersion: ana.version,
      delivery: { ...work, address: "avenida teste 200", reference: "Bloco B", point: moved }, remember: { label: "" } }), audit, false)
    ana = await profile()
    assert.equal(ana.version, 3)
    assert.deepEqual(ana.addresses[1], { label: "Trabalho", address: "avenida teste 200", reference: "Bloco B", point: moved })

    // A stale profile version is refused.
    await assert.rejects(saveOrder(await order({ ...linked, remember: { label: "Outro" } }), audit, false), /Cadastro alterado/)

    // Two screens adding an address to the same profile at once: one wins, no deadlock.
    const current = { customerId: ana.id, customerVersion: ana.version }
    const racing = await Promise.allSettled(["Rua Um, 1", "Rua Dois, 2"].map(async (address, i) =>
      saveOrder(await order({ ...current, delivery: { ...delivery, address }, remember: { label: "Corrida " + i } }), audit, false)))
    assert.equal(racing.filter(r => r.status === "fulfilled").length, 1)
    assert.match(String((racing.find(r => r.status === "rejected") as PromiseRejectedResult).reason), /Cadastro alterado/)
    assert.equal((await profile()).addresses.length, 3)

    // Two screens creating the same new customer at once: one profile.
    const twin = { ...delivery, phone: "21977770005" }
    const created = await Promise.allSettled([1, 2].map(async () =>
      saveOrder(await order({ delivery: twin, remember: { label: "Casa" } }), audit, false)))
    assert.equal(created.filter(r => r.status === "fulfilled").length, 1)
    assert.equal(await db.customer.count({ where: { phone: "21977770005" } }), 1)

    // The Totem service path refuses saving.
    await assert.rejects(saveOrder(await order({ remember: { label: "Casa" } }), audit, true))

    // HTTP: Delivery terminals look up, save and link; the Totem and pickup orders cannot save.
    const pairingCode = randomUUID()
    const app = createApp({ demo: true, tls: true, pairingCodeHash: createHash("sha256").update(pairingCode).digest(),
      checkDatabase: async () => undefined })
    const post = (path: string, headers: Record<string, string>, body: unknown) =>
      app.request("/api/" + path, { method: "POST", headers, body: JSON.stringify(body) })
    async function pair(terminal: string) {
      const res = await post("pair", {}, { pairingCode, terminal })
      assert.equal(res.status, 201)
      return { authorization: "Bearer " + (await res.json()).token }
    }
    const device = await pair("Delivery")
    const session = await post("session", device, { login: manager.login, secret })
    assert.equal(session.status, 200)
    const staff = { ...device, "x-staff-session": (await session.json()).token }
    const found = await post("customers", staff, { action: "phone", phone: "+55 21 97777-0001" })
    assert.equal(found.status, 200)
    assert.equal((await found.json()).customer.id, ana.id)
    assert.deepEqual(await (await post("customers", staff, { action: "phone", phone: "21900000000" })).json(), { customer: null })
    const search = await post("customers", staff, { action: "search", query: "ana" })
    assert.ok((await search.json()).customers.some((c: { id: number }) => c.id === ana.id))
    const viaTerminal = await post("orders", staff, await order({ delivery: { ...delivery, phone: "21977770006" }, remember: { label: "Casa" } }))
    assert.equal(viaTerminal.status, 201)
    assert.equal((await viaTerminal.json()).customerId, (await profile("21977770006")).id)
    const pickup = await post("orders", staff, { ...await sale(), remember: { label: "Casa" } })
    assert.equal(pickup.status, 403, "Delivery terminals still accept only delivery orders")

    const kiosk = await pair("Kiosk")
    assert.equal((await post("customers", kiosk, { action: "phone", phone: "21977770001" })).status, 403)
    const kioskSale = { ...await sale(), source: "Kiosk" as const }
    assert.equal((await post("orders", kiosk, { ...kioskSale, remember: { label: "Casa" } })).status, 403)
    assert.equal((await post("orders", kiosk, { ...kioskSale, customerId: ana.id, customerVersion: 1 })).status, 403)

    // Profile saves keep valid pins and refuse invalid ones.
    const latest = await profile()
    const kept = await post("customers", staff, { action: "save", profile: { ...latest, addresses: latest.addresses } })
    assert.equal(kept.status, 200)
    assert.deepEqual((await kept.json()).addresses[0].point, pin)
    const bad = await post("customers", staff, { action: "save", profile: { ...latest, version: latest.version + 1,
      addresses: [{ ...latest.addresses[0], point: { lat: 200, lng: 0 } }] } })
    assert.equal(bad.status, 400)
  } finally { await db.$disconnect() }
})
