import assert from "node:assert/strict"
import test from "node:test"
import { db } from "../server/db.ts"
import { createApp } from "../server/http/app.ts"
import { currentMenu, publish } from "../server/menu.ts"
import { changeOrder, correctOrder, listOrders, saveOrder, stationQueue } from "../server/orders.ts"
import { roleByName } from "../server/manager.ts"
import type { ManagedStation } from "../src/stations.ts"
import { audit, enroll, filled, isolated, manager, sale, setup, unlinked } from "./operations.ts"

test("stations are created, used, renamed, ordered and archived without touching history", { skip: !isolated }, async () => {
  const app = createApp({ demo: true, tls: true, checkDatabase: async () => {} })
  type Headers = Record<string, string>
  const get = (path: string, headers: Headers) => app.request("/api/" + path, { headers })
  const post = (path: string, headers: Headers, body: unknown) => app.request("/api/" + path, { method: "POST", headers, body: JSON.stringify(body) })
  try {
    const secret = await setup(unlinked)
    async function login(name: string, password: string) {
      const device = await enroll()
      const response = await post("session", device, { login: name, secret: password })
      assert.equal(response.status, 200)
      return { ...device, "x-staff-session": (await response.json()).token as string }
    }
    const staff = await login(manager.login, secret)
    const list = async (): Promise<ManagedStation[]> => (await (await get("stations", staff)).json()).stations
    const find = async (id: string) => (await list()).find(s => s.id === id)!
    const change = async (body: object, status = 200) => {
      const response = await post("stations", staff, body)
      const result = await response.json()
      assert.equal(response.status, status, JSON.stringify(result))
      return result
    }
    const setStation = async (productId: string, station: string) => {
      const { version, items } = await currentMenu()
      const item = items.find(i => i.id === productId)!
      return publish({ version, product: { ...item, station, parts: item.parts.map(p => ({ ...p, station })),
        groups: item.groups.map(g => ({ ...g, options: g.options.map(o => ({ ...o, parts: o.parts.map(p => ({ ...p, station })) })) })),
        extras: item.extras.map(o => ({ ...o, station, parts: o.parts.map(p => ({ ...p, station })) })) } }, "test")
    }

    // Only the permission opens the page, and a kitchen account does not have it.
    const cook = await (await post("manager", staff, { action: "add", login: "cook", roleId: await roleByName("Cozinha") })).json()
    const kitchen = await login("cook", cook.secret)
    assert.equal((await get("stations", kitchen)).status, 403)
    assert.equal((await post("stations", kitchen, { action: "create", name: "Montagem" })).status, 403)
    assert.deepEqual((await list()).map(s => s.name), ["Chapa", "Fritura", "Bebidas", "Cachorro-quente", "Pizza", "Embalagem"])

    // A new station prints wherever every station already printed, but not on a dedicated printer.
    const grillPrinter = await db.printer.create({ data: { name: "Só chapa", stations: ["Grill"], triggers: [] } })
    for (const name of ["", "a", "x".repeat(31)]) await change({ action: "create", name }, 400)
    await change({ action: "create", name: "  Montagem   fria " })
    await change({ action: "create", name: "montagem FRIA" }, 409)
    const created = (await list()).find(s => s.name === "Montagem fria")!
    const { id } = created
    assert.deepEqual((await list()).map(s => s.name).slice(-2), ["Montagem fria", "Embalagem"])
    assert.equal(created.printers.length, 1)
    assert.deepEqual((await db.printer.findUniqueOrThrow({ where: { id: grillPrinter.id } })).stations, ["Grill"])

    // Products move to it, orders open tickets there and its own screen works on them.
    const burger = (await sale()).lines[0].productId
    await setStation(burger, id)
    await assert.rejects(setStation(burger, "Oven"), /Estação/)
    const order = await saveOrder({ ...await sale(), menuVersion: (await currentMenu()).version, ...await (async () => {
      const item = (await currentMenu()).items.find(i => i.id === burger)!
      return { total: item.base, lines: [{ id: crypto.randomUUID(), name: item.name, productId: burger, quantity: 1, stations: [id], changes: filled(item) }] }
    })() }, audit, false)
    assert.deepEqual(order.stationTasks.map(t => t.station), [id])
    assert.match((await db.printJob.findFirstOrThrow({ where: { orderId: order.id } })).label, /Montagem fria/)
    const screen = await enroll({ station: id })
    const snapshot = await (await get("queue", screen)).json()
    assert.deepEqual(snapshot.orders.map((o: { id: string }) => o.id), [order.id])
    assert.equal(snapshot.stations.find((s: { id: string }) => s.id === id).name, "Montagem fria")
    const patch = (station: string) => app.request(`/api/orders/${order.id}/stations/${station}`, { method: "PATCH", headers: screen,
      body: JSON.stringify({ status: "preparing", revision: 0 }) })
    assert.equal((await patch("Grill")).status, 403)
    assert.equal((await patch(id)).status, 200)

    // In use: products, a screen and an open order all keep it from being archived.
    const used = await find(id)
    assert.equal(used.orders, 1)
    assert.equal(used.screens.length, 1)
    assert.ok(used.products.length >= 1)
    await change({ action: "archive", id, version: used.version, archived: true }, 409)

    // Renaming reaches new slips. A stale version is refused.
    await change({ action: "rename", id, version: used.version, name: "Montagem" })
    await change({ action: "rename", id, version: used.version, name: "Outra" }, 409)
    await change({ action: "rename", id, version: used.version + 1, name: "Chapa" }, 409)
    await change({ action: "rename", id: "Packing", version: 0, name: "Expedição" })

    // New order of stations: refused if incomplete, and Embalagem stays last.
    const ids = (await list()).filter(s => s.id !== "Packing").map(s => s.id)
    await change({ action: "reorder", ids: ids.slice(1) }, 409)
    await change({ action: "reorder", ids: [...ids, "Packing"] }, 409)
    await change({ action: "reorder", ids: [id, ...ids.filter(s => s !== id)] })
    assert.deepEqual((await list()).map(s => s.name), ["Montagem", "Chapa", "Fritura", "Bebidas", "Cachorro-quente", "Pizza", "Expedição"])

    // An open order edited down to another station still counts until it leaves the station.
    await setStation(burger, "Grill")
    const row = (await listOrders()).find(o => o.id === order.id)!
    await correctOrder({ action: "edit", orderId: order.id, revision: 0, status: row.status, reason: "Trocar", paymentId: null, deliveryVersion: null },
      audit, true, await (async () => { const draft = await sale(); return { ...draft, lines: draft.lines.map(l => ({ ...l, notes: "Bem passado" })) } })())
    assert.equal((await stationQueue(id)).length, 0)
    await db.device.deleteMany({ where: { station: id } })
    const idle = await find(id)
    assert.deepEqual([idle.products.length, idle.screens.length, idle.orders], [0, 0, 0])

    // Archiving races a product moving in. Exactly one of them wins.
    const race = await Promise.allSettled([setStation(burger, id),
      post("stations", staff, { action: "archive", id, version: idle.version, archived: true }).then(r => { if (!r.ok) throw new Error(String(r.status)) })])
    assert.equal(race.filter(r => r.status === "fulfilled").length, 1)
    if (race[0].status === "fulfilled") {
      await setStation(burger, "Grill")
      await change({ action: "archive", id, version: idle.version, archived: true })
    }
    const gone = await find(id)
    assert.equal(gone.archived, true)
    assert.deepEqual(gone.printers, [])
    await assert.rejects(setStation(burger, id), /arquivada/)
    const settings = { name: "Outra", target: "virtual", width: 80, copies: 1, large: false, spacing: 0, cut: true, enabled: true,
      stations: [id], triggers: [], orderTypes: ["Pickup"], joined: false, backupId: null, simulation: "normal" }
    assert.equal((await post("printers", staff, { action: "save", id: null, version: 0, settings })).status, 400)
    assert.equal((await post("device/dedicate", staff, { deviceName: "Tela", assignment: id })).status, 400)
    // The old events and the archived name are still there.
    assert.ok(await db.stationTaskEvent.count({ where: { station: id } }) > 0)

    // Embalagem and stations with work never leave.
    const packing = await find("Packing")
    await change({ action: "archive", id: "Packing", version: packing.version, archived: true }, 409)
    const grill = await find("Grill")
    await change({ action: "archive", id: "Grill", version: grill.version, archived: true }, 409)
    await change({ action: "archive", id, version: gone.version, archived: false })
    const back = await find(id)
    assert.deepEqual([back.archived, back.printers.length], [false, 1])

    // The remaining order finishes normally.
    const last = (await listOrders()).find(o => o.id === order.id)!
    for (const { station, status } of last.stationTasks) if (status !== "ready")
      for (const next of ["preparing", "ready"] as const) assert.ok("order" in await changeOrder(order.id, { station, status: next }, audit, 1), station)
    assert.equal((await listOrders()).find(o => o.id === order.id)!.status, "ready")
    const actions = (await db.managementEvent.findMany({ where: { action: { contains: "staç" } } })).map(e => e.action)
    assert.deepEqual([...new Set(actions)].sort(), ["Estação arquivada", "Estação criada", "Estação reativada", "Estação renomeada", "Ordem das estações"])
  } finally { await db.$disconnect() }
})
