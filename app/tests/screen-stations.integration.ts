import assert from "node:assert/strict"
import test from "node:test"
import { db } from "../server/db.ts"
import { createApp } from "../server/http/app.ts"
import { currentMenu } from "../server/menu.ts"
import { listOrders, saveOrder } from "../server/orders.ts"
import { roleByName } from "../server/manager.ts"
import type { RestaurantOrder } from "../src/domain.ts"
import { audit, enroll, filled, isolated, manager, plain, setup } from "./operations.ts"

test("a kitchen screen shows and changes only the stations a manager gave it", { skip: !isolated }, async () => {
  const app = createApp({ demo: true, tls: true, checkDatabase: async () => {} })
  type Headers = Record<string, string>
  const send = (method: string, path: string, headers: Headers, body?: unknown) =>
    app.request("/api/" + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  const post = (path: string, headers: Headers, body: unknown) => send("POST", path, headers, body)
  try {
    const secret = await setup()
    async function login(name: string, password: string) {
      const device = await enroll()
      const response = await post("session", device, { login: name, secret: password })
      assert.equal(response.status, 200)
      return { ...device, "x-staff-session": (await response.json()).token as string }
    }
    const staff = await login(manager.login, secret)

    // Setup: every station has to exist, and a till never carries any.
    const dedicate = async (body: object, status = 200) => {
      const response = await post("device/dedicate", await login(manager.login, secret), { deviceName: "Tela dupla", ...body })
      assert.equal(response.status, status)
      return { authorization: "Bearer " + (await response.json()).token as string }
    }
    await dedicate({ assignment: "Grill", otherStations: ["Oven"] }, 400)
    const till = await dedicate({ deviceName: "Balcão", assignment: "Cashier", otherStations: ["Grill"] })
    assert.equal((await send("GET", "ingredients", till)).status, 428)
    const till2 = await db.device.findFirstOrThrow({ where: { name: "Balcão" } })
    assert.deepEqual([till2.station, till2.otherStations], [null, []])
    const screen = await dedicate({ assignment: "Grill", otherStations: ["Fryer", "Grill"] })
    const { id } = await db.device.findFirstOrThrow({ where: { name: "Tela dupla" } })
    assert.match((await db.managementEvent.findFirstOrThrow({ where: { action: "Tela dedicada", target: "Tela dupla" } })).detail, /^Chapa \+ Fritura$/)

    // One order for three stations and Embalagem.
    await db.order.updateMany({ data: { canceledAt: new Date() } })
    const menu = await currentMenu()
    const items = ["Grill", "Fryer", "Drinks"].map(station => menu.items.find(i => i.station === station && plain(i) && !i.routes?.length && i.base > 0)!)
    const now = new Date().toISOString()
    const order = await saveOrder({ id: crypto.randomUUID(), menuVersion: menu.version, customer: "Cliente fictício", orderType: "Pickup", source: "Counter", status: "new",
      createdAt: now, promisedAt: now, total: items.reduce((sum, i) => sum + i.base, 0),
      lines: items.map(i => ({ id: crypto.randomUUID(), name: i.name, productId: i.id, quantity: 1, stations: [], changes: filled(i) })) } as Parameters<typeof saveOrder>[0], audit, false)
    assert.deepEqual(order.stationTasks.map(t => t.station).sort(), ["Drinks", "Fryer", "Grill", "Packing"])
    const queue = async () => (await send("GET", "queue", screen)).json() as Promise<{ station: string; otherStations: string[]; orders: RestaurantOrder[] }>
    const seen = async () => { const { orders } = await queue(); return orders.map(o => [o.stationTasks.map(t => t.station).sort(), o.lines.map(l => l.name)]) }
    const first = await queue()
    assert.deepEqual([first.station, first.otherStations], ["Grill", ["Fryer"]])
    assert.deepEqual([first.orders[0].customer, first.orders[0].total], ["", 0])
    assert.deepEqual(await seen(), [[["Fryer", "Grill"], [items[0].name, items[1].name]]])

    const step = (station: string, status: string) => send("PATCH", `orders/${order.id}/stations/${station}`, screen, { status, revision: 0 })
    assert.equal((await step("Drinks", "preparing")).status, 403)
    assert.equal((await step("Packing", "preparing")).status, 403)
    for (const status of ["preparing", "ready"]) {
      const response = await step("Fryer", status)
      assert.equal(response.status, 200)
      assert.equal((await response.json()).customer, "")
    }
    const { orders: [open] } = await queue()
    // Chapa is the only one left on this screen, but Bebidas is not finished either. The screen is not told which.
    assert.deepEqual([open.lastStation, open.stationTasks.map(t => [t.station, t.status])], [null, [["Grill", "pending"], ["Fryer", "ready"]]])
    const pick = (station: string) => db.ingredient.findFirstOrThrow().then(({ id }) => post("ingredients", screen, { action: "highlight", id, station, highlighted: true }))
    assert.equal((await pick("Fryer")).status, 200)
    assert.equal((await pick("Drinks")).status, 403)

    // Both keep their station from being archived.
    const stations = (await (await send("GET", "stations", staff)).json()).stations as { id: string; screens: string[] }[]
    assert.deepEqual(stations.filter(s => s.screens.includes("Tela dupla")).map(s => s.id), ["Grill", "Fryer"])

    // The list changes from Gestão without a new registration, and applies to the next request.
    const change = async (body: object, status: number, headers = staff) => assert.equal((await post("manager", headers, { action: "stations", id, ...body })).status, status)
    await change({ stations: [] }, 400)
    await change({ stations: ["Oven"] }, 409)
    await change({ id: till2.id, stations: ["Grill"] }, 409)
    const cook = await (await post("manager", staff, { action: "add", login: "cook", roleId: await roleByName("Cozinha") })).json()
    await change({ stations: ["Drinks"] }, 403, await login("cook", cook.secret))
    await change({ stations: ["Drinks", "Packing"] }, 200)
    assert.equal((await step("Grill", "preparing")).status, 403)
    assert.deepEqual((await seen())[0][0], ["Drinks", "Fryer", "Grill", "Packing"], "Embalagem sees what it waits for")
    assert.equal((await step("Packing", "preparing")).status, 409)
    assert.equal((await step("Drinks", "preparing")).status, 200)
    const event = await db.managementEvent.findFirstOrThrow({ where: { action: "Estações da tela alteradas" } })
    assert.deepEqual([event.actor, event.target, event.detail], [manager.login, "Tela dupla", "Chapa + Fritura → Bebidas + Embalagem"])
    assert.equal((await listOrders()).find(o => o.id === order.id)!.status, "preparing")
  } finally {
    await db.$disconnect()
  }
})
