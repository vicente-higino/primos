import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { once } from "node:events"
import { createInterface } from "node:readline"
import test from "node:test"
import { db } from "../server/db.ts"
import { isolated, manager, sale, setup } from "./operations.ts"

test("listener contracts, terminal isolation, concurrent writes and SSE", { skip: !isolated, timeout: 60000 }, async () => {
  const secret = await setup()
  const port = process.env.API_PORT ?? "35637"
  const base = "http://127.0.0.1:" + port
  const phone = process.env.PRIMOS_TEST_PHONE
  const other = phone ? "http://" + phone + ":8088" : base
  const child = spawn(process.execPath, ["server/index.ts", ...phone ? ["--http-test", phone] : []], {
    windowsHide: true, stdio: ["ignore", "pipe", "inherit"],
    env: { ...process.env, API_HOST: "127.0.0.1", API_PORT: port, API_TLS_CERT_PATH: "", API_TLS_KEY_PATH: "" },
  })
  try {
    let pairingCode
    for await (const line of createInterface({ input: child.stdout })) {
      pairingCode = line.match(/session: (\d{8})/)?.[1]
      if (pairingCode) break
    }
    assert.ok(pairingCode)
    const index = await fetch(base)
    assert.match(await index.text(), /id="root"/)
    assert.equal((await fetch(other + "/kds", { method: "HEAD" })).status, 200)
    type Headers = Record<string, string>
    async function api(path: string, headers: Headers = {}, body?: unknown, method = body === undefined ? "GET" : "POST") {
      const res = await fetch(base + "/api/" + path, {
        method, headers, body: typeof body === "string" ? body : JSON.stringify(body),
      })
      assert.equal(res.headers.get("cache-control"), "no-store", path)
      return res
    }
    async function pair(assignment = {}) {
      const response = await api("pair", {}, { pairingCode, ...assignment })
      assert.equal(response.status, 201)
      return { authorization: "Bearer " + (await response.json()).token }
    }
    assert.equal((await api("health")).status, 200)
    assert.equal((await api("queue")).status, 401)
    assert.equal((await api("pair", {}, { pairingCode, terminal: "Kiosk", station: "Grill" })).status, 400)
    const device = await pair()
    assert.equal((await api("queue", device)).status, 428)
    const session = await api("session", device, { login: manager.login, secret })
    assert.equal(session.status, 200)
    const staff = { ...device, "x-staff-session": (await session.json()).token }
    const kiosk = await pair({ terminal: "Kiosk" })
    const grill = await pair({ station: "Grill" })
    assert.equal((await api("manager", kiosk)).status, 403)
    assert.equal((await api("menu", grill)).status, 403)
    assert.equal((await api("orders/x/stations/Packing", grill, { status: "preparing" }, "PATCH")).status, 403)
    assert.equal((await api("missing", staff)).status, 404)
    assert.equal((await api("cash/history?before=0", staff)).status, 400)
    assert.equal((await api("orders", staff, "{")).status, 400)
    assert.equal((await api("orders", staff, "x".repeat(1000001))).status, 400)
    assert.equal((await api("demo/reset", staff, {})).status, 409)
    assert.equal((await api("orders", staff, { ...await sale(), menuVersion: 0 })).status, 409)
    const menu = await (await api("menu", staff)).json()
    assert.equal(menu.canEdit, true)
    const item = menu.items.find((row: { station: string; groups: unknown[] }) => row.station === "Grill" && !row.groups.length)
    const publication = { version: menu.version, product: item }
    assert.equal((await api("menu", staff, publication)).status, 200)
    assert.equal((await api("menu", staff, publication)).status, 409)
    if (phone) {
      const remote = await fetch(other + "/api/menu", { headers: { ...staff, "x-forwarded-for": "127.0.0.1" } })
      assert.equal((await remote.json()).canEdit, false)
    }
    const selfService = { ...await sale(), source: "Kiosk", total: 0, customer: "Ignored" }
    const confirmation = await api("orders", kiosk, selfService)
    assert.equal(confirmation.status, 201)
    const summary = await confirmation.json()
    assert.deepEqual(Object.keys(summary).sort(), ["number", "total"])
    assert.ok(summary.total > 0)
    assert.deepEqual(await (await api("orders", kiosk, selfService)).json(), summary)
    const subscribe = async () => {
      const res = await fetch(other + "/api/events", { headers: staff, signal: AbortSignal.timeout(35000) })
      assert.match(res.headers.get("content-type") ?? "", /event-stream/)
      const stream = res.body!.pipeThrough(new TextDecoderStream()).getReader()
      assert.equal((await stream.read()).value, "data: connected\n\n")
      return stream
    }
    const stream = await subscribe()
    const order = await sale()
    const writes = await Promise.all([1, 2].map(() => api("orders", staff, order)))
    assert.deepEqual(writes.map(r => r.status).sort(), [201, 409])
    assert.equal((await stream.read()).value, "data: changed\n\n")
    await stream.cancel()
    const again = await subscribe()
    const snapshot = await (await fetch(other + "/api/queue", { headers: grill })).json()
    assert.ok(snapshot.orders.some((row: { id: string; customer: string }) => row.id === order.id && row.customer === ""))
    const patch = (station: string, revision = 0) => api("orders/" + order.id + "/stations/" + station, staff, { status: "preparing", revision }, "PATCH")
    assert.equal((await patch("Packing")).status, 409)
    assert.equal((await patch("Grill", 1)).status, 409)
    const pay = () => api("cash", staff, { action: "pay", method: "pix", shiftId: 1, orderId: order.id })
    const concurrent = await Promise.all([patch("Grill"), patch("Grill"), pay(), pay()])
    assert.deepEqual(concurrent.map(r => r.status).sort(), [200, 200, 409, 409])
    assert.equal((await api("session", staff, undefined, "DELETE")).status, 200)
    assert.equal((await api("orders", staff)).status, 428)
    while (true) {
      const event = await again.read()
      if (event.done) break
      assert.match(event.value, /^(data: changed\n\n)+$/)
    }
    for (let i = 0; i < 6; i++)
      assert.equal((await api("pair", {}, { pairingCode: "wrong" })).status, i === 5 ? 429 : 401)
  } finally {
    if (child.exitCode === null) {
      const exit = once(child, "exit")
      child.kill()
      await exit
    }
    await db.$disconnect()
  }
})
